import { v } from "convex/values";

export const categoryValidator = v.union(
  v.literal("Stroller"),
  v.literal("Car Seat"),
  v.literal("Carry Cot"),
  v.literal("Crib"),
  v.literal("Cradle"),
  v.literal("Bassinet"),
  v.literal("Breast Pump"),
  v.literal("Bouncer"),
  v.literal("High Chair"),
  v.literal("Baby Walker"),
  v.literal("Toy"),
  v.literal("Electronic"),
  v.literal("Other"),
);
export type Category = typeof categoryValidator.type;

export const productStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
  v.literal("sold"),
  v.literal("paid"),
  // A seller asked to delete a live product; hidden from buyers until an admin decides.
  v.literal("deletion_requested"),
  // The seller sold it outside Mndallan: hidden from buyers, no fee charged,
  // kept for the record.
  v.literal("sold_elsewhere"),
);
export type ProductStatus = typeof productStatusValidator.type;

export const conditionValidator = v.union(
  v.literal("new"),
  v.literal("likenew"),
  v.literal("used"),
);
export type Condition = typeof conditionValidator.type;

export const offerTypeValidator = v.union(
  v.literal("free"),
  v.literal("flat_fee"),
);
export type OfferType = typeof offerTypeValidator.type;

export const userRoleValidator = v.union(
  v.literal("seller"),
  v.literal("admin"),
  v.literal("super_admin"),
);
export type UserRole = typeof userRoleValidator.type;

export const feeModeValidator = v.union(
  v.literal("default"),
  v.literal("flat"),
  v.literal("percentage"),
  v.literal("none"),
  // Our own stock: no service fee; the admin enters our profit at each sale.
  v.literal("own"),
);

// What a product was posted as on Instagram. A spotlight is a story without a price.
export const postKindValidator = v.union(v.literal("story"), v.literal("spotlight"), v.literal("reel"));
export type PostKind = typeof postKindValidator.type;

// One of a seller's earlier numbers: when it stopped being used, and who
// changed it.
export const previousPhoneValidator = v.object({
  phone: v.string(),
  until: v.string(),
  by: v.union(v.literal("seller"), v.literal("admin")),
});
