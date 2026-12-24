import { v, type Infer } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { previousPhoneValidator } from "./types";

type PreviousPhone = Infer<typeof previousPhoneValidator>;

const MAX_PREVIOUS = 3;

// Newest first, each number once, without the number in use now.
function tidy(list: PreviousPhone[], current: string): PreviousPhone[] {
  const seen = new Set([current, ""]);
  return [...list]
    .sort((a, b) => b.until.localeCompare(a.until))
    .filter(({ phone }) => !seen.has(phone) && !!seen.add(phone))
    .slice(0, MAX_PREVIOUS);
}

// Everything that changes on the account when its number does: the old number
// is kept as a backup, and what we knew about WhatsApp goes because it was
// about the old number. Logins made with the old number end too, except
// `keepSession`. `onWhatsapp`: the new number was confirmed with a WhatsApp code.
export function phoneChange(
  user: Doc<"users">,
  next: string,
  by: PreviousPhone["by"],
  { onWhatsapp = false, keepSession }: { onWhatsapp?: boolean; keepSession?: string } = {},
) {
  const until = new Date().toISOString();
  return {
    phone: next,
    sessionVersion: (user.sessionVersion ?? 0) + 1,
    keptSession: keepSession,
    noWhatsapp: undefined,
    whatsappOkAt: onWhatsapp ? until : undefined,
    previousPhones: tidy([{ phone: user.phone, until, by }, ...(user.previousPhones ?? [])], next),
  };
}

// One-off: fills in numbers changed before this history existed, from the admin
// log. Walks the log backwards from each seller's current number. Safe to run
// again. Look first with {"dryRun": true}:
//   npx convex run phoneHistory:backfill '{"dryRun": true}'
export const backfill = internalMutation({
  args: { dryRun: v.boolean() },
  returns: v.object({ sellers: v.number(), numbers: v.number() }),
  handler: async (ctx, { dryRun }) => {
    const sellers = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "seller"))
      .collect();
    const byId = new Map(sellers.map((s) => [s._id, s]));
    const owner = new Map<string, Id<"users">>(sellers.map((s) => [s.phone, s._id]));
    const found = new Map<Id<"users">, PreviousPhone[]>();

    const logs = (await ctx.db.query("adminLogs").collect())
      .filter((l) => l.action === "phone_updated" || l.action === "seller_phone_changed")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const log of logs) {
      // "+964… → +964…", or the older "Phone changed from +964… to +964…".
      const numbers = log.notes?.match(/\+\d{8,15}/g);
      if (numbers?.length !== 2) continue;
      const [before, after] = numbers;
      const id = owner.get(after);
      const seller = id && byId.get(id);
      if (!seller) continue;
      // Older entries were written by the seller's browser (no adminName), so
      // they only count when they carry this seller's own name.
      if (!log.adminName && log.sellerName !== seller.name) continue;
      // The old number is someone else's account now: not a backup for this one.
      const other = owner.get(before);
      if (other && other !== seller._id) continue;
      owner.set(before, seller._id);
      const list = found.get(seller._id) ?? [];
      list.push({ phone: before, until: log.createdAt, by: log.action === "phone_updated" ? "seller" : "admin" });
      found.set(seller._id, list);
    }

    let changed = 0;
    let count = 0;
    for (const [id, list] of found) {
      const seller = byId.get(id)!;
      const previousPhones = tidy([...(seller.previousPhones ?? []), ...list], seller.phone);
      if (!previousPhones.length) continue;
      changed++;
      count += previousPhones.length;
      if (!dryRun) await ctx.db.patch(id, { previousPhones });
    }
    return { sellers: changed, numbers: count };
  },
});
