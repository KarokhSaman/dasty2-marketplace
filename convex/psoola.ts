// Psoola Messages OTP REST client (server-side only — the API key must never
// reach a client). Docs: https://messages.psoola.com/docs/otp.md. Used by
// convex/authActions.ts for the WhatsApp login code, with VerifySpeed
// (convex/verifyspeed.ts) as the backup.
//
// Flow: /v1/otp/send (Psoola delivers the code over WhatsApp, returns a
// requestId) → /v1/otp/verify (checks the code against that requestId). Verify
// does NOT echo the phone back, so we remember requestId → phone ourselves
// (convex/pixelenceOtp.ts) and trust the stored value, never a client-supplied
// one.
//
// The OTP app in Psoola's dashboard must have WhatsApp on and codes of 6 digits:
// the login page has exactly 6 boxes.

const BASE = "https://messages.psoola.com";

// The OTP app's key, on each Convex deployment (`npx convex env set PSOOLA_OTP_API_KEY`).
function apiKey(): string {
  const key = process.env.PSOOLA_OTP_API_KEY?.trim();
  if (!key) throw new PsoolaError("PSOOLA_OTP_API_KEY is not set", "key_not_set");
  return key;
}

// Long enough for a slow answer, short enough to still use the backup.
const TIMEOUT_MS = 15_000;

export class PsoolaError extends Error {
  constructor(message: string, readonly code = "") {
    super(message);
  }
}

// Errors use a simple { error, message? } envelope; message is optional.
async function failure(what: string, res: Response): Promise<PsoolaError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return new PsoolaError(
    `Psoola OTP ${what} failed: ${body.message ?? body.error ?? `HTTP ${res.status}`}`,
    body.error,
  );
}

// Reasons that are about the number asked for. Any other failure means Psoola
// itself can't send, to anyone.
const ABOUT_THE_NUMBER = new Set(["invalid_phone", "delivery_failed", "rate_limited"]);

// The ones the admin can fix, in words for the admin's bell.
const TO_FIX: Record<string, string> = {
  insufficient_credits: "Psoola has no credit left",
  key_not_set: "the Psoola key is missing",
  // Also its answer to a key that isn't an OTP app's key.
  missing_api_key: "Psoola refused the key",
  invalid_api_key: "Psoola refused the key",
  access_revoked: "Psoola refused the key",
  app_disabled: "the OTP app is turned off at Psoola",
  channel_disabled: "WhatsApp is turned off in the Psoola app",
};

/** What the admin should hear about a failed send; null when only this number failed. */
export function psoolaTrouble(err: unknown): string | null {
  const code = err instanceof PsoolaError ? err.code : "";
  return ABOUT_THE_NUMBER.has(code) ? null : (TO_FIX[code] ?? "Psoola is not working");
}

export type PsoolaChannel = "auto" | "whatsapp" | "telegram";

export interface PsoolaSendResult {
  requestId: string;
  status: string; // "pending"
  channel: string; // the channel that actually sent
  expiresAt: number; // Unix ms
  expiresInSeconds: number;
  replayed: boolean;
}

export interface PsoolaVerifyResult {
  verified: boolean;
  // verified | invalid | expired | too_many_attempts | not_found |
  // already_used | canceled
  status: string;
}

/** Send a code. For WhatsApp we pin channel=whatsapp (no Telegram fallback). */
export async function psoolaSendOtp(args: {
  phone: string;
  channel: PsoolaChannel;
}): Promise<PsoolaSendResult> {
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
  return (await res.json()) as PsoolaSendResult;
}

/** Verify a code. A wrong/expired/unknown code comes back 200/404 with
 *  verified:false + status; only hard auth/transport failures throw. */
export async function psoolaVerifyOtp(args: {
  requestId: string;
  code: string;
}): Promise<PsoolaVerifyResult> {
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
  return (await res.json()) as PsoolaVerifyResult;
}
