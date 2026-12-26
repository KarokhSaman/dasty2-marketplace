import { v, ConvexError } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdmin } from "./auth";

// Admin buyer follow-up: an admin connects a buyer who asked about a product
// with its seller, then asks the seller whether it sold. Live posts nobody has
// confirmed for a while are checked with the seller too.

const DAY = 24 * 60 * 60 * 1000;
// Ask the seller whether it sold this long after the last buyer connection.
export const FOLLOW_UP_DAYS = 3;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

export const connectBuyer = mutation({
  args: { id: v.id("products"), buyerPhone: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, buyerPhone }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    const now = new Date().toISOString();
    const phone = buyerPhone?.trim() || undefined;
    await ctx.db.insert("buyerLeads", { productId: id, buyerPhone: phone, adminName: user!.name, createdAt: now });
    await ctx.db.patch(id, {
      leadCount: (product.leadCount ?? 0) + 1,
      lastLeadAt: now,
      // Ask the seller whether it sold 3 days after the first buyer nobody has
      // asked about yet. Later buyers don't push that date back, so a busy
      // product is still asked about; the answer covers every buyer so far.
      // After "Not yet" (closeFollowUp) the next buyer starts a new 3 days.
      followUpAt: product.followUpAt ?? inDays(FOLLOW_UP_DAYS),
    });
    await ctx.db.insert("adminLogs", {
      action: "buyer_connected",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      price: product.price,
      notes: phone ? `Buyer ${phone}` : undefined,
      adminName: user!.name,
      createdAt: now,
    });
    return null;
  },
});

// "Not yet": the seller hasn't sold it, which answers for every buyer connected
// so far. The follow-up closes and doesn't come back by itself; the next buyer
// connected starts a new one.
export const closeFollowUp = mutation({
  args: { id: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(id, { followUpAt: undefined });
    return null;
  },
});

// The seller says it is still for sale: no availability check for a while,
// and any open sold follow-up is closed.
export const confirmAvailable = mutation({
  args: { id: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(id, { availabilityCheckedAt: new Date().toISOString() });
    return null;
  },
});

// The buyers connected for a product, newest first. A unit sold from a stocked
// listing has its buyers on that listing: those connected before it was sold.
async function leadsOf(ctx: QueryCtx, product: Doc<"products">) {
  const { soldFromId, dateSold } = product;
  return await ctx.db
    .query("buyerLeads")
    .withIndex("by_productId", (q) => soldFromId
      ? q.eq("productId", soldFromId).lte("_creationTime", dateSold ? Date.parse(dateSold) : Infinity)
      : q.eq("productId", product._id))
    .order("desc")
    .take(20);
}

// To do → Thank the buyer: items sold since `since` whose buyer hasn't been
// thanked, with the buyers connected to each (newest first). Sales with no
// buyer number are left out: there is nobody to write to.
export const buyersToThank = query({
  args: { since: v.string() },
  returns: v.array(v.object({
    productId: v.id("products"),
    seq: v.string(),
    title: v.string(),
    dateSold: v.string(),
    buyers: v.array(v.object({ phone: v.string(), createdAt: v.string() })),
  })),
  handler: async (ctx, { since }) => {
    await requireAdmin(ctx);
    const rows = [];
    for (const status of ["sold", "paid"] as const) {
      const sales = await ctx.db
        .query("products")
        .withIndex("by_status_and_dateSold", (q) => q.eq("status", status).gte("dateSold", since))
        .order("desc")
        .take(100);
      for (const p of sales) {
        if (p.buyerThankedAt || !p.leadCount) continue;
        const buyers = new Map<string, { phone: string; createdAt: string }>();
        for (const l of await leadsOf(ctx, p)) {
          // a username ("@ahmed") can't be written to directly
          if (l.buyerPhone && !/[a-z]/i.test(l.buyerPhone) && !buyers.has(l.buyerPhone)) {
            buyers.set(l.buyerPhone, { phone: l.buyerPhone, createdAt: l.createdAt });
          }
        }
        if (buyers.size) rows.push({ productId: p._id, seq: p.seq, title: p.title, dateSold: p.dateSold!, buyers: [...buyers.values()] });
      }
    }
    return rows.sort((a, b) => b.dateSold.localeCompare(a.dateSold));
  },
});

// Remember that the buyer (once sold) or the seller (once paid) was thanked.
export const markThanked = mutation({
  args: { ids: v.array(v.id("products")), who: v.union(v.literal("buyer"), v.literal("seller")) },
  returns: v.null(),
  handler: async (ctx, { ids, who }) => {
    await requireAdmin(ctx);
    const now = new Date().toISOString();
    for (const id of ids.slice(0, 100)) {
      const product = await ctx.db.get(id);
      if (who === "seller" && product?.status === "paid") await ctx.db.patch(id, { sellerThankedAt: now });
      if (who === "buyer" && (product?.status === "sold" || product?.status === "paid")) await ctx.db.patch(id, { buyerThankedAt: now });
    }
    return null;
  },
});

// The buyers connected for a product, newest first (admin only).
export const listForProduct = query({
  args: { id: v.id("products") },
  returns: v.array(v.object({
    _id: v.id("buyerLeads"),
    buyerPhone: v.optional(v.string()),
    adminName: v.string(),
    createdAt: v.string(),
  })),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) return [];
    return (await leadsOf(ctx, product)).map(({ _id, buyerPhone, adminName, createdAt }) => ({ _id, buyerPhone, adminName, createdAt }));
  },
});

// The seller sold it outside Mndallan: hide it from buyers, charge no fee,
// keep the record (with its buyer connections). Back to live with "Approve".
export const markSoldElsewhere = mutation({
  args: { id: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    if (product.status !== "approved" && product.status !== "deletion_requested") {
      throw new ConvexError("Only a live product can be marked sold elsewhere");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(id, { status: "sold_elsewhere", soldElsewhereAt: now, followUpAt: undefined });
    await ctx.db.insert("adminLogs", {
      action: "sold_elsewhere",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      price: product.price,
      adminName: user!.name,
      createdAt: now,
    });
    return null;
  },
});
