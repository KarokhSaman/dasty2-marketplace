import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser, isAdminUser, requireAdmin } from "./auth";

// How many people opened a product and tapped WhatsApp, for the admin only. One
// row per product, in its own table: a visit must not touch the product itself,
// or it would refresh the home page for everyone who has it open.

// Days kept besides the totals.
const DAYS_KEPT = 30;
// More than this for one product in one day isn't people; the rest is ignored.
export const MAX_PER_DAY = 2000;

// The date in Iraq (UTC+3 all year), "YYYY-MM-DD".
const iraqDay = (ms: number) => new Date(ms + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Called by the product page (src/lib/countVisit.js), which sends each kind once
// per phone, product and day. Anyone can call it, so it never fails out loud and
// says nothing back. Admins and the item's own seller aren't counted.
export const record = mutation({
  args: { id: v.id("products"), kind: v.union(v.literal("view"), v.literal("tap")) },
  returns: v.null(),
  handler: async (ctx, { id, kind }) => {
    const product = await ctx.db.get(id);
    if (!product || product.status !== "approved") return null;
    const { user } = await getCurrentUser(ctx);
    if (user && (isAdminUser(user) || user._id.toString() === product.sellerId)) return null;
    if (user && product.storeId) {
      const store = await ctx.db.get(product.storeId);
      if (store?.linkedUserId === user._id) return null;
    }

    const today = iraqDay(Date.now());
    const row = await ctx.db
      .query("productStats")
      .withIndex("by_productId", (q) => q.eq("productId", id))
      .unique();
    const days = row?.days ?? [];
    const day = days.find((d) => d.day === today) ?? { day: today, views: 0, taps: 0 };
    const field = kind === "view" ? "views" : "taps";
    if (day[field] >= MAX_PER_DAY) return null;
    const next = {
      views: (row?.views ?? 0) + (kind === "view" ? 1 : 0),
      taps: (row?.taps ?? 0) + (kind === "tap" ? 1 : 0),
      days: [...days.filter((d) => d.day !== today), { ...day, [field]: day[field] + 1 }].slice(-DAYS_KEPT),
    };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("productStats", { productId: id, since: today, ...next });
    return null;
  },
});

// Every product that was opened at least once: totals, and the last 7 days.
export const getAll = query({
  args: {},
  returns: v.array(v.object({
    productId: v.id("products"),
    since: v.string(),
    views: v.number(),
    taps: v.number(),
    weekViews: v.number(),
    weekTaps: v.number(),
  })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const from = iraqDay(Date.now() - 6 * 24 * 60 * 60 * 1000);
    const rows = await ctx.db.query("productStats").take(5000);
    return rows.map(({ productId, since, views, taps, days }) => {
      const week = days.filter((d) => d.day >= from);
      return {
        productId, since, views, taps,
        weekViews: week.reduce((n, d) => n + d.views, 0),
        weekTaps: week.reduce((n, d) => n + d.taps, 0),
      };
    });
  },
});
