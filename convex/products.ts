import { paginationOptsValidator } from "convex/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  categoryValidator,
  conditionValidator,
  productStatusValidator,
} from "./types";
import {
  getCurrentUser,
  isAdminUser,
  requireAdmin,
  requireCurrentSeller,
} from "./auth";
import { logProductAction } from "./adminLogs";
import { resolveProfit } from "./fees";
import { checkTextLengths, oneLine, MAX_BOUGHT_FOR, MAX_PENDING, MAX_POSTS_PER_DAY } from "./limits";
import { r2 } from "./r2";
import { issueSeq } from "./seq";
import { priceInfo, savingOn, todayBaghdad, type StoreDiscount } from "./discount";

type PublicProduct = Omit<Doc<"products">, "sellerId" | "sellerName" | "sellerPhone" | "profit" | "soldFromId" | "deleteRequestedAt" | "deleteRequestReason" | "deleteRequestFrom" | "offerId" | "offerDropped" | "editCount" | "soldReportedAt" | "feeReceiptUrl" | "feeReceiptAt" | "leadCount" | "lastLeadAt" | "followUpAt" | "availabilityCheckedAt" | "soldElsewhereAt" | "buyerThankedAt" | "sellerThankedAt" | "notes" | "approvedBy" | "storeId"> & { isStore: boolean };

const publicProductValidator = v.object({
  _id: v.id("products"),
  _creationTime: v.number(),
  seq: v.string(),
  title: v.string(),
  description: v.string(),
  category: v.string(),
  brand: v.optional(v.string()),
  condition: conditionValidator,
  price: v.number(),
  boughtFor: v.optional(v.number()),
  photos: v.array(v.string()),
  mainPhotoIndex: v.optional(v.number()),
  storyCrop: v.optional(v.object({ url: v.string(), x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
  status: productStatusValidator,
  city: v.string(),
  featured: v.optional(v.boolean()),
  featuredUntil: v.optional(v.string()),
  featuredAt: v.optional(v.string()),
  featuredPosition: v.optional(v.number()),
  pinned: v.optional(v.boolean()),
  pinnedUntil: v.optional(v.string()),
  pinnedAt: v.optional(v.string()),
  views: v.optional(v.number()),
  approvedAt: v.optional(v.string()),
  dateAdded: v.string(),
  dateSold: v.optional(v.string()),
  stock: v.optional(v.number()),
  isStore: v.boolean(),
  salePrice: v.optional(v.number()),
  storeDiscount: v.optional(v.object({ percent: v.number(), start: v.string(), end: v.string() })),
});

const toPublic = ({
  sellerId: _sellerId,
  sellerName: _sellerName,
  sellerPhone: _sellerPhone,
  profit: _profit,
  soldFromId: _soldFromId,
  deleteRequestedAt: _deleteRequestedAt,
  deleteRequestReason: _deleteRequestReason,
  deleteRequestFrom: _deleteRequestFrom,
  offerId: _offerId,
  offerDropped: _offerDropped,
  editCount: _editCount,
  soldReportedAt: _soldReportedAt,
  feeReceiptUrl: _feeReceiptUrl,
  feeReceiptAt: _feeReceiptAt,
  leadCount: _leadCount,
  lastLeadAt: _lastLeadAt,
  followUpAt: _followUpAt,
  availabilityCheckedAt: _availabilityCheckedAt,
  soldElsewhereAt: _soldElsewhereAt,
  buyerThankedAt: _buyerThankedAt,
  sellerThankedAt: _sellerThankedAt,
  notes: _notes,
  approvedBy: _approvedBy,
  storeId,
  ...rest
}: Doc<"products">): PublicProduct => ({
  ...rest,
  // Only when buyers may see it: what a seller paid is otherwise theirs to know.
  boughtFor: savingOn({ ...rest, storeId })?.boughtFor,
  // Holds a photo's link, so it goes when that photo is no longer on the product.
  storyCrop: keptStoryCrop(rest.storyCrop, rest.photos),
  isStore: !!storeId,
});

const keptStoryCrop = (crop: Doc<"products">["storyCrop"], photos: string[]) =>
  crop && photos.includes(crop.url) ? crop : undefined;

// What a seller's browser gets. These are lists of what to send, so a new field
// stays out until it is added here (`npm run check:privacy` also guards them).
// Products other accounts posted under the seller's own store:
const STORE_OWNER_FIELDS = [
  "_id", "_creationTime", "seq", "title", "description", "category", "brand", "condition",
  "price", "salePrice", "profit", "photos", "mainPhotoIndex", "status", "city", "views",
  "dateAdded", "approvedAt", "dateSold", "storeId", "stock", "soldFromId", "soldReportedAt",
] as const;
// The seller's own products:
const OWN_PRODUCT_FIELDS = [
  ...STORE_OWNER_FIELDS,
  "sellerId", "sellerName", "sellerPhone", "notes", "offerId", "feeReceiptUrl", "feeReceiptAt",
  "deleteRequestedAt", "deleteRequestReason", "deleteRequestFrom", "soldElsewhereAt",
  "featured", "featuredUntil", "boughtFor",
] as const;

function pick<K extends keyof Doc<"products">>(product: Doc<"products">, fields: readonly K[]) {
  return Object.fromEntries(
    fields.filter((f) => product[f] !== undefined).map((f) => [f, product[f]]),
  ) as Pick<Doc<"products">, K>;
}

function validateListingInput({
  title,
  description,
  brand,
  price,
  boughtFor,
  photos,
}: {
  title: string;
  description: string;
  brand?: string;
  price: number;
  boughtFor?: number | null;
  photos: string[];
}) {
  if (!oneLine(title)) throw new Error("Product title is required");
  checkTextLengths({ title, description, brand });
  if (!Number.isInteger(price) || price < 5_000) {
    throw new Error("Product price must be at least 5,000 IQD");
  }
  checkBoughtFor(boughtFor);
  if (
    photos.length < 2 ||
    photos.length > 5 ||
    photos.some((photo) => !photo.trim())
  ) {
    throw new Error("A product must have between 2 and 5 photos");
  }
  if (!photos.every(isUploadedPhoto)) {
    throw new ConvexError("Please remove the photos and add them again.");
  }
}

// What the seller paid for it, as a form sends it: a number, null when the box is
// empty, or nothing at all from a page that was opened before the box existed.
const boughtForArg = v.optional(v.union(v.number(), v.null()));

function checkBoughtFor(boughtFor: number | null | undefined) {
  if (boughtFor != null && (!Number.isInteger(boughtFor) || boughtFor < 1 || boughtFor > MAX_BOUGHT_FOR)) {
    throw new ConvexError("What you paid must be a whole number of IQD");
  }
}

// What to store for it: not sent keeps what is there, and a store product has none.
const nextBoughtFor = (sent: number | null | undefined, current: number | undefined, inStore: boolean) =>
  inStore ? undefined : sent === undefined ? current : (sent ?? undefined);

// Stops one account from filling the review queue. The form shows its own
// translated message for each code.
async function checkPostingLimits(ctx: QueryCtx, seller: Doc<"users">) {
  const sellerId = seller._id.toString();
  const pending = await ctx.db
    .query("products")
    .withIndex("by_sellerId_and_status", (q) => q.eq("sellerId", sellerId).eq("status", "pending"))
    .take(MAX_PENDING);
  if (pending.length >= MAX_PENDING) throw new ConvexError({ code: "TOO_MANY_PENDING" });

  const lastDay = await ctx.db
    .query("products")
    .withIndex("by_seller", (q) => q.eq("sellerId", sellerId).gt("_creationTime", Date.now() - 24 * 60 * 60 * 1000))
    .take(500);
  // A sold unit of a stocked product gets a row of its own; that isn't a post.
  if (lastDay.filter((p) => !p.soldFromId).length >= MAX_POSTS_PER_DAY) {
    throw new ConvexError({ code: "TOO_MANY_TODAY" });
  }
}

// Resolves the optional store/stock on a listing. A seller may list under any
// store they manage, under the store they own (the account linked to it), or —
// unless they only own a store and manage none, which locks them to it — under
// no store at all. An edit may also keep the store the product already has
// (`currentStoreId`), e.g. after the admin unlinked the seller from that store.
async function resolveStoreListing(
  ctx: QueryCtx,
  seller: Doc<"users">,
  storeId: Id<"stores"> | undefined,
  stock: number | undefined,
  currentStoreId?: Id<"stores">,
): Promise<{ store: Doc<"stores"> | null; storeId: Id<"stores"> | undefined }> {
  const linked = await ctx.db
    .query("stores")
    .withIndex("by_linked_user", (q) => q.eq("linkedUserId", seller._id))
    .first();
  const managesStores =
    (await ctx.db
      .query("stores")
      .withIndex("by_seller", (q) => q.eq("sellerId", seller._id.toString()))
      .first()) !== null;

  let store: Doc<"stores"> | null = null;
  if (storeId && storeId === currentStoreId) {
    store = await ctx.db.get(storeId);
    if (!store) throw new ConvexError("Store not found");
  } else if (linked && !managesStores) {
    store = linked;
  } else if (storeId) {
    store = await ctx.db.get(storeId);
    const allowed = store && (store.sellerId === seller._id.toString() || store._id === linked?._id);
    if (!store || !allowed) throw new ConvexError("Store not found");
  }

  if (!store) {
    if (stock !== undefined) throw new ConvexError("Stock requires a store");
    return { store: null, storeId: undefined };
  }
  if (stock !== undefined && (!Number.isInteger(stock) || stock < 1 || stock > 9999)) {
    throw new ConvexError("Stock must be a whole number between 1 and 9999");
  }
  return { store, storeId: store._id };
}

async function loadStoreDiscounts(ctx: QueryCtx): Promise<Map<string, StoreDiscount>> {
  const today = todayBaghdad();
  const map = new Map<string, StoreDiscount>();
  for (const store of await ctx.db.query("stores").collect()) {
    if (store.discountPercent && store.discountStart && store.discountEnd && store.discountEnd >= today) {
      map.set(store._id, { percent: store.discountPercent, start: store.discountStart, end: store.discountEnd });
    }
  }
  return map;
}

// The buyer view of products, with `storeDiscount` on products of discounted
// stores. Clients work out the price for the current day from it (a cached query
// result can't notice that a discount started or ended at midnight).
async function toPublicWithDiscounts(
  ctx: QueryCtx,
  products: Doc<"products">[],
): Promise<(PublicProduct & { storeDiscount?: StoreDiscount })[]> {
  const discounts = await loadStoreDiscounts(ctx);
  return products.map((p) => {
    const d = p.storeId ? discounts.get(p.storeId) : undefined;
    return d ? { ...toPublic(p), storeDiscount: d } : toPublic(p);
  });
}

// The offer that applies to a product's fee: the one running on the day it was
// first posted, recorded as offerId. Editing later — during another offer or
// after this one ended — never changes which offer applies. Products posted
// before offerId was recorded fall back to a still-active offer whose dates cover
// the posting day (switched-off offers are ignored, since we can't tell whether
// they applied). A change of category after the offer ended drops it for good.
async function postingOffer(ctx: QueryCtx, product: Doc<"products">): Promise<Doc<"offers"> | null> {
  if (product.offerDropped) return null;
  if (product.offerId) return await ctx.db.get(product.offerId);
  const day = product.dateAdded.slice(0, 10);
  const offers = await ctx.db
    .query("offers")
    .withIndex("by_isActive", (q) => q.eq("isActive", true))
    .collect();
  return offers.find((o) => o.startDate <= day && o.endDate >= day) ?? null;
}

// Switched off by an admin, or past its last day.
const offerEnded = (offer: Doc<"offers">) =>
  !offer.isActive || offer.endDate < new Date().toISOString().slice(0, 10);

// `reviewedEdit` is the version of the listing on the admin's screen. Missing
// from pages that were already open when it was added.
function checkReviewedVersion(product: Doc<"products">, reviewedEdit: number | undefined) {
  if (reviewedEdit !== undefined && reviewedEdit !== (product.editCount ?? 0)) {
    throw new ConvexError("The seller changed this listing meanwhile. Check the new version, then try again.");
  }
}

const iqd = (n: number) => `${n.toLocaleString("en-US")} IQD`;

// Price actually paid and the fee on it, when a store discount applies. An
// explicit price (set by the admin) wins; otherwise a running discount sets it.
// The fee is worked out on that price: flat fees stay the same, percentage and
// the price table change.
async function saleTerms(
  ctx: MutationCtx,
  product: Doc<"products">,
  explicit?: number,
): Promise<{ salePrice?: number; profit?: number }> {
  if (explicit === undefined && product.salePrice !== undefined) return {};
  // Admin confirmed the listed price after an earlier, different sale price.
  if (explicit === product.price && product.salePrice !== undefined) return await listingTerms(ctx, product);
  let salePrice = explicit;
  const store = product.storeId ? await ctx.db.get(product.storeId) : null;
  if (salePrice === undefined && store?.discountPercent && store.discountStart && store.discountEnd) {
    const info = priceInfo({
      price: product.price,
      storeDiscount: { percent: store.discountPercent, start: store.discountStart, end: store.discountEnd },
    });
    if (info.original !== null) salePrice = info.price;
  }
  if (salePrice === undefined || salePrice === product.price) return {};
  if (!Number.isInteger(salePrice) || salePrice <= 0) throw new Error("Sale price must be a whole number of IQD");

  const sellerId = ctx.db.normalizeId("users", product.sellerId);
  const seller = sellerId ? await ctx.db.get(sellerId) : null;
  return { salePrice, profit: resolveProfit(salePrice, store ?? seller, await postingOffer(ctx, product)) };
}

// A sale from our own stock (fee deal "own" on the product's store, or on the
// seller when there's no store): the amount recorded is the profit the admin
// enters at the sale. Like any sale it sits in fees owed while "sold" and
// counts in total earned once "paid". Marking an already-sold item paid
// without a new amount (e.g. from Fees to collect) keeps the profit entered.
async function ownSaleTerms(
  ctx: MutationCtx,
  product: Doc<"products">,
  ownProfit: number | undefined,
): Promise<{ profit?: number }> {
  const store = product.storeId ? await ctx.db.get(product.storeId) : null;
  const sellerId = ctx.db.normalizeId("users", product.sellerId);
  const seller = sellerId ? await ctx.db.get(sellerId) : null;
  if ((store ?? seller)?.feeMode !== "own") return {};
  if (ownProfit === undefined) {
    if (product.status === "sold" || product.status === "paid") return { profit: product.profit };
    throw new ConvexError("Enter our profit for this sale (whole IQD)");
  }
  if (!Number.isInteger(ownProfit) || ownProfit < 0) {
    throw new ConvexError("Our profit must be a whole number of IQD");
  }
  return { profit: ownProfit };
}

// Undo saleTerms when a sale is reversed: back to the listed price and its fee.
async function listingTerms(ctx: MutationCtx, product: Doc<"products">): Promise<{ salePrice: undefined; profit?: number }> {
  const store = product.storeId ? await ctx.db.get(product.storeId) : null;
  const sellerId = ctx.db.normalizeId("users", product.sellerId);
  const seller = sellerId ? await ctx.db.get(sellerId) : null;
  return { salePrice: undefined, profit: resolveProfit(product.price, store ?? seller, await postingOffer(ctx, product)) };
}

async function getInactiveSellerIds(ctx: QueryCtx): Promise<Set<string>> {
  const inactive = await ctx.db
    .query("users")
    .withIndex("by_role_and_isActive", (q) =>
      q.eq("role", "seller").eq("isActive", false),
    )
    .collect();
  return new Set(inactive.map((s) => s._id.toString()));
}

// Uploaded photos are stored in R2 under a UUID name at the bucket root, and the
// product keeps the public URL (https://<assets host>/<uuid>). Category icons and
// seed images use other names, so only UUID keys on our own asset hosts count.
// (R2_PUBLIC_URL in the Convex env is stale — it still names the old domain — so
// the allowed hosts are listed here, plus whatever that variable says.)
const UPLOADED_PHOTO_PATH = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function uploadedPhotoKey(photoUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(photoUrl);
  } catch {
    return null;
  }
  const envHost = process.env.R2_PUBLIC_URL ? new URL(process.env.R2_PUBLIC_URL).hostname : null;
  const ownHost =
    url.hostname === envHost ||
    /(^|\.)(mndallan|dasty2mndalan)\.com$/.test(url.hostname);
  if (!ownHost) return null;
  return UPLOADED_PHOTO_PATH.exec(url.pathname)?.[1] ?? null;
}

// Whether a link sent by a seller is a photo uploaded to this site. Stricter than
// uploadedPhotoKey: the link must be exactly what the upload form makes. A photo
// on any other server could be swapped after approval, and would see every
// visitor. The old domain is left out: no stored photo uses it any more.
function isUploadedPhoto(photoUrl: string): boolean {
  const isDev = process.env.R2_PUBLIC_URL?.startsWith("https://dev-assets.");
  const base = isDev ? "https://dev-assets.mndallan.com" : "https://assets.mndallan.com";
  if (photoUrl.startsWith(`${base}/`) && UPLOADED_PHOTO_PATH.test(photoUrl.slice(base.length))) return true;
  // Localhost uploads go to Convex storage while mock login is on (devUploads.ts).
  const storage = `${process.env.CONVEX_CLOUD_URL}/api/storage/`;
  return process.env.ALLOW_MOCK_AUTH === "true" &&
    photoUrl.startsWith(storage) && /^[0-9a-f-]{36}$/.test(photoUrl.slice(storage.length));
}

// Removes the product's photo files from R2 — but only files no other product
// uses (reposts and sold-unit entries share the original's photo URLs, possibly
// under another host name, so files are compared by key). Best effort: a storage
// hiccup must never block deleting the product itself.
async function deleteUnusedR2Photos(ctx: MutationCtx, product: Doc<"products">) {
  await deleteUnusedR2Files(ctx, product.photos, product._id);
}

// A payment receipt is one photo that several sales may link to. Once no sale
// links to it any more (and it isn't a product photo), delete it from R2 so it
// doesn't take storage. Call after the sale(s) dropping it are patched.
async function deleteUnusedReceipts(ctx: MutationCtx, urls: (string | undefined)[]) {
  const keys = new Map<string, string>();
  for (const url of urls) {
    const key = url ? uploadedPhotoKey(url) : null;
    if (key) keys.set(key, url!);
  }
  if (keys.size === 0) return;
  for (const p of await ctx.db.query("products").collect()) {
    for (const url of [p.feeReceiptUrl, ...p.photos]) {
      const key = url ? uploadedPhotoKey(url) : null;
      if (key) keys.delete(key);
    }
  }
  for (const key of keys.keys()) {
    try {
      await r2.deleteObject(ctx, key);
    } catch (err) {
      console.error(`Could not delete R2 receipt ${key}`, err);
    }
  }
}

// Deletes the R2 files behind `urls` that no product other than `skipId` uses,
// as a photo or as a payment receipt.
async function deleteUnusedR2Files(ctx: MutationCtx, urls: string[], skipId?: Id<"products">) {
  const keys = new Set<string>();
  for (const url of urls) {
    const key = uploadedPhotoKey(url);
    if (key) keys.add(key);
  }
  if (keys.size === 0) return;

  const others = await ctx.db.query("products").collect();
  for (const p of others) {
    if (p._id === skipId) continue;
    for (const url of [p.feeReceiptUrl, ...p.photos]) {
      const key = url ? uploadedPhotoKey(url) : null;
      if (key) keys.delete(key);
    }
  }
  for (const key of keys) {
    try {
      await r2.deleteObject(ctx, key);
    } catch (err) {
      console.error(`Could not delete R2 photo ${key}`, err);
    }
  }
}

async function deleteProductData(ctx: MutationCtx, product: Doc<"products">) {
  const notifications = await ctx.db
    .query("notifications")
    .withIndex("by_productId", (q) =>
      q.eq("productId", product._id as string),
    )
    .collect();
  for (const notification of notifications) {
    await ctx.db.delete(notification._id);
  }
  const stats = await ctx.db
    .query("productStats")
    .withIndex("by_productId", (q) => q.eq("productId", product._id))
    .unique();
  if (stats) await ctx.db.delete(stats._id);

  // Development mock uploads use Convex storage rather than R2. Remove those
  // objects when their product is deleted; R2 URLs are left to the R2 lifecycle.
  const convexCloudUrl = process.env.CONVEX_CLOUD_URL;
  if (convexCloudUrl) {
    const storageOrigin = new URL(convexCloudUrl).origin;
    for (const photo of product.photos) {
      try {
        const url = new URL(photo);
        const match = url.pathname.match(/^\/api\/storage\/([^/]+)$/);
        if (url.origin === storageOrigin && match) {
          await ctx.storage.delete(match[1] as Id<"_storage">);
        }
      } catch {
        // Invalid/external image URLs have no Convex storage object to remove.
      }
    }
  }

  await deleteUnusedR2Photos(ctx, product);
  await ctx.db.delete(product._id);
}

export const getPublicById = query({
  args: { id: v.string() },
  returns: v.union(v.null(), publicProductValidator),
  handler: async (ctx, { id }) => {
    const productId = ctx.db.normalizeId("products", id);
    if (!productId) return null;
    const product = await ctx.db.get(productId);
    if (!product || product.status !== "approved") return null;
    const inactiveIds = await getInactiveSellerIds(ctx);
    if (inactiveIds.has(product.sellerId)) return null;
    // Store names are never shown to buyers, only whether it is a store product.
    const [withDiscount] = await toPublicWithDiscounts(ctx, [product]);
    return withDiscount;
  },
});

export const getPublic = query({
  args: {},
  handler: async (ctx) => {
    const inactiveIds = await getInactiveSellerIds(ctx);
    const products = await ctx.db
      .query("products")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    return await toPublicWithDiscounts(
      ctx,
      products.filter((p) => !inactiveIds.has(p.sellerId)),
    );
  },
});

// Cities that currently have at least one live product — feeds the buyer home
// page City filter (the page only loads products a screenful at a time, so it
// can't work this out itself). Hops from city to city through the index, so it
// reads a few documents per city rather than every product.
export const listCities = query({
  args: { stores: v.optional(v.boolean()) },
  returns: v.array(v.string()),
  handler: async (ctx, { stores }) => {
    const inactiveIds = await getInactiveSellerIds(ctx);
    const cities: string[] = [];
    let last = "";
    for (let i = 0; i < 200; i++) {
      const next = await ctx.db
        .query("products")
        .withIndex("by_status_city", (q) => q.eq("status", "approved").gt("city", last))
        .first();
      if (!next) break;
      const city = next.city;
      last = city;
      for await (const p of ctx.db
        .query("products")
        .withIndex("by_status_city", (q) => q.eq("status", "approved").eq("city", city))) {
        if (!inactiveIds.has(p.sellerId) && (!stores || !!p.storeId)) {
          cities.push(city);
          break;
        }
      }
    }
    return cities;
  },
});

// Whether any store product is live right now — the home page shows its
// "Stores" filter only then. Starts from the (few) stores and stops at the first
// live product found.
export const hasStoreProducts = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const stores = await ctx.db.query("stores").collect();
    if (stores.length === 0) return false;
    const inactiveIds = await getInactiveSellerIds(ctx);
    for (const store of stores) {
      for await (const p of ctx.db
        .query("products")
        .withIndex("by_store", (q) => q.eq("storeId", store._id))) {
        if (p.status === "approved" && !inactiveIds.has(p.sellerId)) return true;
      }
    }
    return false;
  },
});

// Brands that live products have — in a category, or across all — with how many
// live products each has, so brand lists can put the most popular first. Hops
// from brand to brand through the index. `stores` limits it to store products.
export const listBrands = query({
  args: { category: v.optional(v.string()), stores: v.optional(v.boolean()) },
  returns: v.array(v.object({ brand: v.string(), count: v.number() })),
  handler: async (ctx, { category, stores }) => {
    const inactiveIds = await getInactiveSellerIds(ctx);
    const hasCategory = !!category && category !== "all";
    const brands: { brand: string; count: number }[] = [];
    let last = "";
    for (let i = 0; i < 300; i++) {
      const next = hasCategory
        ? await ctx.db
            .query("products")
            .withIndex("by_status_category_brand", (q) =>
              q.eq("status", "approved").eq("category", category!).gt("brand", last),
            )
            .first()
        : await ctx.db
            .query("products")
            .withIndex("by_status_brand", (q) => q.eq("status", "approved").gt("brand", last))
            .first();
      if (!next || !next.brand) break;
      const brand = next.brand;
      last = brand;
      const sameBrand = hasCategory
        ? ctx.db
            .query("products")
            .withIndex("by_status_category_brand", (q) =>
              q.eq("status", "approved").eq("category", category!).eq("brand", brand),
            )
        : ctx.db
            .query("products")
            .withIndex("by_status_brand", (q) => q.eq("status", "approved").eq("brand", brand));
      let count = 0;
      for await (const p of sameBrand) {
        if (!inactiveIds.has(p.sellerId) && (!stores || !!p.storeId)) count++;
      }
      if (count > 0) brands.push({ brand, count });
    }
    return brands;
  },
});

// "Similar products" strip on the product page: only same-category approved
// products, capped, instead of the whole catalogue. The client shuffles and
// shows 10.
export const getRelated = query({
  args: { category: v.string(), excludeId: v.optional(v.string()) },
  handler: async (ctx, { category, excludeId }) => {
    const inactiveIds = await getInactiveSellerIds(ctx);
    const products = await ctx.db
      .query("products")
      .withIndex("by_status_category", (q) =>
        q.eq("status", "approved").eq("category", category),
      )
      .order("desc")
      .take(60);
    return await toPublicWithDiscounts(
      ctx,
      products.filter((p) => p._id !== excludeId && !inactiveIds.has(p.sellerId)),
    );
  },
});

// Returns featured products sorted by position (1-10) with rotation for same-position products
export const getFeatured = query({
  args: { stores: v.optional(v.boolean()) },
  handler: async (ctx, { stores }) => {
    const today = new Date().toISOString().slice(0, 10);
    const inactiveIds = await getInactiveSellerIds(ctx);
    const all = await ctx.db
      .query("products")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const featured = all.filter(
      (p) =>
        !inactiveIds.has(p.sellerId) &&
        (!stores || !!p.storeId) &&
        p.featured &&
        (!p.featuredUntil || p.featuredUntil >= today),
    );

    // Split into positioned and unpositioned products
    const positioned = featured.filter((p) => p.featuredPosition !== undefined);
    const unpositioned = featured.filter((p) => p.featuredPosition === undefined);

    // Sort positioned by position (1-10), apply rotation within each position
    const sortedPositioned = [];
    for (let pos = 1; pos <= 10; pos++) {
      const productsAtPosition = positioned
        .filter((p) => p.featuredPosition === pos)
        .sort((a, b) => a._id.localeCompare(b._id)); // Deterministic stable sort by ID

      if (productsAtPosition.length > 0) {
        // Calculate rotation offset based on current time (rotate every 10 seconds)
        const rotationOffset = Math.floor(Date.now() / 10000) % productsAtPosition.length;
        // Rotate array by offset
        const rotated = [
          ...productsAtPosition.slice(rotationOffset),
          ...productsAtPosition.slice(0, rotationOffset),
        ];
        sortedPositioned.push(...rotated);
      }
    }

    // Sort unpositioned by featuredAt descending (newest first)
    const sortedUnpositioned = unpositioned.sort((a, b) => {
      const aTime = a.featuredAt ? new Date(a.featuredAt).getTime() : 0;
      const bTime = b.featuredAt ? new Date(b.featuredAt).getTime() : 0;
      return bTime - aTime;
    });

    // Return positioned first, then unpositioned
    return await toPublicWithDiscounts(ctx, [...sortedPositioned, ...sortedUnpositioned]);
  },
});

// Paginated version — used by the buyer listing page
export const getPublicPaginated = query({
  args: {
    paginationOpts: paginationOptsValidator,
    category: v.optional(v.string()),
    // true = only store products (the home page "Stores" filter); otherwise all.
    stores: v.optional(v.boolean()),
    brand: v.optional(v.string()),
    // Price order for the whole list, not just the loaded part. Omitted:
    // newest approved first.
    sort: v.optional(v.union(v.literal("price_asc"), v.literal("price_desc"))),
  },
  handler: async (ctx, { paginationOpts, category, stores, brand, sort }) => {
    const inactiveIds = await getInactiveSellerIds(ctx);
    const hasCategory = !!category && category !== "all";
    const products = ctx.db.query("products");
    const byPrice = () =>
      hasCategory && brand
        ? products.withIndex("by_status_and_category_and_brand_and_price", (q) =>
            q.eq("status", "approved").eq("category", category!).eq("brand", brand),
          )
        : brand
          ? products.withIndex("by_status_and_brand_and_price", (q) => q.eq("status", "approved").eq("brand", brand))
          : hasCategory
            ? products.withIndex("by_status_and_category_and_price", (q) =>
                q.eq("status", "approved").eq("category", category!),
              )
            : products.withIndex("by_status_and_price", (q) => q.eq("status", "approved"));
    const base = sort ? byPrice() :
      hasCategory && brand
        ? products.withIndex("by_status_and_category_and_brand_and_approvedAt", (q) =>
            q.eq("status", "approved").eq("category", category!).eq("brand", brand),
          )
        : brand
          ? products.withIndex("by_status_and_brand_and_approvedAt", (q) => q.eq("status", "approved").eq("brand", brand))
          : hasCategory
            ? products.withIndex("by_status_and_category_and_approvedAt", (q) =>
                q.eq("status", "approved").eq("category", category!),
              )
            : products.withIndex("by_status_and_approvedAt", (q) => q.eq("status", "approved"));
    const q = stores ? base.filter((f) => f.neq(f.field("storeId"), undefined)) : base;

    const result = await q.order(sort === "price_asc" ? "asc" : "desc").paginate(paginationOpts);
    return {
      ...result,
      page: await toPublicWithDiscounts(
        ctx,
        result.page.filter((p) => !inactiveIds.has(p.sellerId)),
      ),
    };
  },
});

// A seller's dashboard list: their own products, plus — for a store-owner
// account — every product of the linked store posted by the managing seller
// (read-only, with the manager's identity and phone stripped).
export const getBySeller = query({
  args: {},
  handler: async (ctx) => {
    const seller = await requireCurrentSeller(ctx);
    const me = seller._id.toString();
    // Items sold elsewhere stay in the seller's list for 30 days, then drop off
    // (the admin keeps them).
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const shown = (p: Doc<"products">) => p.status !== "sold_elsewhere" || (p.soldElsewhereAt ?? "") >= cutoff;
    const own = (await ctx.db
      .query("products")
      .withIndex("by_seller", q => q.eq("sellerId", me))
      .collect()).filter(shown);
    const linked = await ctx.db
      .query("stores")
      .withIndex("by_linked_user", (q) => q.eq("linkedUserId", seller._id))
      .first();
    const mine = own.map((p) => pick(p, OWN_PRODUCT_FIELDS));
    if (!linked) return mine;
    const storeProducts = await ctx.db
      .query("products")
      .withIndex("by_store", q => q.eq("storeId", linked._id))
      .collect();
    const ownIds = new Set(own.map(p => p._id));
    const managed = storeProducts
      .filter(p => !ownIds.has(p._id) && shown(p))
      .map((p) => ({ ...pick(p, STORE_OWNER_FIELDS), postedByManager: true as const }));
    return [...mine, ...managed].sort((a, b) => a._creationTime - b._creationTime);
  },
});

export const getAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const products = await ctx.db.query("products").collect();
    const sellers  = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "seller"))
      .collect();
    const sellerMap = new Map(sellers.map(s => [s._id.toString(), s]));
    const stores   = await ctx.db.query("stores").collect();
    const storeMap = new Map(stores.map(st => [st._id.toString(), st.name]));
    const discounts = await loadStoreDiscounts(ctx);
    return products.map(p => ({
      ...p,
      // The product keeps the name and number from the day it was posted; the
      // admin needs the ones on the seller's account now.
      sellerName: sellerMap.get(p.sellerId)?.name || p.sellerName,
      sellerPhone: sellerMap.get(p.sellerId)?.phone || p.sellerPhone,
      sellerAddress: sellerMap.get(p.sellerId)?.address ?? "",
      storeName: p.storeId ? (storeMap.get(p.storeId.toString()) ?? "") : "",
      storeDiscount: p.storeId ? discounts.get(p.storeId) : undefined,
    }));
  },
});

export const add = mutation({
  args: {
    title: v.string(),
    description: v.string(),
    category: categoryValidator,
    brand: v.optional(v.string()),
    condition: conditionValidator,
    price: v.number(),
    boughtFor: boughtForArg,
    photos: v.array(v.string()),
    storeId: v.optional(v.id("stores")),
    stock: v.optional(v.number()),
  },
  returns: v.id("products"),
  handler: async (ctx, { title: typedTitle, ...rest }) => {
    const args = { ...rest, title: oneLine(typedTitle) };
    const seller = await requireCurrentSeller(ctx);
    validateListingInput(args);
    await checkPostingLimits(ctx, seller);
    const { store, storeId } = await resolveStoreListing(ctx, seller, args.storeId, args.stock);
    // Check for active offer and adjust fee accordingly
    const today = new Date().toISOString().slice(0, 10);
    const allOffers = await ctx.db.query("offers")
      .filter(q => q.eq(q.field("isActive"), true)).collect();
    const activeOffer = allOffers.find(o => o.startDate <= today && o.endDate >= today);
    const profit = resolveProfit(args.price, store ?? seller, activeOffer ?? null);
    const seq = await issueSeq(ctx);
    const id = await ctx.db.insert("products", {
      ...args,
      offerId: activeOffer?._id,
      // Store products are always new.
      condition: store ? "new" : args.condition,
      boughtFor: nextBoughtFor(args.boughtFor, undefined, !!store),
      storeId,
      seq,
      city: store?.city || seller.city || "Erbil",
      sellerId: seller._id.toString(),
      sellerName: seller.name,
      sellerPhone: seller.phone ?? "",
      profit,
      status: "pending",
      views: 0,
      dateAdded: new Date().toISOString(),
    });
    await ctx.db.insert("notifications", {
      sellerId: "ADMIN",
      productId: id,
      message: `New product submitted: "${args.title}" by ${seller.name}`,
      url: "/admin/products?tab=pending",
      read: false,
      createdAt: new Date().toISOString(),
    });
    await ctx.db.insert("adminLogs", {
      action: "product_posted",
      productId: id.toString(),
      productTitle: args.title,
      productCode: seq,
      sellerName: seller.name,
      price: args.price,
      createdAt: new Date().toISOString(),
    });
    return id;
  },
});

// What the log calls each change of status.
const STATUS_ACTIONS: Record<Doc<"products">["status"], string> = {
  approved: "approved",
  rejected: "rejected",
  pending: "status_changed_to_pending",
  sold: "marked_sold",
  paid: "marked_paid",
  deletion_requested: "status_changed_to_deletion_requested",
  sold_elsewhere: "sold_elsewhere",
};

export const updateStatus = mutation({
  args: {
    id: v.id("products"),
    status: productStatusValidator,
    // Not used: the server knows who the admin is. Pages already open send it.
    approvedBy: v.optional(v.string()),
    reviewedEdit: v.optional(v.number()),
    notes: v.optional(v.string()),
    dateSold: v.optional(v.string()),
    // Price the buyer actually paid, when it differs from the listed price.
    salePrice: v.optional(v.number()),
    // Our profit on a sale from our own stock (seller feeMode "own").
    ownProfit: v.optional(v.number()),
  },
  handler: async (ctx, { id, salePrice, ownProfit, approvedBy: _approvedBy, reviewedEdit, ...fields }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new Error("Product not found");
    if (fields.status === "approved") checkReviewedVersion(product, reviewedEdit);
    const patch: Record<string, unknown> = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    // The first approval puts a product at the top of the home feed. Approving
    // it again (after a seller edit, or a reversed sale) keeps that time, so
    // editing a listing doesn't bump it back to the top.
    if (fields.status === "approved") {
      patch.approvedAt = product.approvedAt ?? new Date().toISOString();
      patch.approvedBy = user!.email || user!.name;
    }
    if (fields.status === "sold" || fields.status === "paid") {
      Object.assign(patch, await saleTerms(ctx, product, salePrice));
      Object.assign(patch, await ownSaleTerms(ctx, product, ownProfit));
      patch.soldReportedAt = undefined;
      // the buyer follow-up is answered
      patch.followUpAt = undefined;
    } else if (product.salePrice !== undefined) {
      // Sale reversed (back to approved/pending/...): restore price and fee.
      Object.assign(patch, await listingTerms(ctx, product));
    }
    // A receipt belongs to the sale it was sent for. Switching between sold and
    // paid keeps it (paid → sold is usually undoing a tap, and the seller has
    // already paid). Only undoing the sale itself (back to live, sold
    // elsewhere, ...) drops it; the photo stays while other sales still link to
    // it. Which sales a receipt pays for is decided on the Fees page
    // (markFeesPaid), not here.
    const stillSold = fields.status === "sold" || fields.status === "paid";
    // The next sale has its own buyer and its own fee to thank for.
    if (!stillSold) {
      patch.buyerThankedAt = undefined;
      patch.sellerThankedAt = undefined;
    }
    const dropsReceipt = !!product.feeReceiptUrl && !stillSold && fields.status !== product.status;
    if (dropsReceipt) {
      patch.feeReceiptUrl = undefined;
      patch.feeReceiptAt = undefined;
    }
    await ctx.db.patch(id, patch);
    if (dropsReceipt) await deleteUnusedReceipts(ctx, [product.feeReceiptUrl]);
    const saleNotes = [
      salePrice !== undefined && salePrice !== product.price ? `Sale price ${iqd(salePrice)}` : null,
      ownProfit !== undefined ? `Our profit ${iqd(ownProfit)}` : null,
    ].filter(Boolean).join(" · ");
    await logProductAction(ctx, user!, STATUS_ACTIONS[fields.status], product,
      (stillSold ? saleNotes : fields.notes) || undefined);
  },
});

// The admin adds the receipt for one sale themselves, usually a photo the
// seller sent on WhatsApp instead of uploading it. Replaces any receipt the
// sale had (the old photo goes, unless another sale still uses it).
export const adminSetFeeReceipt = mutation({
  args: { id: v.id("products"), url: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, url }) => {
    const { user } = await requireAdmin(ctx);
    const link = url.trim();
    if (!link) throw new ConvexError("No receipt to save");
    if (link.length > 2000) throw new ConvexError("Receipt link is too long");
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    if (product.status !== "sold" && product.status !== "paid") throw new ConvexError("Only a sold or paid sale can have a receipt.");
    const old = product.feeReceiptUrl;
    await ctx.db.patch(id, { feeReceiptUrl: link, feeReceiptAt: new Date().toISOString() });
    if (old && old !== link) await deleteUnusedReceipts(ctx, [old]);
    await ctx.db.insert("adminLogs", {
      adminName: user!.name,
      action: "fee_receipt_admin_uploaded",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      notes: old ? "Replaced the receipt" : undefined,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

// Gives a sale a receipt the seller already sent for another of their sales,
// when one payment covered both but the receipt only reached one. It links
// the same photo: nothing is uploaded or copied.
export const linkFeeReceipt = mutation({
  args: { id: v.id("products"), fromId: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id, fromId }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    const from = await ctx.db.get(fromId);
    if (!product || !from || !from.feeReceiptUrl) throw new ConvexError("That receipt is no longer there.");
    if (product.sellerId !== from.sellerId) throw new ConvexError("The receipt is from another seller.");
    if (product.status !== "sold" && product.status !== "paid") throw new ConvexError("Only a sold or paid sale can have a receipt.");
    await ctx.db.patch(id, { feeReceiptUrl: from.feeReceiptUrl, feeReceiptAt: from.feeReceiptAt });
    await ctx.db.insert("adminLogs", {
      adminName: user!.name,
      action: "fee_receipt_linked",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      notes: from.seq ? `Receipt from #${from.seq}` : undefined,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

// Fees page: the admin ticks the sales a seller's payment covers and marks them
// paid in one go. Their receipt stays on them as the record (it is one photo;
// each sale only holds its link). It comes off the seller's other unpaid sales,
// which still owe.
export const markFeesPaid = mutation({
  args: { ids: v.array(v.id("products")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    const { user } = await requireAdmin(ctx);
    if (ids.length === 0) throw new ConvexError("Tick the sales that were paid");
    const paid: Doc<"products">[] = [];
    for (const id of ids) {
      const product = await ctx.db.get(id);
      if (!product || product.status !== "sold") {
        throw new ConvexError("A sale changed meanwhile. Refresh and try again.");
      }
      paid.push(product);
    }
    for (const product of paid) {
      await ctx.db.patch(product._id, {
        status: "paid",
        ...(await saleTerms(ctx, product, undefined)),
        ...(await ownSaleTerms(ctx, product, undefined)),
        soldReportedAt: undefined,
        followUpAt: undefined,
      });
      await logProductAction(ctx, user!, "marked_paid", product);
    }
    const receipts = new Set(paid.map((p) => p.feeReceiptUrl).filter(Boolean));
    if (receipts.size === 0) return null;
    for (const sellerId of new Set(paid.map((p) => p.sellerId))) {
      const others = await ctx.db
        .query("products")
        .withIndex("by_seller", (q) => q.eq("sellerId", sellerId))
        .collect();
      for (const o of others) {
        if (o.status === "sold" && !ids.includes(o._id) && o.feeReceiptUrl && receipts.has(o.feeReceiptUrl)) {
          await ctx.db.patch(o._id, { feeReceiptUrl: undefined, feeReceiptAt: undefined });
        }
      }
    }
    return null;
  },
});

// One-off: products approved before approvedAt was recorded get their posting
// time, so they keep their place in the home feed. Safe to run again.
//   npx convex run products:backfillApprovedAt
export const backfillApprovedAt = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), updated: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { cursor, updated = 0 }) => {
    const page = await ctx.db.query("products").paginate({ cursor: cursor ?? null, numItems: 200 });
    let n = updated;
    for (const p of page.page) {
      if (p.approvedAt || p.status === "pending" || p.status === "rejected") continue;
      await ctx.db.patch(p._id, { approvedAt: p.dateAdded });
      n++;
    }
    if (page.isDone) console.log(`backfillApprovedAt: ${n} products updated`);
    else await ctx.scheduler.runAfter(0, internal.products.backfillApprovedAt, { cursor: page.continueCursor, updated: n });
    return null;
  },
});

// Stocked store products: selling one unit takes it off the stock and records
// it as its own sold (fee pending) or paid copy of the listing, so the sold and
// paid tabs and earnings count every unit. The original stays approved and
// visible until its last unit, which uses the normal sold/paid status flow. A
// sold copy is later marked paid through the normal status menu.
export const markUnitSold = mutation({
  args: {
    id: v.id("products"),
    status: v.union(v.literal("sold"), v.literal("paid")),
    salePrice: v.optional(v.number()),
    // Our profit on a sale from our own stock (seller feeMode "own").
    ownProfit: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, status, salePrice, ownProfit }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new Error("Product not found");
    if (product.status !== "approved") throw new Error("Only approved products can be sold");
    const stock = product.stock ?? 1;
    if (stock <= 1) throw new Error("Last unit: use the normal sold/paid status instead");

    const { _id, _creationTime, stock: _stock, featured: _featured, featuredUntil: _fu,
      featuredAt: _fa, featuredPosition: _fp, views: _views,
      buyerThankedAt: _bt, sellerThankedAt: _st, ...snapshot } = product;
    const terms = await saleTerms(ctx, product, salePrice);
    const own = await ownSaleTerms(ctx, product, ownProfit);
    await ctx.db.insert("products", {
      ...snapshot,
      ...terms,
      status,
      ...own,
      dateSold: new Date().toISOString(),
      soldFromId: id,
    });
    // A unit sold answers the buyer follow-up; the next buyer starts a new one.
    await ctx.db.patch(id, { stock: stock - 1, soldReportedAt: undefined, followUpAt: undefined });
    await logProductAction(ctx, user!, STATUS_ACTIONS[status], product, `1 unit, ${stock - 1} left`);
    return null;
  },
});

// Buyer changed their mind: a sold/paid unit goes back on the shelf. The unit
// entry is removed and its listing gets +1 stock. If that listing is gone or
// already sold out, the entry itself becomes a live single-unit listing again.
export const returnUnit = mutation({
  args: { id: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const { user } = await requireAdmin(ctx);
    const unit = await ctx.db.get(id);
    if (!unit || !unit.soldFromId) throw new Error("Not a sold unit of a stocked product");
    if (unit.status !== "sold" && unit.status !== "paid") {
      throw new Error("Only sold or paid units can be returned");
    }
    const original = await ctx.db.get(unit.soldFromId);
    if (original && original.status === "approved") {
      await ctx.db.patch(original._id, { stock: (original.stock ?? 1) + 1 });
      await deleteProductData(ctx, unit);
    } else {
      await ctx.db.patch(id, {
        status: "approved",
        dateSold: undefined,
        soldFromId: undefined,
        buyerThankedAt: undefined,
        sellerThankedAt: undefined,
        ...(await listingTerms(ctx, unit)),
      });
    }
    await logProductAction(ctx, user!, "unit_returned", unit, "Unit returned to stock");
    return null;
  },
});

// Admin edit of a product's details, at any status. Store products are always
// "new", so their condition is kept as new whatever is sent.
//
// `price` lets the admin record a negotiated price for the seller. Before the
// sale it changes the listed price; once sold or paid it sets the sale price
// (the listed price stays as the original). Either way the service fee is
// worked out again on the new price, with the offer from the posting day, and
// the seller is told. The product keeps its status (no new review).
export const adminUpdateDetails = mutation({
  args: {
    id: v.id("products"),
    title: v.string(),
    category: categoryValidator,
    brand: v.optional(v.string()),
    condition: conditionValidator,
    description: v.string(),
    price: v.optional(v.number()),
    boughtFor: boughtForArg,
    reviewedEdit: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, title, category, brand, condition, description, price, boughtFor, reviewedEdit }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    // Saving over an edit the admin hasn't seen would undo it.
    checkReviewedVersion(product, reviewedEdit);
    if (!oneLine(title)) throw new ConvexError("Title is required");
    checkTextLengths({ title, description, brand });
    checkBoughtFor(boughtFor);

    let pricePatch: Partial<Doc<"products">> = {};
    const sold = product.status === "sold" || product.status === "paid";
    const current = sold ? (product.salePrice ?? product.price) : product.price;
    if (price !== undefined && price !== current) {
      if (!Number.isInteger(price) || price < 1_000) {
        throw new ConvexError("Price must be a whole number of at least 1,000 IQD");
      }
      const store = product.storeId ? await ctx.db.get(product.storeId) : null;
      const sellerId = ctx.db.normalizeId("users", product.sellerId);
      const seller = sellerId ? await ctx.db.get(sellerId) : null;
      const profit = resolveProfit(price, store ?? seller, await postingOffer(ctx, product));
      pricePatch = sold
        ? { salePrice: price === product.price ? undefined : price, profit }
        : { price, profit };
      if (sellerId) {
        await ctx.db.insert("notifications", {
          sellerId: sellerId.toString(),
          productId: id,
          message: `The price of "${title.trim()}" was updated to ${price.toLocaleString("en-US")} IQD (was ${current.toLocaleString("en-US")} IQD)`,
          url: "/seller",
          read: false,
          createdAt: new Date().toISOString(),
        });
      }
    }

    const details = {
      title: oneLine(title),
      category,
      brand: brand?.trim() || undefined,
      condition: product.storeId ? ("new" as const) : condition,
      description: description.trim(),
      boughtFor: nextBoughtFor(boughtFor, product.boughtFor, !!product.storeId),
    };
    await ctx.db.patch(id, { ...details, ...pricePatch });
    const changed: string[] = (["title", "category", "brand", "condition", "description"] as const)
      .filter((k) => (product[k] ?? "") !== (details[k] ?? ""));
    if (price !== undefined && price !== current) {
      changed.push(`${sold ? "sale price" : "price"} ${current.toLocaleString("en-US")} → ${iqd(price)}`);
    }
    if (details.boughtFor !== product.boughtFor) {
      const shown = (n?: number) => (n ? iqd(n) : "none");
      changed.push(`bought for ${shown(product.boughtFor)} → ${shown(details.boughtFor)}`);
    }
    if (changed.length) await logProductAction(ctx, user!, "details_changed", product, `Changed: ${changed.join(", ")}`);
    return null;
  },
});

export const getById = query({
  args: { id: v.id("products") },
  handler: async (ctx, { id }) => {
    const product = await ctx.db.get(id);
    if (!product) return null;

    const { user } = await getCurrentUser(ctx);
    const isAdmin = isAdminUser(user);
    if (!isAdmin) {
      const seller = await requireCurrentSeller(ctx);
      // Someone else's post looks the same as one that doesn't exist.
      if (product.sellerId !== seller._id.toString()) return null;
    }
    const offer = await postingOffer(ctx, product);
    return {
      ...(isAdmin ? product : pick(product, OWN_PRODUCT_FIELDS)),
      postingOffer: offer ? { title: offer.title, type: offer.type, flatFeeAmount: offer.flatFeeAmount, ended: offerEnded(offer) } : null,
    };
  },
});

export const sellerUpdate = mutation({
  args: {
    id: v.id("products"),
    title: v.string(),
    description: v.string(),
    category: categoryValidator,
    brand: v.optional(v.string()),
    condition: conditionValidator,
    price: v.number(),
    boughtFor: boughtForArg,
    photos: v.array(v.string()),
    storeId: v.optional(v.id("stores")),
    stock: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, title, ...rest }) => {
    const fields = { ...rest, title: oneLine(title) };
    const seller = await requireCurrentSeller(ctx);
    validateListingInput(fields);
    const product = await ctx.db.get(id);
    if (!product) throw new Error("Product not found");
    if (product.sellerId !== seller._id.toString()) {
      throw new Error("Not authorized");
    }
    const { store, storeId } = await resolveStoreListing(ctx, seller, fields.storeId, fields.stock, product.storeId);
    // The same statuses as the edit page (seller-edit.jsx).
    if (product.status !== "pending" && product.status !== "approved" && product.status !== "rejected") {
      throw new ConvexError("This product can't be edited any more");
    }
    // The fee follows the offer from the day the product was first posted, so
    // editing an older product during an offer doesn't give it the offer's fee.
    // Another category means another item, so that no longer counts once the offer
    // has ended. The form (ProductForm.jsx) shows the fee by the same rule.
    const offer = await postingOffer(ctx, product);
    const dropsOffer = !!offer && fields.category !== product.category && offerEnded(offer);
    const profit = resolveProfit(fields.price, store ?? seller, dropsOffer ? null : offer);
    await ctx.db.patch(id, {
      ...fields,
      // The form leaves out what the seller emptied, and a patch keeps what it isn't given.
      brand: fields.brand,
      stock: fields.stock,
      condition: store ? "new" : fields.condition,
      boughtFor: nextBoughtFor(fields.boughtFor, product.boughtFor, !!store),
      storeId,
      ...(store?.city ? { city: store.city } : {}),
      profit,
      ...(dropsOffer ? { offerDropped: true } : {}),
      editCount: (product.editCount ?? 0) + 1,
      status: "pending",
      storyCrop: keptStoryCrop(product.storyCrop, fields.photos),
      // The main photo is the admin's choice: keep it if that photo is still
      // there (it may have moved), otherwise the first photo is main.
      mainPhotoIndex: (() => {
        const mainUrl = product.photos[product.mainPhotoIndex ?? 0];
        const at = mainUrl ? fields.photos.indexOf(mainUrl) : -1;
        return at > 0 ? at : undefined;
      })(),
    });
    // Editing again before the admin has looked replaces the earlier notice, so
    // the bell holds one unread notice per edited product.
    const notices = await ctx.db
      .query("notifications")
      .withIndex("by_productId", (q) => q.eq("productId", id))
      .order("desc")
      .take(20);
    for (const n of notices) {
      if (n.sellerId === "ADMIN" && !n.read && n.message.startsWith("Product resubmitted")) await ctx.db.delete(n._id);
    }
    await ctx.db.insert("notifications", {
      sellerId: "ADMIN",
      productId: id,
      message: `Product resubmitted for review: "${fields.title}" by ${product.sellerName}`,
      url: "/admin/products?tab=pending",
      read: false,
      createdAt: new Date().toISOString(),
    });
    const oldPhotoCount = product.photos?.length ?? 0;
    const newPhotoCount = fields.photos?.length ?? 0;
    const notes: string[] = [];
    if (newPhotoCount > oldPhotoCount) {
      notes.push(`Added ${newPhotoCount - oldPhotoCount} photo(s)`);
    } else if (newPhotoCount < oldPhotoCount) {
      notes.push(`Removed ${oldPhotoCount - newPhotoCount} photo(s)`);
    }
    if (fields.category !== product.category) notes.push(`Category: ${product.category} → ${fields.category}`);
    if (dropsOffer) notes.push(`"${offer.title}" had ended, normal fee now`);
    await ctx.db.insert("adminLogs", {
      action: "product_edited",
      productId: id.toString(),
      productTitle: fields.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      price: fields.price,
      notes: notes.join(" · ") || undefined,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const requestDelete = mutation({
  args: { id: v.id("products"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, reason }) => {
    const seller = await requireCurrentSeller(ctx);
    const product = await ctx.db.get(id);
    if (!product || product.sellerId !== seller._id.toString()) {
      throw new ConvexError("Not authorized");
    }
    if (product.status !== "approved" && product.status !== "pending" && product.status !== "rejected") {
      throw new ConvexError("This product cannot be requested for deletion");
    }
    const text = reason.trim();
    if (!text) throw new ConvexError("Please give a reason");
    if (text.length > 300) throw new ConvexError("Reason is too long");

    const now = new Date().toISOString();
    await ctx.db.patch(id, {
      status: "deletion_requested",
      deleteRequestedAt: now,
      deleteRequestReason: text,
      deleteRequestFrom: product.status,
    });
    await ctx.db.insert("notifications", {
      sellerId: "ADMIN",
      productId: id,
      message: `Deletion requested: "${product.title}" by ${seller.name}`,
      url: "/admin/products?tab=deletion_requested",
      read: false,
      createdAt: now,
    });
    await ctx.db.insert("adminLogs", {
      action: "delete_requested",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: seller.name,
      price: product.price,
      notes: text,
      createdAt: now,
    });
    return null;
  },
});

// Seller uploads one proof-of-payment screenshot for their service fee. It is
// stamped on every owed (sold) item of theirs, so the admin stops chasing and
// just confirms with Mark paid on the Fees page. The admin is notified.
export const submitFeeReceipt = mutation({
  args: { url: v.string() },
  returns: v.number(),
  handler: async (ctx, { url }) => {
    const seller = await requireCurrentSeller(ctx);
    const link = url.trim();
    if (!link) throw new ConvexError("No receipt to send");
    if (!isUploadedPhoto(link)) throw new ConvexError("Please add the receipt photo again.");

    const owed = (await ctx.db
      .query("products")
      .withIndex("by_seller", (q) => q.eq("sellerId", seller._id.toString()))
      .collect()).filter((p) => p.status === "sold");
    if (owed.length === 0) throw new ConvexError("You have no fees to confirm");

    const now = new Date().toISOString();
    for (const p of owed) {
      await ctx.db.patch(p._id, { feeReceiptUrl: link, feeReceiptAt: now });
    }
    // a replaced receipt goes, unless a paid sale still keeps it as its record
    await deleteUnusedReceipts(ctx, owed.map((p) => p.feeReceiptUrl).filter((u) => u !== link));
    await ctx.db.insert("notifications", {
      sellerId: "ADMIN",
      productId: owed[0]._id,
      message: `Payment receipt from ${seller.name} — ${owed.length} ${owed.length === 1 ? "fee" : "fees"} to confirm`,
      url: "/admin/fees",
      read: false,
      createdAt: now,
    });
    await ctx.db.insert("adminLogs", {
      action: "fee_receipt_submitted",
      productId: owed[0]._id.toString(),
      productTitle: owed.length === 1 ? owed[0].title : `${owed.length} items`,
      sellerName: seller.name,
      createdAt: now,
    });
    return owed.length;
  },
});

// Admin decision on a deletion request: delete it, put it back live, or record
// that it sold (so the service fee is still tracked).
export const resolveDeleteRequest = mutation({
  args: {
    id: v.id("products"),
    action: v.union(v.literal("approve"), v.literal("reject"), v.literal("sold")),
  },
  returns: v.null(),
  handler: async (ctx, { id, action }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    if (product.status !== "deletion_requested") {
      throw new ConvexError("This product has no pending deletion request");
    }
    if (action === "approve") {
      await deleteProductData(ctx, product);
      await logProductAction(ctx, user!, "deleted", product, "Deletion request approved");
    } else if (action === "reject") {
      await ctx.db.patch(id, {
        status: product.deleteRequestFrom ?? "approved",
        deleteRequestedAt: undefined,
        deleteRequestReason: undefined,
        deleteRequestFrom: undefined,
      });
      await logProductAction(ctx, user!, "delete_rejected", product, "Deletion request declined");
    } else {
      if (product.deleteRequestFrom === "pending" || product.deleteRequestFrom === "rejected") {
        throw new ConvexError("This product was never approved, so it cannot be marked sold.");
      }
      if ((product.stock ?? 1) > 1) {
        throw new ConvexError("This product has several units in stock. Reject the request and sell units one at a time.");
      }
      await ctx.db.patch(id, {
        status: "sold",
        dateSold: new Date().toISOString(),
        deleteRequestedAt: undefined,
        deleteRequestReason: undefined,
        deleteRequestFrom: undefined,
        ...(await saleTerms(ctx, product)),
      });
      await logProductAction(ctx, user!, "marked_sold", product, "From a deletion request");
    }
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("products") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) return null;
    await deleteProductData(ctx, product);
    await ctx.db.insert("adminLogs", {
      action: "product_deleted",
      productId: id.toString(),
      productTitle: product.title,
      productCode: product.seq,
      sellerName: product.sellerName,
      price: product.price,
      adminName: user!.name,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const adminUpdatePhotos = mutation({
  args: {
    id:     v.id("products"),
    photos: v.optional(v.array(v.string())),
    mainPhotoIndex: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, photos, mainPhotoIndex }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    const patch: any = {};
    if (photos !== undefined) {
      if (
        photos.length < 1 ||
        photos.length > 5 ||
        photos.some((photo) => !photo.trim())
      ) {
        throw new Error("A product must have between 1 and 5 photos");
      }
      patch.photos = photos;
      patch.storyCrop = keptStoryCrop(product.storyCrop, photos);
    }
    if (mainPhotoIndex !== undefined) {
      patch.mainPhotoIndex = mainPhotoIndex;
    }
    await ctx.db.patch(id, patch);
    if (photos !== undefined) {
      const added = photos.filter((photo) => !product.photos.includes(photo)).length;
      if (added) {
        await logProductAction(ctx, user!, "photo_added", product, added === 1 ? "1 photo added" : `${added} photos added`);
      }
      const removed = product.photos.flatMap((photo, i) => (photos.includes(photo) ? [] : [i + 1]));
      if (removed.length) {
        await logProductAction(ctx, user!, "photo_removed", product, `Photo ${removed.join(", ")} removed`);
      }
    } else if (mainPhotoIndex !== undefined) {
      await logProductAction(ctx, user!, "main_photo_set", product, `Photo ${mainPhotoIndex + 1} set as main`);
    }
    return null;
  },
});

// Admin set (or cleared, with null) how the main photo is framed in the
// Instagram story. Fractions of the photo, so the same crop fits any size.
export const adminSetStoryCrop = mutation({
  args: {
    id: v.id("products"),
    crop: v.union(
      v.null(),
      v.object({ url: v.string(), x: v.number(), y: v.number(), w: v.number(), h: v.number() }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { id, crop }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    if (crop) {
      const { x, y, w, h } = crop;
      const ok = [x, y, w, h].every((n) => Number.isFinite(n)) &&
        x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.0001 && y + h <= 1.0001;
      if (!ok) throw new ConvexError("Invalid crop");
      if (!product.photos.includes(crop.url)) {
        throw new ConvexError("The photos changed meanwhile. Refresh and try again.");
      }
    }
    await ctx.db.patch(id, { storyCrop: crop ?? undefined });
    await logProductAction(ctx, user!, crop ? "story_crop_set" : "story_crop_cleared", product);
    return null;
  },
});

// Admin swapped one photo for an edited copy (e.g. rotated). The copy takes the
// same spot, so the main photo stays the same. The old file is deleted from R2
// unless another product (a repost or sold unit) still uses it.
export const adminReplacePhoto = mutation({
  args: {
    id: v.id("products"),
    index: v.number(),
    oldUrl: v.string(),
    newUrl: v.string(),
    // For the log: quarter turns when it was rotated, otherwise it was cropped.
    turns: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, index, oldUrl, newUrl, turns }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    if (product.photos[index] !== oldUrl) {
      throw new ConvexError("The photos changed meanwhile. Refresh and try again.");
    }
    const photos = [...product.photos];
    photos[index] = newUrl;
    await ctx.db.patch(id, { photos, storyCrop: keptStoryCrop(product.storyCrop, photos) });
    if (!photos.includes(oldUrl)) await deleteUnusedR2Files(ctx, [oldUrl]);
    await logProductAction(ctx, user!, turns ? "photo_rotated" : "photo_cropped", product,
      turns ? `Photo ${index + 1} rotated ${turns * 90}°` : `Photo ${index + 1} cropped`);
    return null;
  },
});

export const setFeatured = mutation({
  args: {
    id:                v.id("products"),
    featured:          v.boolean(),
    featuredUntil:     v.optional(v.string()), // "YYYY-MM-DD"
    featuredPosition:  v.optional(v.number()), // 1-10 or undefined
  },
  handler: async (ctx, { id, featured, featuredUntil, featuredPosition }) => {
    const { user } = await requireAdmin(ctx);
    const product = await ctx.db.get(id);
    if (!product) throw new ConvexError("Product not found");
    const validatedPosition = featuredPosition && featuredPosition >= 1 && featuredPosition <= 10 ? featuredPosition : undefined;
    await ctx.db.patch(id, {
      featured,
      featuredUntil: featured ? featuredUntil : undefined,
      featuredAt: featured ? new Date().toISOString() : undefined,
      featuredPosition: featured ? validatedPosition : undefined,
    });
    const notes = [
      featuredUntil ? `Until ${featuredUntil}` : "No end date",
      validatedPosition ? `Position #${validatedPosition}` : null,
    ].filter(Boolean).join(" · ");
    await logProductAction(ctx, user!, featured ? "featured" : "unfeatured", product, featured ? notes : undefined);
  },
});

// Ends sponsorships whose featuredUntil date has passed. Internal: only the
// daily job in crons.ts runs it.
export const cleanupExpiredFeatured = internalMutation({
  args: {},
  returns: v.object({ unfeatureCount: v.number(), today: v.string() }),
  handler: async (ctx) => {
    const today = new Date().toISOString().slice(0, 10);
    console.log(`[Cleanup] Running at ${today}`);

    const products = await ctx.db
      .query("products")
      .filter((q) => q.eq(q.field("featured"), true))
      .collect();

    console.log(`[Cleanup] Found ${products.length} featured products`);

    let unfeatureCount = 0;
    for (const product of products) {
      console.log(`[Cleanup] Checking ${product._id}: featuredUntil=${product.featuredUntil}`);

      // If product has an expiration date and it's in the past, unfeatured it
      if (product.featuredUntil && product.featuredUntil < today) {
        console.log(`[Cleanup] Unfeaturing ${product._id} (expired: ${product.featuredUntil} < ${today})`);
        await ctx.db.patch(product._id, {
          featured: false,
          featuredUntil: undefined,
          featuredPosition: undefined,
        });
        unfeatureCount++;
      }
    }

    console.log(`[Cleanup] Unfeatured ${unfeatureCount} products`);
    return { unfeatureCount, today };
  },
});

// Temporary query to check unique categories in database
export const getUniqueCategoriesDebug = query({
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    const categories = new Set(products.map(p => p.category));
    return Array.from(categories).sort();
  },
});

// ⚠️ DEVELOPMENT ONLY: Clear all products from dev database.
// Two locks, both fail closed on production: an admin must be logged in, and the
// deployment must be explicitly marked as a dev/local one (ALLOW_MOCK_AUTH is
// "true" on dev and local, unset on production — the same flag devUploads uses).
export const devClearAllProducts = mutation({
  args: { confirmDelete: v.boolean() },
  returns: v.object({ deletedCount: v.number() }),
  handler: async (ctx, { confirmDelete }) => {
    // Lock 1: only a logged-in admin, never an anonymous caller.
    await requireAdmin(ctx);

    // Lock 2: only on a deployment that opted in to dev-only tools. A missing
    // flag means production, so this blocks instead of assuming development.
    if (process.env.ALLOW_MOCK_AUTH !== "true") {
      throw new Error("❌ This tool is disabled outside development.");
    }

    if (!confirmDelete) {
      throw new Error("❌ You must confirm deletion by setting confirmDelete: true");
    }

    const products = await ctx.db.query("products").collect();
    let deletedCount = 0;

    for (const product of products) {
      await deleteProductData(ctx, product);
      deletedCount++;
    }

    console.log(`✓ [Dev] Deleted ${deletedCount} products from database`);
    return { deletedCount };
  },
});
