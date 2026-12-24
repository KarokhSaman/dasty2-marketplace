import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireAdmin } from "./auth";

// Admin actions are logged on the server, inside the mutation that does them, so
// an action can't happen without its entry and an entry can't be made up.
export async function logProductAction(
  ctx: MutationCtx,
  admin: Doc<"users">,
  action: string,
  product: Doc<"products">,
  notes?: string,
) {
  await ctx.db.insert("adminLogs", {
    action,
    productId: product._id.toString(),
    productTitle: product.title,
    productCode: product.seq,
    sellerName: product.sellerName,
    price: product.price,
    notes,
    adminName: admin.name,
    createdAt: new Date().toISOString(),
  });
}

// `account` is the seller or admin it was done to.
export async function logAccountAction(
  ctx: MutationCtx,
  admin: Doc<"users">,
  action: string,
  account: Doc<"users">,
  notes?: string,
) {
  await ctx.db.insert("adminLogs", {
    action,
    sellerName: account.name,
    notes: notes ?? (account.email || undefined),
    adminName: admin.name,
    createdAt: new Date().toISOString(),
  });
}

// Does nothing. Admin pages that were already open when the server took over the
// log still call it after each action. Nothing in the app does, so it can go later.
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
  returns: v.null(),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return null;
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
