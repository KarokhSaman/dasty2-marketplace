import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";

// One-off: the 17 reels posted before the app kept track (instagramPosts.ts), with the
// product codes in their captions. Running it again adds nothing twice.
//   npx convex run firstReels:add '{"dryRun":true}'   (add --prod for production)
const REELS: [day: string, codes: string[]][] = [
  ["2026-11-18", ["26-0345", "26-0344", "26-0343", "26-0337", "26-0338"]],
  ["2026-11-20", ["26-0045", "26-0084", "26-0088", "26-0091", "26-0085"]],
  ["2026-11-22", ["26-0117", "26-0118", "26-0063", "26-0054", "26-0122"]],
  ["2026-11-24", ["26-0019", "26-0066", "26-0078", "26-0080", "26-0077"]],
  ["2026-11-26", ["26-0375", "26-0373", "26-0371", "26-0367", "26-0365"]],
  ["2026-11-28", ["26-0037", "26-0052", "26-0046", "26-0044", "26-0040"]],
  ["2026-12-02", ["26-0106", "26-0105", "26-0109", "26-0113", "26-0081"]],
  ["2026-12-05", ["26-0050", "26-0049", "26-0047", "26-0055", "26-0057"]],
  ["2026-12-07", ["26-0405", "26-0404", "26-0402", "26-0401", "26-0398"]],
  ["2026-12-09", ["26-0358", "26-0384", "26-0316", "26-0364", "26-0197"]],
  ["2026-12-11", ["26-0407", "26-0406", "26-0395", "26-0397", "26-0411"]],
  // 26-0144 is on two products, and both were in this reel
  ["2026-12-13", ["26-0004", "26-0144", "26-0148", "26-0002"]],
  ["2026-12-15", ["26-0152", "26-0142", "26-0137", "26-0097", "26-0096"]],
  ["2026-12-18", ["26-0137", "26-0173", "26-0176", "26-0150", "26-0061"]],
  ["2026-12-20", ["26-0134", "26-0129", "26-0127", "26-0114", "26-0192"]],
  ["2026-12-22", ["26-0193", "26-0195", "26-0197", "26-0198", "26-0196"]],
  ["2026-12-25", ["26-0092", "26-0211", "26-0212", "26-0217", "26-0220"]],
];

export const add = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  returns: v.object({ added: v.number(), alreadyThere: v.number(), products: v.number(), notFound: v.array(v.string()) }),
  handler: async (ctx, { dryRun = false }) => {
    // Entries of single sold units carry their listing's code; only the listing counts.
    const products = (await ctx.db.query("products").collect()).filter((p) => !p.soldFromId);
    const result = { added: 0, alreadyThere: 0, products: 0, notFound: [] as string[] };
    for (const [day, codes] of REELS) {
      const productIds: Id<"products">[] = [];
      for (const code of codes) {
        const found = products.filter((p) => p.seq === code);
        if (!found.length) result.notFound.push(code);
        productIds.push(...found.map((p) => p._id));
      }
      const sameDay = await ctx.db
        .query("instagramPosts")
        .withIndex("by_kind_and_day", (q) => q.eq("kind", "reel").eq("day", day))
        .take(50);
      if (sameDay.some((r) => productIds.some((id) => r.productIds.includes(id)))) {
        result.alreadyThere++;
      } else if (productIds.length) {
        result.added++;
        result.products += productIds.length;
        if (!dryRun) await ctx.db.insert("instagramPosts", { kind: "reel", day, productIds });
      }
    }
    return result;
  },
});
