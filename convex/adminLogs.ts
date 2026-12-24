import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./auth";

export const create = mutation({
  args: {
    action:       v.string(),
    productId:    v.optional(v.string()),
    productTitle: v.optional(v.string()),
    productCode:  v.optional(v.string()),
    sellerName:   v.optional(v.string()),
    price:        v.optional(v.number()),
    notes:        v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx);

    await ctx.db.insert("adminLogs", {
      ...args,
      adminName: user!.name,
      createdAt: new Date().toISOString(),
    });
  },
});

// One page of the log, newest first. The log page asks for older pages when the
// admin wants them.
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    return await ctx.db
      .query("adminLogs")
      .withIndex("by_createdAt")
      .order("desc")
      .paginate(paginationOpts);
  },
});

// The newest entries about one product, for its History.
export const getByProduct = query({
  args: { productId: v.string() },
  handler: async (ctx, { productId }) => {
    await requireAdmin(ctx);
    return await ctx.db
      .query("adminLogs")
      .withIndex("by_productId_and_createdAt", (q) => q.eq("productId", productId))
      .order("desc")
      .take(10);
  },
});

// Only for admin pages that were already open when `list` was added. Nothing in
// the app calls it any more, so it can go later.
export const getAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("adminLogs").withIndex("by_createdAt").order("desc").take(500);
  },
});
