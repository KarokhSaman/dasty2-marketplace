import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  categoryValidator,
  conditionValidator,
  feeModeValidator,
  offerTypeValidator,
  postKindValidator,
  previousPhoneValidator,
  productStatusValidator,
  userRoleValidator,
} from "./types";

// TRANSITIONAL: `schemaValidation` is off so this final (narrowed) schema can be
// deployed over legacy Clerk-era rows — existing admins still carry
// `clerkTokenIdentifier`/`clerkUserId` and have no `phone` until
// `internal.migrate.migrateToVerifySpeed` runs. After the migration completes on
// every deployment, delete the options object below (re-enabling validation).
// See docs/verifyspeed-auth-migration.md §Operator runbook.
export default defineSchema({
  products: defineTable({
    seq: v.string(),
    title: v.string(),
    description: v.string(),
    category: v.string(),
    brand: v.optional(v.string()),
    condition: conditionValidator,
    price: v.number(),
    // What the seller says they paid for it, in IQD. Never on a store product.
    // Buyers get it only when the price is clearly lower (savingOn, discount.ts).
    boughtFor: v.optional(v.number()),
    profit: v.number(),
    photos: v.array(v.string()),
    mainPhotoIndex: v.optional(v.number()),
    // Admin-set framing of the main photo in the Instagram story: the part of
    // the photo to show, as fractions of its width/height. Tied to the photo's
    // URL, so it is ignored once that photo is replaced.
    storyCrop: v.optional(v.object({ url: v.string(), x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
    // Buyer follow-up (admin only): buyers connected to the seller, when the
    // last one was, and when to ask the seller whether it sold.
    leadCount: v.optional(v.number()),
    lastLeadAt: v.optional(v.string()),
    followUpAt: v.optional(v.string()),
    // When an admin last confirmed with the seller that it is still for sale.
    availabilityCheckedAt: v.optional(v.string()),
    // When an admin marked it sold elsewhere (outside Mndallan).
    soldElsewhereAt: v.optional(v.string()),
    // Thank-you messages (admin only): the buyer's once it is sold, the
    // seller's once the fee is paid. Cleared when the sale is undone.
    buyerThankedAt: v.optional(v.string()),
    sellerThankedAt: v.optional(v.string()),
    status: productStatusValidator,
    city: v.string(),
    sellerId: v.string(),
    sellerName: v.string(),
    sellerPhone: v.string(),
    featured:      v.optional(v.boolean()),
    featuredUntil: v.optional(v.string()), // "YYYY-MM-DD" — undefined means indefinite
    featuredAt:    v.optional(v.string()), // ISO timestamp when featured
    featuredPosition: v.optional(v.number()), // 1-10 position in carousel, undefined = date-sorted
    pinned:        v.optional(v.boolean()), // Deprecated - kept for backward compatibility with existing data
    pinnedUntil:   v.optional(v.string()), // Deprecated - kept for backward compatibility
    pinnedAt:      v.optional(v.string()), // Deprecated - kept for backward compatibility
    views: v.optional(v.number()),
    // The seller said "I sold it"; an admin confirms by marking it sold.
    soldReportedAt: v.optional(v.string()),
    // Proof the seller paid the service fee: a screenshot they upload from their
    // dashboard. Set on every owed (sold) item of theirs when they submit one.
    // The admin sees it on the Fees page and confirms with Mark paid.
    feeReceiptUrl: v.optional(v.string()),
    feeReceiptAt: v.optional(v.string()),
    notes: v.optional(v.string()),
    approvedBy: v.optional(v.string()),
    // ISO time of the first approval; the home feed is newest-approved first.
    approvedAt: v.optional(v.string()),
    dateAdded: v.string(),
    dateSold: v.optional(v.string()),
    // Store listings: product belongs to one of the seller's stores and may
    // carry a stock count. Missing stock = a single item, as before.
    storeId: v.optional(v.id("stores")),
    stock: v.optional(v.number()),
    // Set on the sold/paid entry created for one unit of a stocked listing, so
    // the unit can be returned to that listing's stock.
    soldFromId: v.optional(v.id("products")),
    // Set while status is "deletion_requested".
    deleteRequestedAt: v.optional(v.string()),
    deleteRequestReason: v.optional(v.string()),
    // Status the product had when the request was made; a rejected request restores it.
    deleteRequestFrom: v.optional(v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"))),
    // Price the buyer actually paid when it differs from `price` (store discount).
    salePrice: v.optional(v.number()),
    // The offer that was running when the product was first posted. Its fee
    // keeps following that offer, even when edited after the offer ends.
    offerId: v.optional(v.id("offers")),
    // Set when the seller changed the category after that offer had ended: from
    // then on the normal fee applies.
    offerDropped: v.optional(v.boolean()),
    // How many times the seller edited it. An approval names the version the
    // admin looked at, so an edit made meanwhile can't go live unseen.
    editCount: v.optional(v.number()),
  })
    .index("by_status",          ["status"])
    .index("by_status_category", ["status", "category"])
    .index("by_status_city",     ["status", "city"])
    // Recent sales, for the buyers still to thank.
    .index("by_status_and_dateSold", ["status", "dateSold"])
    .index("by_status_brand",          ["status", "brand"])
    .index("by_status_category_brand", ["status", "category", "brand"])
    // Home feed, newest approved first, for each filter combination.
    .index("by_status_and_approvedAt", ["status", "approvedAt"])
    .index("by_status_and_category_and_approvedAt", ["status", "category", "approvedAt"])
    .index("by_status_and_brand_and_approvedAt", ["status", "brand", "approvedAt"])
    .index("by_status_and_category_and_brand_and_approvedAt", ["status", "category", "brand", "approvedAt"])
    // Home page "price low/high" sort, for each filter combination.
    .index("by_status_and_price", ["status", "price"])
    .index("by_status_and_category_and_price", ["status", "category", "price"])
    .index("by_status_and_brand_and_price", ["status", "brand", "price"])
    .index("by_status_and_category_and_brand_and_price", ["status", "category", "brand", "price"])
    .index("by_seller",          ["sellerId"])
    .index("by_sellerId_and_status", ["sellerId", "status"])
    .index("by_store",           ["storeId"]),

  // Each time an admin connects a buyer with a product's seller.
  buyerLeads: defineTable({
    productId: v.id("products"),
    buyerPhone: v.optional(v.string()),
    adminName: v.string(),
    createdAt: v.string(),
  }).index("by_productId", ["productId"]),

  // Visitors of a product's page (convex/stats.ts), for the admin only. Kept
  // apart from the product, so a visit doesn't refresh the public lists.
  productStats: defineTable({
    productId: v.id("products"),
    since: v.string(), // "YYYY-MM-DD", the first day anything was counted
    views: v.number(),
    taps: v.number(), // on the WhatsApp button
    // The last 30 days that had visitors, oldest first.
    days: v.array(v.object({ day: v.string(), views: v.number(), taps: v.number() })),
  }).index("by_productId", ["productId"]),

  users: defineTable({
    role: userRoleValidator,
    email: v.optional(v.string()),
    name: v.string(),
    phone: v.string(), // E.164, unique login identity (VerifySpeed phone-OTP)
    city: v.optional(v.string()),
    address: v.optional(v.string()),
    registeredAt: v.string(),
    isActive: v.boolean(),
    // Negotiated service-fee arrangement. Missing/"default" = price table (or
    // active platform offer). feeValue is IQD for "flat", 0-100 for "percentage".
    feeMode: v.optional(feeModeValidator),
    feeValue: v.optional(v.number()),
    // When the admin sent the "how to post your first item" WhatsApp message
    // to a seller who signed up but never posted. Set once: never asked again.
    firstPostNudgedAt: v.optional(v.string()),
    // Set by the admin when this number has no WhatsApp (old SMS sign-ups),
    // so buyers can't reach the seller there and the admin calls instead.
    noWhatsapp: v.optional(v.boolean()),
    // When this number was last known to have WhatsApp: a login code confirmed
    // there, or the admin checked it. Neither field set = not checked yet.
    whatsappOkAt: v.optional(v.string()),
    // The seller's last few numbers, newest first (convex/phoneHistory.ts keeps
    // at most 3). A backup for the admin only: never used to log in, and never
    // given to a buyer.
    previousPhones: v.optional(v.array(previousPhoneValidator)),
    // Goes up when the login number changes, which ends every login made before
    // it, except `keptSession`: the one that made the change. Missing = 0.
    sessionVersion: v.optional(v.number()),
    keptSession: v.optional(v.string()),
  })
    .index("by_role", ["role"])
    .index("by_role_and_isActive", ["role", "isActive"])
    .index("by_email", ["email"])
    .index("by_phone", ["phone"]),

  // Monotonic counters (e.g. "seq-26" for product codes issued in 2026).
  counters: defineTable({
    name: v.string(),
    value: v.number(),
  })
    .index("by_name", ["name"]),

  stores: defineTable({
    name: v.string(),
    sellerId: v.string(),
    // The store owner's own seller account: gets this store's products in its
    // dashboard, and its own listings are locked to this store.
    linkedUserId: v.optional(v.id("users")),
    // Where the store really is. Products under the store show this city no
    // matter which account posts them. Missing = the posting seller's city.
    city: v.optional(v.string()),
    // true = don't list this store in the buyer home page Store filter (its
    // products still show everywhere else).
    // No longer used (store names are never shown to buyers); kept so old rows stay valid.
    hideFromFilter: v.optional(v.boolean()),
    // Store-wide percentage discount, active between the two dates (YYYY-MM-DD,
    // inclusive, Iraq time).
    discountPercent: v.optional(v.number()),
    discountStart: v.optional(v.string()),
    discountEnd: v.optional(v.string()),
    feeMode: v.optional(feeModeValidator),
    feeValue: v.optional(v.number()),
    createdAt: v.string(),
  })
    .index("by_seller", ["sellerId"])
    .index("by_linked_user", ["linkedUserId"]),

  sales: defineTable({
    productId: v.string(),
    sellerName: v.string(),
    category: v.string(),
    condition: v.string(),
    salePrice: v.number(),
    profit: v.number(),
    dateAdded: v.string(),
    datePaid: v.string(),
  }),

  offers: defineTable({
    title:         v.string(),
    description:   v.string(),
    type:          offerTypeValidator,
    flatFeeAmount: v.optional(v.number()),
    // The offer only covers products priced below this (IQD). Missing = any price.
    maxPrice:      v.optional(v.number()),
    startDate:     v.string(),
    endDate:       v.string(),
    isActive:      v.boolean(),
    createdAt:     v.string(),
  })
    .index("by_isActive", ["isActive"]),

  adminLogs: defineTable({
    // Only on what an admin did. Without it, the seller in sellerName did it.
    adminName:    v.optional(v.string()),
    action:       v.string(),
    productId:    v.optional(v.string()),
    productTitle: v.optional(v.string()),
    productCode:  v.optional(v.string()),
    sellerName:   v.optional(v.string()),
    price:        v.optional(v.number()),
    notes:        v.optional(v.string()),
    createdAt:    v.string(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_productId_and_createdAt", ["productId", "createdAt"]),

  messageTemplates: defineTable({
    key:       v.string(),
    locale:    v.union(v.literal("ckb"), v.literal("ar")),
    body:      v.string(),
    updatedAt: v.string(),
  })
    .index("by_key_and_locale", ["key", "locale"]),

  // "For Moms" info stories the admin has made (Admin → Stories → For Moms).
  // Kept so a story can be made again, and so new topic suggestions skip
  // what has already been posted.
  momStories: defineTable({
    topic:    v.string(),
    title:    v.string(),
    intro:    v.string(),
    points:   v.array(v.string()),
    question: v.string(),
    colour:   v.number(),
    madeBy:   v.string(),
    // which last slide was used, and its text (older rows had only `question`, a poll)
    lastSlide: v.optional(v.union(v.literal("end"), v.literal("quiz"), v.literal("poll"), v.literal("ask"), v.literal("save"), v.literal("none"))),
    quiz:      v.optional(v.object({ statement: v.string(), isTrue: v.boolean() })),
    ask:       v.optional(v.string()),
    recap:     v.optional(v.array(v.string())),
    endLine:   v.optional(v.string()),
  }),

  // Which products were already in an Instagram story or reel, for the admin only
  // (convex/instagramPosts.ts). One row per reel, or per batch of stories.
  instagramPosts: defineTable({
    kind: postKindValidator,
    day: v.string(), // "YYYY-MM-DD" in Iraq
    productIds: v.array(v.id("products")),
    // Missing on the reels from before the app kept track (firstReels.ts).
    madeBy: v.optional(v.string()),
  }).index("by_kind_and_day", ["kind", "day"]),

  notifications: defineTable({
    sellerId: v.string(),
    productId: v.string(),
    message: v.string(),
    read: v.boolean(),
    createdAt: v.string(),
    url: v.optional(v.string()),
  })
    .index("by_sellerId", ["sellerId"])
    .index("by_sellerId_and_read", ["sellerId", "read"])
    .index("by_productId", ["productId"]),

  // Logins that were signed out: the `session` id inside their token (sessions.ts).
  endedSessions: defineTable({
    session: v.string(),
  }).index("by_session", ["session"]),

  // One row per login code sent, for the per-number limit (otpLimits.ts).
  // Rows older than the limit's window are removed as new ones come in.
  otpSends: defineTable({
    phone: v.string(),
    // Network address of whoever asked, to limit codes per visitor. Rows are
    // deleted soon after they are an hour old.
    visitor: v.optional(v.string()),
  }).index("by_phone", ["phone"]),

  // Maps a login code's requestId to the phone it was sent to, since Psoola's
  // verify endpoint doesn't return the phone (convex/pixelenceOtp.ts). Named
  // after Pixelence, the supplier before Psoola.
  pixelenceOtp: defineTable({
    requestId: v.string(),
    phone: v.string(),
    expiresAt: v.number(),
    // Codes tried so far, right or wrong.
    tries: v.optional(v.number()),
    // Sent by the backup, VerifySpeed, because Psoola couldn't.
    verifySpeed: v.optional(v.boolean()),
  }).index("by_request", ["requestId"]),
}, {
  // Remove this after migrateToVerifySpeed has run on all deployments.
  schemaValidation: false,
});
