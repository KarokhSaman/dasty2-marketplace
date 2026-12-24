import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  getCurrentSeller as getCurrentSellerFromAuth,
  getCurrentUser,
  MOCK_PHONES,
  requireAdmin,
  requireCurrentSeller,
  requireCurrentUser,
  requireSuperAdmin,
} from "./auth";
import { logAccountAction } from "./adminLogs";
import { checkTextLengths, oneLine } from "./limits";
import { phoneChange } from "./phoneHistory";
import { feeModeValidator, userRoleValidator } from "./types";

const mockRoleValidator = v.union(v.literal("seller"), v.literal("admin"));

const MOCK_USERS = {
  seller: {
    phone: MOCK_PHONES.seller,
  },
  admin: {
    phone: MOCK_PHONES.admin,
    email: "admin.mock@dasty2.local",
    name: "Codex QA Admin",
    city: "Erbil",
    address: "Development test account",
  },
} as const;

// Phone-OTP login upsert (called by authActions.verifyOtp after VerifySpeed
// confirms the phone). Matches an existing user by phone — reusing admins and
// returning sellers without changing their role — else creates a new seller
// with an empty profile (filled later via complete-profile).
// `onWhatsapp`: the code went out on WhatsApp, so this number has it.
export const upsertUserByPhone = internalMutation({
  args: { phone: v.string(), onWhatsapp: v.boolean() },
  returns: v.object({ userId: v.string(), role: userRoleValidator, sessionVersion: v.number() }),
  handler: async (
    ctx,
    { phone, onWhatsapp },
  ): Promise<{ userId: string; role: Doc<"users">["role"]; sessionVersion: number }> => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .first();
    if (existing) {
      if (onWhatsapp && (existing.noWhatsapp || !existing.whatsappOkAt)) {
        await ctx.db.patch(existing._id, { noWhatsapp: undefined, whatsappOkAt: new Date().toISOString() });
      }
      return { userId: existing._id as string, role: existing.role, sessionVersion: existing.sessionVersion ?? 0 };
    }
    const id = await ctx.db.insert("users", {
      role: "seller",
      phone,
      whatsappOkAt: onWhatsapp ? new Date().toISOString() : undefined,
      name: "",
      registeredAt: new Date().toISOString(),
      isActive: true,
    });
    return { userId: id as string, role: "seller", sessionVersion: 0 };
  },
});

// Deterministic accounts for local/dev browser testing. This is deliberately an
// internal mutation and independently gated, so it cannot be called by a client
// or enabled accidentally by adding only the mock-login UI.
export const upsertMockUser = internalMutation({
  args: { role: mockRoleValidator },
  returns: v.object({
    userId: v.string(),
    phone: v.string(),
    role: mockRoleValidator,
  }),
  handler: async (
    ctx,
    { role },
  ): Promise<{ userId: string; phone: string; role: "seller" | "admin" }> => {
    if (process.env.ALLOW_MOCK_AUTH !== "true") {
      throw new Error("Mock authentication is disabled");
    }

    const phone = MOCK_USERS[role].phone;
    const existing = await ctx.db
      .query("users")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .unique();
    const registeredAt = existing?.registeredAt ?? new Date().toISOString();
    const user: Omit<Doc<"users">, "_id" | "_creationTime"> =
      role === "seller"
        ? {
            role: "seller",
            phone,
            name: "",
            registeredAt,
            isActive: true,
          }
        : {
            role: "admin",
            phone,
            email: MOCK_USERS.admin.email,
            name: MOCK_USERS.admin.name,
            city: MOCK_USERS.admin.city,
            address: MOCK_USERS.admin.address,
            registeredAt,
            isActive: true,
          };

    if (existing) {
      // Reusing the deterministic seller must still exercise first-time
      // onboarding, so replace the row to remove any previously completed
      // optional profile fields while preserving its stable document ID.
      await ctx.db.replace(existing._id, user);
      return { userId: existing._id as string, phone, role };
    }

    const userId = await ctx.db.insert("users", user);
    return { userId: userId as string, phone, role };
  },
});

export const getCurrent = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await getCurrentUser(ctx);
    return user;
  },
});

export const getCurrentSeller = query({
  args: {},
  handler: async (ctx) => {
    const { seller } = await getCurrentSellerFromAuth(ctx);
    return seller;
  },
});

// Fill in a new seller's profile after phone-OTP login. The user row already
// exists (created by upsertUserByPhone) with the verified phone and an empty
// name; the client only supplies the human-entered fields.
export const completeSellerProfile = mutation({
  args: {
    name: v.string(),
    city: v.string(),
    address: v.optional(v.string()),
    email: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Doc<"users">["_id"]> => {
    const user = await requireCurrentUser(ctx);
    if (user.role !== "seller") throw new Error("Unauthorized");
    checkTextLengths(args);
    await ctx.db.patch(user._id, {
      name: oneLine(args.name),
      city: args.city,
      address: args.address,
      email: args.email ?? user.email,
      isActive: true,
    });
    return user._id;
  },
});

export const setActive = mutation({
  args: { id: v.id("users"), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const { user: admin } = await requireAdmin(ctx);
    const user = await ctx.db.get(id);
    if (!user || user.role !== "seller") throw new Error("User not found");
    await ctx.db.patch(id, { isActive });
    await logAccountAction(ctx, admin!, isActive ? "seller_activated" : "seller_deactivated", user);
  },
});

export const setFeeArrangement = mutation({
  args: {
    id: v.id("users"),
    feeMode: feeModeValidator,
    feeValue: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { id, feeMode, feeValue }) => {
    const { user: admin } = await requireAdmin(ctx);
    const user = await ctx.db.get(id);
    if (!user || user.role !== "seller") throw new Error("User not found");

    if (feeMode === "flat") {
      if (feeValue === undefined || !Number.isInteger(feeValue) || feeValue <= 0) {
        throw new ConvexError("Flat fee must be a whole number of IQD greater than 0");
      }
    } else if (feeMode === "percentage") {
      if (feeValue === undefined || !(feeValue > 0 && feeValue <= 100)) {
        throw new ConvexError("Percentage must be between 0 and 100");
      }
    }

    const hasValue = feeMode === "flat" || feeMode === "percentage";
    await ctx.db.patch(id, {
      feeMode: feeMode === "default" ? undefined : feeMode,
      feeValue: hasValue ? feeValue : undefined,
    });
    // The same words as the seller's panel (feeDeal in SellerPanel.jsx).
    const deal =
      feeMode === "flat" ? `Flat ${feeValue!.toLocaleString("en-US")} IQD`
      : feeMode === "percentage" ? `${feeValue}% of price`
      : feeMode === "none" ? "No service fee"
      : feeMode === "own" ? "Our own stock"
      : "Normal price table";
    await logAccountAction(ctx, admin!, "seller_fee_changed", user, deal);
    return null;
  },
});

export const setRole = mutation({
  args: { id: v.id("users"), role: userRoleValidator },
  handler: async (ctx, { id, role }) => {
    await requireAdmin(ctx);
    const { user: actingUser } = await getCurrentUser(ctx);
    const targetUser = await ctx.db.get(id);
    if (!actingUser || !targetUser) throw new Error("User not found");

    if (targetUser._id === actingUser._id && role === "seller") {
      throw new Error("You cannot remove your own admin access");
    }

    // A plain admin may only promote a seller to admin. Granting super_admin, or
    // changing anyone who already has admin access, takes a super admin.
    if (role === "super_admin" || targetUser.role !== "seller") {
      await requireSuperAdmin(ctx);
    }

    if ((targetUser.role === "admin" || targetUser.role === "super_admin") && role === "seller") {
      const admins = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "admin"))
        .take(2);
      const superAdmins = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "super_admin"))
        .take(2);
      if (admins.length + superAdmins.length <= 1) {
        throw new Error("At least one admin is required");
      }
    }

    await ctx.db.patch(id, { role });
    if (role === targetUser.role) return;
    const action =
      role === "seller" ? "admin_demoted_to_seller"
      : role === "super_admin" ? "admin_promoted_to_super_admin"
      : targetUser.role === "super_admin" ? "super_admin_demoted_to_admin"
      : "seller_promoted_to_admin";
    await logAccountAction(ctx, actingUser, action, targetUser);
  },
});

export const getAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "seller"))
      .collect();
  },
});

// The admin sent this seller the "how to post your first item" message from
// To do. Remembered so the seller leaves that list for good.
export const markFirstPostNudged = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get(id);
    if (!user || user.firstPostNudgedAt) return null;
    await ctx.db.patch(id, { firstPostNudgedAt: new Date().toISOString() });
    return null;
  },
});

export const getAdmins = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const admins = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .order("desc")
      .take(100);
    const superAdmins = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "super_admin"))
      .order("desc")
      .take(100);
    return [...superAdmins, ...admins];
  },
});

export const updateProfile = mutation({
  args: {
    name: v.string(),
    city: v.string(),
    address: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { name: typedName, city, address }) => {
    const seller = await requireCurrentSeller(ctx);
    const name = oneLine(typedName);
    checkTextLengths({ name, city, address });
    const changes = [];
    if (seller.name !== name) changes.push("name");
    if (seller.city !== city) changes.push("city/address");
    if (seller.address !== address) changes.push("address");
    await ctx.db.patch(seller._id, { name, city, address });
    if (changes.length > 0) {
      await ctx.db.insert("adminLogs", {
        action: "profile_updated",
        sellerName: seller.name,
        notes: `Updated: ${changes.join(", ")}`,
        createdAt: new Date().toISOString(),
      });
    }
    return null;
  },
});

// The admin moves a seller to a new number, e.g. one who signed up with a
// number that has no WhatsApp and can no longer get a login code. The account,
// products and sales stay; only the login number changes. The seller logs in
// with the new number by WhatsApp.
export const adminSetPhone = mutation({
  args: { id: v.id("users"), phone: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, phone }) => {
    const { user } = await requireAdmin(ctx);
    const next = phone.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(next)) throw new ConvexError("Enter the full number, e.g. +9647701234567");
    const seller = await ctx.db.get(id);
    if (!seller || seller.role !== "seller") throw new ConvexError("Seller not found");
    if (seller.phone === next) return null;
    const taken = await ctx.db
      .query("users")
      .withIndex("by_phone", (q) => q.eq("phone", next))
      .first();
    if (taken) throw new ConvexError(`That number already belongs to ${taken.name || "another account"}`);
    await ctx.db.patch(id, phoneChange(seller, next, "admin"));
    await ctx.db.insert("adminLogs", {
      adminName: user!.name,
      action: "seller_phone_changed",
      sellerName: seller.name,
      notes: `${seller.phone} → ${next}`,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

// What the admin found when checking a seller's number: true = no WhatsApp (a
// tag on the Sellers page, so the admin calls instead), false = has WhatsApp,
// null = back to not checked (undo).
export const adminSetNoWhatsapp = mutation({
  args: { id: v.id("users"), value: v.union(v.boolean(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { id, value }) => {
    const { user } = await requireAdmin(ctx);
    const seller = await ctx.db.get(id);
    if (!seller || seller.role !== "seller") throw new ConvexError("Seller not found");
    if (value === null) {
      await ctx.db.patch(id, { noWhatsapp: undefined, whatsappOkAt: undefined });
      return null;
    }
    if (value ? seller.noWhatsapp : seller.whatsappOkAt && !seller.noWhatsapp) return null;
    await ctx.db.patch(id, { noWhatsapp: value || undefined, whatsappOkAt: value ? undefined : new Date().toISOString() });
    await ctx.db.insert("adminLogs", {
      adminName: user!.name,
      action: value ? "seller_no_whatsapp" : "seller_has_whatsapp",
      sellerName: seller.name,
      notes: seller.phone,
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

// A seller's new number, saved only by authActions.verifyOtpForPhoneChange
// after the code sent to that number checks out. Internal so a browser can't
// put an unverified number (or someone else's) on its account.
export const setVerifiedPhone = internalMutation({
  args: {
    userId: v.id("users"),
    newPhone: v.string(),
    onWhatsapp: v.boolean(),
    // The login making the change: it stays, the account's other logins end.
    session: v.optional(v.string()),
  },
  returns: v.union(v.literal("ok"), v.literal("taken")),
  handler: async (ctx, { userId, newPhone, onWhatsapp, session }) => {
    const seller = await ctx.db.get(userId);
    if (!seller || seller.role !== "seller") throw new ConvexError("Seller not found");
    // A deactivated seller can't free their number for a new account.
    if (!seller.isActive) throw new ConvexError("This account is not active");
    if (seller.phone === newPhone) return "ok";
    const taken = await ctx.db
      .query("users")
      .withIndex("by_phone", (q) => q.eq("phone", newPhone))
      .first();
    if (taken) return "taken";
    await ctx.db.patch(userId, phoneChange(seller, newPhone, "seller", { onWhatsapp, keepSession: session }));
    await ctx.db.insert("adminLogs", {
      action: "phone_updated",
      sellerName: seller.name,
      notes: `${seller.phone} → ${newPhone}`,
      createdAt: new Date().toISOString(),
    });
    return "ok";
  },
});

export const deleteSeller = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, { id }) => {
    const { user: admin } = await requireAdmin(ctx);
    const user = await ctx.db.get(id);
    if (!user || user.role !== "seller") throw new Error("User not found");

    const sellerIdStr = id as string;
    const products = await ctx.db
      .query("products")
      .withIndex("by_seller", (q) => q.eq("sellerId", sellerIdStr))
      .collect();
    for (const product of products) {
      const productNotifs = await ctx.db
        .query("notifications")
        .withIndex("by_productId", (q) => q.eq("productId", product._id as string))
        .collect();
      for (const n of productNotifs) await ctx.db.delete(n._id);
      await ctx.db.delete(product._id);
    }
    const sellerNotifs = await ctx.db
      .query("notifications")
      .withIndex("by_sellerId", (q) => q.eq("sellerId", sellerIdStr))
      .collect();
    for (const n of sellerNotifs) await ctx.db.delete(n._id);
    const sellerStores = await ctx.db
      .query("stores")
      .withIndex("by_seller", (q) => q.eq("sellerId", sellerIdStr))
      .collect();
    for (const store of sellerStores) await ctx.db.delete(store._id);
    const linkedStores = await ctx.db
      .query("stores")
      .withIndex("by_linked_user", (q) => q.eq("linkedUserId", id))
      .collect();
    for (const store of linkedStores) await ctx.db.patch(store._id, { linkedUserId: undefined });
    await ctx.db.delete(id);
    await logAccountAction(ctx, admin!, "seller_deleted", user);
  },
});

export const deleteAdmin = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, { id }) => {
    await requireSuperAdmin(ctx);
    const { user: actingUser } = await getCurrentUser(ctx);
    const targetAdmin = await ctx.db.get(id);
    if (!targetAdmin || (targetAdmin.role !== "admin" && targetAdmin.role !== "super_admin")) {
      throw new Error("Admin not found");
    }
    if (targetAdmin._id === actingUser?._id) {
      throw new Error("You cannot delete your own admin account");
    }
    const admins = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .take(1);
    const superAdmins = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "super_admin"))
      .take(1);
    if (admins.length + superAdmins.length <= 1) {
      throw new Error("At least one admin is required");
    }

    // Clean up any data associated with this admin (if they were previously a seller)
    const adminIdStr = id as string;
    const products = await ctx.db
      .query("products")
      .withIndex("by_seller", (q) => q.eq("sellerId", adminIdStr))
      .collect();
    for (const product of products) {
      const productNotifs = await ctx.db
        .query("notifications")
        .withIndex("by_productId", (q) => q.eq("productId", product._id as string))
        .collect();
      for (const n of productNotifs) await ctx.db.delete(n._id);
      await ctx.db.delete(product._id);
    }
    const adminNotifs = await ctx.db
      .query("notifications")
      .withIndex("by_sellerId", (q) => q.eq("sellerId", adminIdStr))
      .collect();
    for (const n of adminNotifs) await ctx.db.delete(n._id);

    await ctx.db.delete(id);
    await logAccountAction(ctx, actingUser!, "admin_deleted", targetAdmin);
  },
});
