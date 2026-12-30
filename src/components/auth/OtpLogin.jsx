import { useEffect, useRef, useState } from "react";
import * as m from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";
import { DEFAULT_DIAL_CODE, DIAL_CODES, isPlausiblePhone, toAsciiDigits, toE164 } from "@/lib/phone";
import CustomSelect from "@/components/ui/CustomSelect";

const CODE_LENGTH = 6;
// Seconds before the same code can be sent again.
const RESEND_AFTER = 30;
const PHONE_MARK = "\u0000";

export function OtpPhoneMessage({ phone }) {
  // The phone sits wherever {phone} is in each language's sentence, isolated
  // as LTR so Kurdish/Arabic text keeps it reading +9647701234567.
  const [before, after = ""] = m.otpSent({ phone: PHONE_MARK }).split(PHONE_MARK);
  return (
    <p className="text-sm text-[var(--color-ink-soft)]">
      {before}
      <bdi dir="ltr" className="font-semibold inline-block">{phone}</bdi>
      {after}
    </p>
  );
}

// What to say about a number that can't be right.
export const badPhoneMessage = (dialCode) => (dialCode === DEFAULT_DIAL_CODE ? m.phoneCheckIraqi() : m.changePhoneError());

const WhatsAppIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.3 0 .5l-.4.5c-.1.2-.3.3-.1.6.2.3.7 1.2 1.6 1.9 1.1 1 2 1.3 2.3 1.4.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.8-.1 1.4Z" />
  </svg>
);
function errorFor(code) {
  switch (code) {
    case "OTP_EXPIRED":
      return m.otpErrExpired();
    case "OTP_INVALID":
      return m.errorInvalidCode();
    case "OTP_ALREADY_VERIFIED":
      return m.otpErrAlreadyVerified();
    default:
      return m.errorGeneral();
  }
}

function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
      <svg className="w-4 h-4 text-red-500 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      </svg>
      <p className="text-sm text-red-600">{message}</p>
    </div>
  );
}

// Two-step phone → OTP login shared by seller and admin. Codes go out on
// WhatsApp only: a seller must have WhatsApp so buyers can be put in touch.
// Calls the /api/auth routes, then hands the verified role back to the caller.
// `phoneHint` shows the "buyers contact you on WhatsApp" note (sellers only).
export default function OtpLogin({ onVerified, phoneHint = true }) {
  const [step, setStep] = useState("phone"); // phone | otp
  const [dialCode, setDialCode] = useState(DEFAULT_DIAL_CODE);
  const [local, setLocal] = useState("");
  const [verificationKey, setVerificationKey] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [codeFocused, setCodeFocused] = useState(false);
  const verifying = useRef(false);
  const phoneBox = useRef(null);

  const e164 = toE164(dialCode, local);
  function typePhone(text) {
    setLocal(toAsciiDigits(text).replace(/\D/g, ""));
    setError("");
  }

  // On slow internet the number can be typed before the page's scripts are ready:
  // it stays in the box, but nobody was listening yet.
  useEffect(() => {
    if (phoneBox.current?.value) typePhone(phoneBox.current.value);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendOtp() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          methodName: "whatsapp-otp",
          phoneNumber: e164,
          language: getLocale(),
        }),
      });
      const data = await res.json();
      if (data.errorCode === "OTP_LIMIT") {
        // Too many codes for this number this hour (checked on the server).
        setError(m.otpTooMany({ minutes: Math.max(1, Math.ceil((data.retryAfterMs ?? 0) / 60000)) }));
        setLoading(false);
        return;
      }
      if (data.errorCode === "NEEDS_WHATSAPP") {
        // SMS/Telegram are only for numbers that already have an account.
        setError(m.otpNeedWhatsapp());
        setLoading(false);
        return;
      }
      if (!res.ok || !data.verificationKey) {
        setError(m.errorGeneral());
        setLoading(false);
        return;
      }
      setVerificationKey(data.verificationKey);
      setCode("");
      setCooldown(RESEND_AFTER);
      setStep("otp");
    } catch {
      setError(m.errorGeneral());
    }
    setLoading(false);
  }

  async function handleSendSubmit(e) {
    e.preventDefault();
    if (!isPlausiblePhone(dialCode, local)) {
      setError(badPhoneMessage(dialCode));
      return;
    }
    await sendOtp();
  }

  function handleVerify(e) {
    e.preventDefault();
    if (code.length === CODE_LENGTH) verify(code);
  }

  // Typing (or pasting / autofilling) the last digit checks the code at once.
  function onCodeChange(value) {
    const next = toAsciiDigits(value).replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(next);
    if (error) setError("");
    if (next.length === CODE_LENGTH) verify(next);
  }

  async function verify(value) {
    if (verifying.current) return;
    verifying.current = true;
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: value, verificationKey }),
      });
      const data = await res.json();
      if (data.ok) {
        // Caller navigates on success. It may instead return { error } to reject
        // (e.g. admin login given a non-admin phone) — then we surface it here.
        const result = await onVerified?.(data.role);
        if (result && result.error) {
          setError(result.error);
          setLoading(false);
          verifying.current = false;
        }
        return;
      }
      setError(errorFor(data.errorCode));
    } catch {
      setError(m.errorGeneral());
    }
    setLoading(false);
    verifying.current = false;
  }

  const inputCls =
    "w-full rounded-xl border border-[var(--color-hairline)] bg-white px-4 py-2.5 text-[var(--color-ink)] placeholder:text-[var(--color-ink-fade)] focus:outline-none focus:border-[var(--color-ember-300)] focus:ring-4 focus:ring-[var(--color-ember-100)]/50 transition";

  if (step === "otp") {
    return (
      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <OtpPhoneMessage phone={e164} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {/* A typo in the number is one tap to fix. */}
            <button
              type="button"
              onClick={() => { setStep("phone"); setError(""); setCode(""); }}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--color-ember-50)] px-3 py-1 text-xs font-bold text-[var(--color-ember-600)] hover:bg-[var(--color-ember-100)] transition-colors"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M15.232 5.232l3.536 3.536M9 13l6.232-6.232a2.5 2.5 0 113.536 3.536L12.536 16.536 8 18l1-4.536z" />
              </svg>
              {m.changeNumber()}
            </button>
            {/* The code is a WhatsApp message: one tap to go and read it. */}
            <a
              href="whatsapp://"
              className="inline-flex items-center gap-1 rounded-full bg-[#EAF9F0] px-3 py-1 text-xs font-bold text-[#128C4A] hover:bg-[#d9f3e3] transition-colors"
            >
              <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" />
              {m.otpOpenWhatsapp()}
            </a>
          </div>
        </div>
        <div>
          <label htmlFor="otp-code" className="block text-sm font-medium text-[var(--color-ink)] mb-1.5">{m.otpLabel()}</label>
          {/* Six boxes, one digit each. A single real input sits on top (see-
              through) so typing, paste and the phone's SMS code suggestion all
              work as with one field. */}
          <div className="relative" dir="ltr">
            <input
              id="otp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              onFocus={() => setCodeFocused(true)}
              onBlur={() => setCodeFocused(false)}
              maxLength={CODE_LENGTH}
              className="absolute inset-0 z-10 w-full h-full opacity-0 text-[16px] caret-transparent cursor-text"
            />
            <div className="grid grid-cols-6 gap-2" aria-hidden>
              {Array.from({ length: CODE_LENGTH }, (_, i) => {
                const active = codeFocused && !loading && i === Math.min(code.length, CODE_LENGTH - 1);
                return (
                  <div
                    key={i}
                    className={`h-12 rounded-xl border bg-white grid place-items-center text-xl font-semibold tabular-nums text-[var(--color-ink)] transition ${
                      error
                        ? "border-red-300"
                        : active
                          ? "border-[var(--color-ember-300)] ring-4 ring-[var(--color-ember-100)]/50"
                          : "border-[var(--color-hairline)]"
                    }`}
                  >
                    {code[i] ?? (active ? <span className="w-[1.5px] h-5 bg-[var(--color-ember-500)] animate-pulse" /> : "")}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <ErrorBox message={error} />
        <button
          type="submit"
          disabled={loading || code.trim().length < CODE_LENGTH}
          className="w-full bg-rose-600 text-white font-semibold py-3 rounded-xl hover:bg-rose-700 transition-colors disabled:opacity-50"
        >
          {loading ? "..." : m.verifyBtn()}
        </button>

        {/* Resend unlocks after a short wait, so a few taps don't send several codes. */}
        <div className="flex items-center justify-between text-xs">
          <button
            type="button"
            disabled={loading || cooldown > 0}
            onClick={() => sendOtp()}
            className="text-[var(--color-ember-600)] hover:text-[var(--color-ember-700)] underline underline-offset-4 disabled:text-[var(--color-ink-fade)] disabled:no-underline"
          >
            {m.resendCode()}
          </button>
          {cooldown > 0 && (
            <span dir="ltr" className="tabular-nums font-semibold text-[var(--color-ink-fade)]">
              0:{String(cooldown).padStart(2, "0")}
            </span>
          )}
        </div>

        {cooldown === 0 && (
          <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-fade)]">{m.otpNotArrived()}</p>
        )}
      </form>
    );
  }

  const dialCodeOptions = DIAL_CODES.map(d => ({ value: d.code, label: d.label }));

  return (
    <form onSubmit={handleSendSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-[var(--color-ink)] mb-1.5">
          {m.loginPhoneLabel()} <span className="text-rose-500">*</span>
        </label>
        <div className="flex gap-2" dir="ltr">
          <div className="w-32 shrink-0">
            <CustomSelect
              value={dialCode}
              onChange={setDialCode}
              options={dialCodeOptions}
              placeholder="Code"
            />
          </div>
          <input
            ref={phoneBox}
            type="tel"
            inputMode="numeric"
            value={local}
            onChange={(e) => typePhone(e.target.value)}
            placeholder={m.loginPhonePlaceholder()}
            required
            className={`${inputCls} flex-1`}
          />
        </div>
        {/* The code only comes on WhatsApp, so say so before they type. */}
        <div className="mt-2.5 flex items-start gap-2.5 rounded-xl bg-[#EAF9F0] px-3 py-2.5">
          <WhatsAppIcon className="w-5 h-5 shrink-0 text-[#25D366] mt-px" />
          <div className="min-w-0">
            <p className="text-[12.5px] font-bold text-[#128C4A]">{m.loginWaTitle()}</p>
            {phoneHint && <p className="text-[11.5px] leading-relaxed text-[#2f5e45]/80 mt-0.5">{m.loginPhoneHint()}</p>}
          </div>
        </div>
      </div>

      <ErrorBox message={error} />
      <button
        type="submit"
        disabled={loading || local.length < 6}
        className="w-full bg-rose-600 text-white font-semibold py-3 rounded-xl hover:bg-rose-700 transition-colors disabled:opacity-50"
      >
        {loading ? "..." : (
          <span className="inline-flex items-center justify-center gap-2">
            <WhatsAppIcon className="w-[18px] h-[18px]" />
            {m.sendCodeWhatsapp()}
          </span>
        )}
      </button>

    </form>
  );
}
