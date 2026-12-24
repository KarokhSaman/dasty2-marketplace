"use node";

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { SignJWT, importPKCS8 } from "jose";
import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { vsCreate, vsValidateOtp, type VsMethod, type VsLanguage } from "./verifyspeed";
import { pxlSendOtp, pxlVerifyOtp } from "./pixelence";
import { isValidPhone } from "./otpLimits";

// Pixelence verify returns a status string; map it to the error codes OtpLogin
// already understands (errorFor in OtpLogin.jsx).
function pxlErrorCode(status: string): string {
  switch (status) {
    case "expired":
    case "canceled":
    case "too_many_attempts": // this code is used up: ask for a new one
      return "OTP_EXPIRED";
    case "already_used":
      return "OTP_ALREADY_VERIFIED";
    default: // invalid | not_found
      return "OTP_INVALID";
  }
}

const methodValidator = v.union(
  v.literal("whatsapp-otp"),
  v.literal("telegram-otp"),
  v.literal("sms-otp"),
);
const languageValidator = v.union(v.literal("en"), v.literal("ar"), v.literal("ckb"));
const mockRoleValidator = v.union(v.literal("seller"), v.literal("admin"));

// Mint an RS256 session JWT that Convex will accept (auth.config.ts custom
// provider + convex/http.ts JWKS). `sub` = users._id so getCurrentUser resolves
// via ctx.db.get(subject). JWT_PRIVATE_KEY is stored base64-encoded (PKCS8 PEM).
async function mintSessionJwt(claims: {
  userId: string;
  phone: string;
  role: string;
  sessionVersion: number; // users.sessionVersion, see isEndedSession in auth.ts
  session?: string; // id of the login being renewed; a new login gets a new one
  mock?: boolean; // test account session, see isRefusedMockSession in auth.ts
}): Promise<string> {
  const b64 = process.env.JWT_PRIVATE_KEY;
  if (!b64) throw new Error("JWT_PRIVATE_KEY is not set");
  const issuer = process.env.CONVEX_SITE_URL;
  if (!issuer) throw new Error("CONVEX_SITE_URL is not set");
  const jwks = process.env.JWKS;
  if (!jwks) throw new Error("JWKS is not set");

  const pem = Buffer.from(b64, "base64").toString("utf8");
  const key = await importPKCS8(pem, "RS256");
  const kid = (JSON.parse(jwks).keys?.[0]?.kid ?? undefined) as string | undefined;

  return await new SignJWT({
    phone: claims.phone,
    role: claims.role,
    session: claims.session ?? randomUUID(),
    sessionVersion: claims.sessionVersion,
    ...(claims.mock ? { mock: true } : {}),
  })
    .setProtectedHeader({ alg: "RS256", kid })
    .setIssuer(issuer)
    .setAudience("convex")
    .setSubject(claims.userId)
    .setIssuedAt()
    // Matches the cookie lifetime (browsers cap cookies at 400 days). The token
    // is re-minted on use by refreshSession, so active users never reach it.
    .setExpirationTime("400d")
    .sign(key);
}

// Step 1 — send an OTP. VerifySpeed delivers the code over the chosen channel.
// Only our website may ask (src/routes/api/auth.send-otp.ts): it knows the
// visitor's real address, which the limits need, and proves itself with
// OTP_GATE_SECRET. While that isn't set on this deployment, direct calls still
// work but the address is ignored.
// Each number gets a limited number of codes per hour (otpLimits.ts); past it
// this throws ConvexError { code: "OTP_LIMIT", retryAfterMs } without sending.
export const sendOtp = action({
  args: {
    methodName: methodValidator,
    phoneNumber: v.string(),
    language: v.optional(languageValidator),
    clientIpv4: v.string(),
    gateSecret: v.optional(v.string()),
  },
  returns: v.object({ verificationKey: v.string(), methodName: v.string() }),
  handler: async (
    ctx,
    args,
  ): Promise<{ verificationKey: string; methodName: string }> => {
    const gated = !!process.env.OTP_GATE_SECRET;
    if (gated && !secretMatches(args.gateSecret ?? "", process.env.OTP_GATE_SECRET)) {
      throw new ConvexError({ code: "NOT_ALLOWED" });
    }
    if (!isValidPhone(args.phoneNumber)) throw new ConvexError({ code: "BAD_PHONE" });
    const slot = await ctx.runMutation(internal.otpLimits.takeSendSlot, {
      phone: args.phoneNumber,
      visitor: gated ? args.clientIpv4 : undefined,
    });
    if (!slot.ok) {
      throw new ConvexError({ code: "OTP_LIMIT", retryAfterMs: slot.retryAfterMs });
    }

    // Codes go out on WhatsApp only, so every seller can be reached there by
    // the admin. SMS/Telegram stay in the validator only so an old open page
    // gets a clear NEEDS_WHATSAPP answer instead of a bad-request error.
    if (args.methodName !== "whatsapp-otp") {
      await ctx.runMutation(internal.otpLimits.releaseSendSlot, { slotId: slot.slotId });
      throw new ConvexError({ code: "NEEDS_WHATSAPP" });
    }

    // WhatsApp codes go through Pixelence; Telegram/SMS stay on VerifySpeed.
    // The returned verificationKey is Pixelence's requestId; verifyOtp knows a
    // key is Pixelence's when pixelenceOtp has a row for it.
    if (args.methodName === "whatsapp-otp") {
      let sent;
      try {
        sent = await pxlSendOtp({ phone: args.phoneNumber, channel: "whatsapp" });
      } catch (err) {
        await ctx.runMutation(internal.otpLimits.releaseSendSlot, { slotId: slot.slotId });
        throw err;
      }
      await ctx.runMutation(internal.pixelenceOtp.recordRequest, {
        requestId: sent.requestId,
        phone: args.phoneNumber,
        expiresAt: sent.expiresAt,
      });
      return { verificationKey: sent.requestId, methodName: args.methodName };
    }

    let created;
    try {
      created = await vsCreate(
        {
          methodName: args.methodName as VsMethod,
          language: (args.language ?? "en") as VsLanguage,
          phoneNumber: args.phoneNumber,
        },
        args.clientIpv4,
      );
    } catch (err) {
      // Nothing was sent, so it doesn't count against the seller.
      await ctx.runMutation(internal.otpLimits.releaseSendSlot, { slotId: slot.slotId });
      throw err;
    }
    return { verificationKey: created.verificationKey, methodName: created.methodName };
  },
});

// Step 2 — validate the OTP. On success VerifySpeed returns the verified phone;
// we upsert the user and mint a session JWT. Validating inside Convex means a
// direct call still needs a live code — the mint path is never a bare
// "session for phone X" endpoint.
export const verifyOtp = action({
  args: { code: v.string(), verificationKey: v.string() },
  returns: v.object({
    ok: v.boolean(),
    userId: v.optional(v.string()),
    role: v.optional(v.string()),
    jwt: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  }),
  handler: async (
    ctx,
    { code, verificationKey },
  ): Promise<{
    ok: boolean;
    userId?: string;
    role?: string;
    jwt?: string;
    errorCode?: string;
    errorMessage?: string;
  }> => {
    // A Pixelence (WhatsApp) code is recognised by its stored requestId → phone
    // mapping. The phone comes from that row, never from the client.
    const pxl = await ctx.runMutation(internal.pixelenceOtp.takeTry, {
      requestId: verificationKey,
    });
    if (pxl) {
      if (!pxl.allowed) return { ok: false, errorCode: "OTP_EXPIRED" };
      const pxlResult = await pxlVerifyOtp({ requestId: verificationKey, code });
      if (!pxlResult.verified) {
        return { ok: false, errorCode: pxlErrorCode(pxlResult.status) };
      }
      await ctx.runMutation(internal.pixelenceOtp.clearRequest, { requestId: verificationKey });
      const upserted = await ctx.runMutation(internal.users.upsertUserByPhone, {
        phone: pxl.phone,
        onWhatsapp: true,
      });
      const pxlJwt = await mintSessionJwt({
        userId: upserted.userId,
        phone: pxl.phone,
        role: upserted.role,
        sessionVersion: upserted.sessionVersion,
      });
      return { ok: true, userId: upserted.userId, role: upserted.role, jwt: pxlJwt };
    }

    const result = await vsValidateOtp({ code, verificationKey });

    if (!result.succeed) {
      return {
        ok: false,
        errorCode: result.errorCode ?? "OTP_INVALID",
        errorMessage: result.errorMessage ?? undefined,
      };
    }

    const phone = result.phoneNumber;
    if (!phone) return { ok: false, errorCode: "NO_PHONE" };

    const { userId, role, sessionVersion } = await ctx.runMutation(internal.users.upsertUserByPhone, {
      phone,
      onWhatsapp: false,
    });
    const jwt = await mintSessionJwt({ userId, phone, role, sessionVersion });
    return { ok: true, userId, role, jwt };
  },
});

// Sliding session: the Worker calls this with the current session JWT (as the
// auth token) and gets back a freshly minted one, so a seller who keeps using
// the app is never logged out. Convex has already verified the token's
// signature and expiry; we only re-check the user still exists and is active.
export const refreshSession = action({
  args: {},
  returns: v.union(v.object({ jwt: v.string() }), v.null()),
  handler: async (ctx): Promise<{ jwt: string } | null> => {
    const user = await ctx.runQuery(api.users.getCurrent, {});
    if (!user || !user.isActive) return null;
    const identity = await ctx.auth.getUserIdentity();
    const jwt = await mintSessionJwt({
      userId: user._id,
      phone: user.phone,
      role: user.role,
      sessionVersion: user.sessionVersion ?? 0,
      session: typeof identity?.session === "string" ? identity.session : undefined,
      mock: !!identity?.mock,
    });
    return { jwt };
  },
});

// Verify OTP for phone number change (does NOT create/update user, just validates phone)
export const verifyOtpForPhoneChange = action({
  args: { code: v.string(), verificationKey: v.string() },
  returns: v.object({
    ok: v.boolean(),
    verifiedPhone: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  }),
  handler: async (
    ctx,
    { code, verificationKey },
  ): Promise<{
    ok: boolean;
    verifiedPhone?: string;
    errorCode?: string;
    errorMessage?: string;
  }> => {
    // Only a logged-in seller can move their own account to a new number.
    const me = await ctx.runQuery(api.users.getCurrent, {});
    if (!me || me.role !== "seller" || !me.isActive) return { ok: false, errorCode: "NOT_SIGNED_IN" };

    const identity = await ctx.auth.getUserIdentity();
    const session = typeof identity?.session === "string" ? identity.session : undefined;

    // The number is saved here, on the server, from the verified code: the
    // browser never sends the number to save.
    const save = async (verifiedPhone: string, onWhatsapp: boolean) => {
      const res = await ctx.runMutation(internal.users.setVerifiedPhone, {
        userId: me._id,
        newPhone: verifiedPhone,
        onWhatsapp,
        session,
      });
      return res === "taken"
        ? { ok: false, errorCode: "PHONE_TAKEN" }
        : { ok: true, verifiedPhone };
    };

    // Pixelence (WhatsApp) path: the verified phone is the one we stored at send.
    const pxl = await ctx.runMutation(internal.pixelenceOtp.takeTry, {
      requestId: verificationKey,
    });
    if (pxl) {
      if (!pxl.allowed) return { ok: false, errorCode: "OTP_EXPIRED" };
      const pxlResult = await pxlVerifyOtp({ requestId: verificationKey, code });
      if (!pxlResult.verified) {
        return { ok: false, errorCode: pxlErrorCode(pxlResult.status) };
      }
      await ctx.runMutation(internal.pixelenceOtp.clearRequest, { requestId: verificationKey });
      return await save(pxl.phone, true);
    }

    const result = await vsValidateOtp({ code, verificationKey });

    if (!result.succeed) {
      return {
        ok: false,
        errorCode: result.errorCode ?? "OTP_INVALID",
        errorMessage: result.errorMessage ?? undefined,
      };
    }

    const phone = result.phoneNumber;
    if (!phone) return { ok: false, errorCode: "NO_PHONE" };

    return await save(phone, false);
  },
});

// Compares digests, so the check takes the same time for any input. With no
// secret set, everyone is refused.
function secretMatches(secret: string, expected: string | undefined): boolean {
  if (!expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(secret), digest(expected));
}

// Development-only shortcut used by the local browser QA flow. Both this action
// and the internal mutation it calls require an explicit Convex environment flag.
// Anyone who knows the backend's address can call this action, so the caller
// must also know MOCK_AUTH_SECRET.
export const mockLogin = action({
  args: { role: mockRoleValidator, secret: v.string() },
  returns: v.object({
    jwt: v.string(),
    role: mockRoleValidator,
  }),
  handler: async (ctx, { role, secret }): Promise<{ jwt: string; role: "seller" | "admin" }> => {
    if (process.env.ALLOW_MOCK_AUTH !== "true") {
      throw new Error("Mock authentication is disabled");
    }
    if (!secretMatches(secret, process.env.MOCK_AUTH_SECRET)) {
      throw new Error("MOCK_AUTH_SECRET is missing or does not match");
    }

    const mockUser = await ctx.runMutation(internal.users.upsertMockUser, { role });
    const jwt = await mintSessionJwt({ ...mockUser, sessionVersion: 0, mock: true });
    return { jwt, role };
  },
});
