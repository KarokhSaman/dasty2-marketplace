import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./auth";
import { todayBaghdad } from "./discount";
import { postKindValidator } from "./types";

// Which products were already in an Instagram story or reel (Admin → Stories). One
// row per reel, or per batch of stories saved together. The app can't see Instagram:
// the page adds a row when the pictures or the video are saved to the phone, and the
// admin removes it if they weren't posted after all.

const MOST_PRODUCTS = 20;
// Newest rows read of each kind: years of posts.
const MOST_ROWS = 1000;

// Everything posted, newest first.
export const getAll = query({
  args: {},
  returns: v.array(v.object({
    _id: v.id("instagramPosts"),
    kind: postKindValidator,
    day: v.string(),
    productIds: v.array(v.id("products")),
  })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = (await Promise.all((["reel", "story", "spotlight"] as const).map((kind) =>
      ctx.db
        .query("instagramPosts")
        .withIndex("by_kind_and_day", (q) => q.eq("kind", kind))
        .order("desc")
        .take(MOST_ROWS),
    ))).flat();
    return rows
      .sort((a, b) => b.day.localeCompare(a.day) || b._creationTime - a._creationTime)
      .map(({ _id, kind, day, productIds }) => ({ _id, kind, day, productIds }));
  },
});

// `day` only when it was posted earlier; otherwise it is today, in Iraq. Returns the
// row, or null when these stories were all saved before that day.
export const add = mutation({
  args: { kind: postKindValidator, productIds: v.array(v.id("products")), day: v.optional(v.string()) },
  returns: v.union(v.id("instagramPosts"), v.null()),
  handler: async (ctx, { kind, productIds, day = todayBaghdad() }) => {
    const { user } = await requireAdmin(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || day > todayBaghdad()) {
      throw new ConvexError("Pick today or an earlier day");
    }
    if (productIds.length > MOST_PRODUCTS) throw new ConvexError(`${MOST_PRODUCTS} products at most`);
    let ids: Id<"products">[] = [];
    for (const id of new Set(productIds)) if (await ctx.db.get(id)) ids.push(id);
    if (!ids.length) throw new ConvexError("No products");

    const sameDay = await ctx.db
      .query("instagramPosts")
      .withIndex("by_kind_and_day", (q) => q.eq("kind", kind).eq("day", day))
      .take(50);
    if (kind === "reel") {
      // Mostly the same products on the same day: the reel was made again, perhaps
      // with one swapped. It is still one reel, with the products it has now.
      const again = sameDay.find((r) => {
        const shared = ids.filter((id) => r.productIds.includes(id)).length;
        return shared * 2 > Math.max(ids.length, r.productIds.length);
      });
      if (again) {
        await ctx.db.patch(again._id, { productIds: ids });
        return again._id;
      }
    } else {
      // A story saved twice the same day is one story.
      const saved = new Set(sameDay.flatMap((r) => r.productIds));
      ids = ids.filter((id) => !saved.has(id));
      if (!ids.length) return null;
    }
    return await ctx.db.insert("instagramPosts", { kind, day, productIds: ids, madeBy: user!.name });
  },
});

// It wasn't posted after all: its products are free again.
export const remove = mutation({
  args: { id: v.id("instagramPosts") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    if (await ctx.db.get(id)) await ctx.db.delete(id);
    return null;
  },
});
