import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

// Pixelence's /v1/otp/verify returns only { verified, status } — it never
// echoes the phone number. So when we send a WhatsApp code we remember which
// phone a requestId belongs to here, and verify looks it up. The client only
// ever sees the requestId (as the opaque verificationKey); it cannot pick which
// phone a verified code mints a session for.

// Remember requestId → phone after a successful send.
export const recordRequest = internalMutation({
  args: { requestId: v.string(), phone: v.string(), expiresAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { requestId, phone, expiresAt }) => {
    await ctx.db.insert("pixelenceOtp", { requestId, phone, expiresAt });
    // Tidy codes that ran out over a day ago (oldest rows first).
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const oldest = await ctx.db.query("pixelenceOtp").take(20);
    for (const row of oldest) if (row.expiresAt < dayAgo) await ctx.db.delete(row._id);
    return null;
  },
});

const MAX_TRIES = 5;

// Find the phone for a requestId and count one try at its code. Counted before
// the code is checked, so many guesses sent at once are counted too. A non-null
// result also tells verifyOtp this code was sent through Pixelence rather than
// VerifySpeed; `allowed` is false once the tries are used up.
export const takeTry = internalMutation({
  args: { requestId: v.string() },
  returns: v.union(v.object({ phone: v.string(), allowed: v.boolean() }), v.null()),
  handler: async (ctx, { requestId }) => {
    const row = await ctx.db
      .query("pixelenceOtp")
      .withIndex("by_request", (q) => q.eq("requestId", requestId))
      .unique();
    if (!row) return null;
    const tries = row.tries ?? 0;
    if (tries >= MAX_TRIES) return { phone: row.phone, allowed: false };
    await ctx.db.patch(row._id, { tries: tries + 1 });
    return { phone: row.phone, allowed: true };
  },
});

// Drop the mapping once a code has been verified so it can't be reused.
export const clearRequest = internalMutation({
  args: { requestId: v.string() },
  returns: v.null(),
  handler: async (ctx, { requestId }) => {
    const row = await ctx.db
      .query("pixelenceOtp")
      .withIndex("by_request", (q) => q.eq("requestId", requestId))
      .unique();
    if (row) await ctx.db.delete(row._id);
    return null;
  },
});
