import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { isEndedSession } from "./auth";
import type { Id } from "./_generated/dataModel";

// Sign out: ends the login this call was made with, on this device only. Without
// this a copy of the token would keep working after the cookie is gone.
// Called by the website's logout route (src/routes/api/auth.logout.ts).
export const end = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (typeof identity?.session !== "string") return null;
    const session = identity.session;
    const row = await ctx.db
      .query("endedSessions")
      .withIndex("by_session", (q) => q.eq("session", session))
      .first();
    if (!row) await ctx.db.insert("endedSessions", { session });
    return null;
  },
});

// Lets an open page notice that its login has ended (signed out in another tab,
// or the account moved to a new number) and leave.
export const isEnded = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return false;
    const user = await ctx.db.get(identity.subject as Id<"users">);
    return !!user && (await isEndedSession(ctx, identity, user));
  },
});

// A token lives 400 days, so after that its row isn't needed any more.
export const deleteOld = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("endedSessions")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - 401 * 24 * 60 * 60 * 1000))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    return null;
  },
});
