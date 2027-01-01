import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getCurrentSeller, requireAdmin, requireCurrentSeller } from "./auth";

async function requireNotificationOwner(
  ctx: QueryCtx | MutationCtx,
  sellerId: string,
) {
  if (sellerId === "ADMIN") {
    await requireAdmin(ctx);
    return;
  }

  const seller = await requireCurrentSeller(ctx);
  if (seller._id.toString() !== sellerId) {
    throw new Error("Unauthorized");
  }
}

async function canReadNotificationOwner(ctx: QueryCtx, sellerId: string) {
  try {
    if (sellerId === "ADMIN") {
      await requireAdmin(ctx);
      return true;
    }

    const { seller } = await getCurrentSeller(ctx);
    return seller?._id.toString() === sellerId;
  } catch {
    return false;
  }
}

// The bell shows 30; the rest is room for the unread count.
const NEWEST = 100;

export const getBySeller = query({
  args: { sellerId: v.string() },
  handler: async (ctx, { sellerId }) => {
    if (!(await canReadNotificationOwner(ctx, sellerId))) return [];

    return await ctx.db
      .query("notifications")
      .withIndex("by_sellerId", (q) => q.eq("sellerId", sellerId))
      .order("desc")
      .take(NEWEST);
  },
});

export const getUnreadCount = query({
  args: { sellerId: v.string() },
  handler: async (ctx, { sellerId }) => {
    if (!(await canReadNotificationOwner(ctx, sellerId))) return 0;

    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_sellerId_and_read", (q) => q.eq("sellerId", sellerId).eq("read", false))
      .take(NEWEST);
    return unread.length;
  },
});

export const markAllRead = mutation({
  args: { sellerId: v.string() },
  handler: async (ctx, { sellerId }) => {
    await requireNotificationOwner(ctx, sellerId);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_sellerId_and_read", (q) => q.eq("sellerId", sellerId).eq("read", false))
      .order("desc")
      .take(500);
    for (const n of unread) {
      await ctx.db.patch(n._id, { read: true });
    }
  },
});

export const create = mutation({
  args: {
    sellerId: v.string(),
    productId: v.string(),
    message: v.string(),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return await ctx.db.insert("notifications", {
      ...args,
      read: false,
      createdAt: new Date().toISOString(),
    });
  },
});

// Login codes can't go out as usual (authActions.sendOtp). The admin should hear it
// at once, because sellers only see "Something went wrong". One a day of each kind.
// `problem` is what Psoola's trouble is, in words (psoola.ts).
export const codesTrouble = internalMutation({
  args: { problem: v.string(), backupWorks: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { problem, backupWorks }) => {
    const message = backupWorks
      ? `WhatsApp codes: ${problem}. Codes go through VerifySpeed for now.`
      : `Nobody can log in or sign up: ${problem}, and VerifySpeed can't send codes either.`;
    const latest = await ctx.db
      .query("notifications")
      .withIndex("by_sellerId", (q) => q.eq("sellerId", "ADMIN"))
      .order("desc")
      .take(NEWEST);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    if (latest.some((n) => n.message === message && n._creationTime > dayAgo)) return null;
    await ctx.db.insert("notifications", {
      sellerId: "ADMIN",
      productId: "",
      message,
      read: false,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});
