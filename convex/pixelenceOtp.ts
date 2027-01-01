import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

// The login codes that were sent. (Named after Pixelence, the supplier before
// Psoola; the table keeps the name so its rows don't have to move.)
//
// Psoola's /v1/otp/verify returns only { verified, status } — it never
// echoes the phone number. So when we send a WhatsApp code we remember which
// phone a requestId belongs to here, and verify looks it up. The client only
// ever sees the requestId (as the opaque verificationKey); it cannot pick which
// phone a verified code mints a session for. Codes sent through the backup,
// VerifySpeed, are kept here too, marked `verifySpeed`.

// Remember requestId → phone after a successful send.
export const recordRequest = internalMutation({
  args: { requestId: v.string(), phone: v.string(), expiresAt: v.number(), verifySpeed: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { requestId, phone, expiresAt, verifySpeed }) => {
    await ctx.db.insert("pixelenceOtp", { requestId, phone, expiresAt, verifySpeed });
    // Tidy codes that ran out over a day ago (oldest rows first).
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const oldest = await ctx.db.query("pixelenceOtp").take(20);
    for (const row of oldest) if (row.expiresAt < dayAgo) await ctx.db.delete(row._id);
    return null;
  },
});

const MAX_TRIES = 5;

// Find the phone for a requestId and count one try at its code. Counted before
// the code is checked, so many guesses sent at once are counted too. `allowed`
// is false once the tries are used up; `verifySpeed` says who checks the code.
export const takeTry = internalMutation({
  args: { requestId: v.string() },
  returns: v.union(v.object({ phone: v.string(), allowed: v.boolean(), verifySpeed: v.boolean() }), v.null()),
  handler: async (ctx, { requestId }) => {
    const row = await ctx.db
      .query("pixelenceOtp")
      .withIndex("by_request", (q) => q.eq("requestId", requestId))
      .unique();
    if (!row) return null;
    const tries = row.tries ?? 0;
    const allowed = tries < MAX_TRIES;
    if (allowed) await ctx.db.patch(row._id, { tries: tries + 1 });
    return { phone: row.phone, allowed, verifySpeed: !!row.verifySpeed };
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
