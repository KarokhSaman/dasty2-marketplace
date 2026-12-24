import type { UserIdentity } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type Ctx = QueryCtx | MutationCtx;

export async function requireIdentity(ctx: Ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return identity;
}

export function identityEmail(identity: Awaited<ReturnType<typeof requireIdentity>>) {
  // VerifySpeed session JWTs carry phone/role, not email — this is usually
  // empty now. Kept so admin-log helpers can still prefer an identity email
  // when one is present, falling back to the user doc's email.
  return identity.email?.toLowerCase() ?? "";
}

// Phone numbers of the two test accounts (users.upsertMockUser).
export const MOCK_PHONES = {
  seller: "+9647000000001",
  admin: "+9647000000002",
} as const;

// A test account's session counts only while mock login is on, and only if its
// JWT has the `mock` claim, which authActions.mockLogin adds after checking
// MOCK_AUTH_SECRET. JWTs from before that check have no such claim, so they are
// refused and can't be renewed. The phone inside the JWT is checked too, in case
// the test account was moved to another number since.
function isRefusedMockSession(identity: UserIdentity, user: Doc<"users"> | null) {
  const mockPhones: unknown[] = Object.values(MOCK_PHONES);
  const isMock = !!identity.mock || mockPhones.includes(identity.phone) || mockPhones.includes(user?.phone);
  return isMock && !(process.env.ALLOW_MOCK_AUTH === "true" && identity.mock);
}

// Session JWTs (minted in convex/authActions.ts) set `sub` = the Convex
// `users._id`, so the current user is a direct document lookup by subject.
export async function getCurrentUser(ctx: Ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return { identity: null, user: null };
  const user = await ctx.db.get(identity.subject as Id<"users">);
  if (isRefusedMockSession(identity, user)) return { identity, user: null };
  return { identity, user };
}

export async function requireCurrentUser(ctx: Ctx): Promise<Doc<"users">> {
  const { user } = await getCurrentUser(ctx);
  if (!user || !user.isActive) throw new Error("Unauthorized");
  return user;
}

export function isAdminUser(user: Doc<"users"> | null) {
  return !!user && (user.role === "admin" || user.role === "super_admin") && user.isActive;
}

export function isSuperAdminUser(user: Doc<"users"> | null) {
  return !!user && user.role === "super_admin" && user.isActive;
}

export async function requireAdmin(ctx: Ctx) {
  const { identity, user } = await getCurrentUser(ctx);
  if (!identity) throw new Error("Not authenticated");
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return { identity, user, email: identityEmail(identity) || user!.email?.toLowerCase() || "" };
}

export async function requireSuperAdmin(ctx: Ctx) {
  const { identity, user } = await getCurrentUser(ctx);
  if (!identity) throw new Error("Not authenticated");
  if (!isSuperAdminUser(user)) throw new Error("Unauthorized");
  return { identity, user, email: identityEmail(identity) || user!.email?.toLowerCase() || "" };
}

export async function getCurrentSeller(ctx: Ctx) {
  const { identity, user } = await getCurrentUser(ctx);
  const seller = user?.role === "seller" && user.isActive ? user : null;
  return { identity, seller };
}

// Photo uploads: sellers adding products, and admins editing photos (e.g. a
// rotated copy). Anyone else is refused.
export async function requireUploader(ctx: Ctx): Promise<Doc<"users">> {
  const { user } = await getCurrentUser(ctx);
  const allowed = !!user && user.isActive && (user.role === "seller" || isAdminUser(user));
  if (!allowed) throw new Error("Unauthorized");
  return user!;
}

export async function requireCurrentSeller(ctx: Ctx): Promise<Doc<"users">> {
  const { seller } = await getCurrentSeller(ctx);
  if (!seller || !seller.isActive) throw new Error("Unauthorized");
  return seller;
}
