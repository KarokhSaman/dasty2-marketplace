// Pixelence OTP REST client (server-side only — the API key must never reach a
// client). Docs: https://pixelence-group.com/docs/otp.md. Used by
// convex/authActions.ts for the WhatsApp login code, with VerifySpeed
// (convex/verifyspeed.ts) as the backup.
//
// Flow: /v1/otp/send (Pixelence delivers the code over WhatsApp, returns a
// requestId) → /v1/otp/verify (checks the code against that requestId). Verify
// does NOT echo the phone back, so we remember requestId → phone ourselves
// (convex/pixelenceOtp.ts) and trust the stored value, never a client-supplied
// one.

const BASE = "https://api.pixelence-group.com";

// App-scoped OTP key. One value per Convex deployment: dev holds the dev app's
// key, prod the prod app's key (set with `npx convex env set PIXELENCE_API_KEY`).
function apiKey(): string {
  const key = process.env.PIXELENCE_API_KEY;
  if (!key) throw new Error("PIXELENCE_API_KEY is not set");
  return key;
}

// Long enough for a slow answer, short enough to still use the backup.
const TIMEOUT_MS = 15_000;

// Reasons that are about the number asked for. Any other failure means Pixelence
// itself is in trouble, as in December 2026, when its address was down.
const ABOUT_THE_NUMBER = new Set(["invalid_phone", "delivery_failed", "rate_limited"]);

export class PxlError extends Error {
  constructor(message: string, readonly aboutNumber: boolean) {
    super(message);
  }
}

// Errors use a simple { error, message? } envelope; message is optional.
async function failure(what: string, res: Response): Promise<PxlError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return new PxlError(
    `Pixelence OTP ${what} failed: ${body.message ?? body.error ?? `HTTP ${res.status}`}`,
    ABOUT_THE_NUMBER.has(body.error ?? ""),
  );
}

export type PxlChannel = "auto" | "whatsapp" | "telegram";

export interface PxlSendResult {
  requestId: string;
  status: string; // "pending"
  channel: string; // the channel that actually sent
  expiresAt: number; // Unix ms
  expiresInSeconds: number;
  replayed: boolean;
}

export interface PxlVerifyResult {
  verified: boolean;
  // verified | invalid | expired | too_many_attempts | not_found |
  // already_used | canceled
  status: string;
}

/** Send a code. For WhatsApp we pin channel=whatsapp (no Telegram fallback). */
export async function pxlSendOtp(args: {
  phone: string;
  channel: PxlChannel;
}): Promise<PxlSendResult> {
  const res = await fetch(`${BASE}/v1/otp/send`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey()}`,
      "content-type": "application/json",
      // One logical send per call; a UUID satisfies the 16–128 char contract.
      "idempotency-key": crypto.randomUUID(),
    },
    body: JSON.stringify({ phone: args.phone, channel: args.channel }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw await failure("send", res);
  return (await res.json()) as PxlSendResult;
}

/** Verify a code. A wrong/expired/unknown code comes back 200/404 with
 *  verified:false + status; only hard auth/transport failures throw. */
export async function pxlVerifyOtp(args: {
  requestId: string;
  code: string;
}): Promise<PxlVerifyResult> {
  const res = await fetch(`${BASE}/v1/otp/verify`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ requestId: args.requestId, code: args.code }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // 404 => status:"not_found" with a normal body; treat as a failed attempt.
  if (!res.ok && res.status !== 404) throw await failure("verify", res);
  return (await res.json()) as PxlVerifyResult;
}
