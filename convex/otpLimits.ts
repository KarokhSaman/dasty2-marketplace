import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

// Limits on login codes, all within WINDOW_MS. They live on the server, so
// reloading the page or calling the API directly doesn't get around them.
export const WINDOW_MS = 60 * 60 * 1000;
// One visitor asking for one number: what a real person runs into.
export const MAX_PER_VISITOR_AND_PHONE = 3;
// One number, all visitors together. Higher than the limit above, so a stranger
// using up their own tries doesn't lock the number's owner out.
export const MAX_PER_PHONE = 9;
// One visitor, all numbers. Phones on one mobile network can share an address.
export const MAX_PER_VISITOR = 20;
// Everyone together: a ceiling on cost. The busiest real hour had 5 codes.
export const MAX_TOTAL = 200;
// Numbers outside Iraq have their own lower ceiling, so abuse there can't use up
// the total and block Iraqi numbers.
export const MAX_FOREIGN = 30;

const isIraqi = (phone: string) => phone.startsWith("+964");

/** Whether this is a full international number, written the one way we store it.
 *  Other spellings of the same number would each get their own allowance. */
export function isValidPhone(phone: string): boolean {
  return isIraqi(phone) ? /^\+9647\d{9}$/.test(phone) : /^\+[1-9]\d{7,14}$/.test(phone);
}

// Reserve a send for this number, or say how long until the next one is
// allowed. sendOtp calls this before asking for a code. `visitor` is the network
// address passed on by our website; missing if the website didn't vouch for it.
export const takeSendSlot = internalMutation({
  args: { phone: v.string(), visitor: v.optional(v.string()) },
  returns: v.union(
    v.object({ ok: v.literal(true), slotId: v.id("otpSends") }),
    v.object({ ok: v.literal(false), retryAfterMs: v.number() }),
  ),
  handler: async (ctx, { phone, visitor }) => {
    const now = Date.now();
    const since = now - WINDOW_MS;
    // Oldest first, and never more than MAX_TOTAL rows, because of the last rule.
    const recent = await ctx.db
      .query("otpSends")
      .withIndex("by_creation_time", (q) => q.gt("_creationTime", since))
      .take(MAX_TOTAL);

    const samePhone = recent.filter((s) => s.phone === phone);
    const rules = [
      { sends: samePhone.filter((s) => s.visitor === visitor), max: MAX_PER_VISITOR_AND_PHONE },
      { sends: samePhone, max: MAX_PER_PHONE },
      { sends: visitor ? recent.filter((s) => s.visitor === visitor) : [], max: MAX_PER_VISITOR },
      { sends: isIraqi(phone) ? [] : recent.filter((s) => !isIraqi(s.phone)), max: MAX_FOREIGN },
      { sends: recent, max: MAX_TOTAL },
    ];
    // A full rule opens again when enough of its oldest sends leave the window.
    const waits = rules
      .filter(({ sends, max }) => sends.length >= max)
      .map(({ sends, max }) => sends[sends.length - max]._creationTime + WINDOW_MS - now);
    if (waits.length > 0) return { ok: false as const, retryAfterMs: Math.max(0, ...waits) };

    const slotId = await ctx.db.insert("otpSends", { phone, visitor });

    // Tidy rows that have left the window, so addresses aren't kept.
    const old = await ctx.db
      .query("otpSends")
      .withIndex("by_creation_time", (q) => q.lte("_creationTime", since))
      .take(50);
    for (const row of old) await ctx.db.delete(row._id);

    return { ok: true as const, slotId };
  },
});

// Give the send back when the code couldn't be sent, so a failure on the
// provider's side doesn't use up one of the seller's tries.
export const releaseSendSlot = internalMutation({
  args: { slotId: v.id("otpSends") },
  returns: v.null(),
  handler: async (ctx, { slotId }) => {
    if (await ctx.db.get(slotId)) await ctx.db.delete(slotId);
    return null;
  },
});
