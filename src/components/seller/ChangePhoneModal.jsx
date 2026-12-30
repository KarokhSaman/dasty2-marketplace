import { useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import * as m from "@/paraglide/messages";
import { getLocale, getTextDirection } from "@/paraglide/runtime";
import { DEFAULT_DIAL_CODE, DIAL_CODES, isPlausiblePhone, toAsciiDigits, toE164 } from "@/lib/phone";
import CustomSelect from "@/components/ui/CustomSelect";
import { OtpPhoneMessage, badPhoneMessage } from "@/components/auth/OtpLogin";

export default function ChangePhoneModal({ currentPhone, onClose, onSuccess }) {
  const locale = getLocale();
  // Codes go out on WhatsApp only, so the new number must have WhatsApp.
  const [step, setStep] = useState("phone"); // "phone" | "otp"
  const [dialCode, setDialCode] = useState(DEFAULT_DIAL_CODE); // Default to Iraq
  const [local, setLocal] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [verificationKey, setVerificationKey] = useState("");

  const e164 = toE164(dialCode, local);

  const verifyOtpForPhoneChange = useAction(api.authActions.verifyOtpForPhoneChange);

  async function handlePhoneSubmit(e) {
    e.preventDefault();
    setError("");
    if (!isPlausiblePhone(dialCode, local)) {
      setError(badPhoneMessage(dialCode));
      return;
    }
    setLoading(true);

    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ methodName: "whatsapp-otp", phoneNumber: e164, language: locale }),
      });
      const data = await res.json();
      if (data.errorCode === "OTP_LIMIT") {
        setError(m.otpTooMany({ minutes: Math.max(1, Math.ceil((data.retryAfterMs ?? 0) / 60000)) }));
        return;
      }
      if (!res.ok || !data.verificationKey) {
        setError(m.errorGeneral());
        return;
      }
      setVerificationKey(data.verificationKey);
      setCode("");
      setStep("otp");
    } catch {
      setError(m.errorGeneral());
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const result = await verifyOtpForPhoneChange({
        code: code.trim(),
        verificationKey,
      });

      if (!result.ok) {
        setError(result.errorCode === "PHONE_TAKEN" ? m.changePhoneTaken() : result.errorCode === "OTP_EXPIRED" ? m.otpErrExpired() : (result.errorMessage || m.errorInvalidCode()));
        return;
      }

      // The server already saved the verified number.
      onSuccess(result.verifiedPhone);
    } catch (err) {
      setError(err.message || "Failed to verify OTP");
    } finally {
      setLoading(false);
    }
  }

  function handleBack() {
    setStep("phone");
    setCode("");
    setError("");
  }

  const dialCodeOptions = DIAL_CODES.map(d => ({ value: d.code, label: d.label }));

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl border border-[var(--color-hairline)] p-5 max-w-sm w-full">
        <h2 className="text-sm font-bold text-[var(--color-ink)] mb-4">{m.changePhoneTitle()}</h2>

        {step === "phone" ? (
          <form onSubmit={handlePhoneSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[var(--color-ink-soft)] mb-1">
                {m.changePhoneCurrent()}
              </label>
              <div className={`w-full rounded-xl border border-[var(--color-hairline)] bg-[var(--color-cream)] px-4 py-2.5 text-[var(--color-ink)] text-sm ${getTextDirection(locale) === "rtl" ? "text-end" : "text-start"}`} dir="ltr">
                {currentPhone}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-ink-soft)] mb-1">
                {m.changePhoneCountry()}
              </label>
              <CustomSelect
                value={dialCode}
                onChange={setDialCode}
                options={dialCodeOptions}
                placeholder="Select country"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-ink-soft)] mb-1">
                {m.changePhoneNew()}
              </label>
              <div className="flex gap-2" dir="ltr">
                <div className="bg-[var(--color-cream)] rounded-xl border border-[var(--color-hairline)] px-3 py-2.5 text-[var(--color-ink)] text-sm w-16 flex items-center justify-center shrink-0 font-medium">
                  {dialCode}
                </div>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={local}
                  onChange={(e) => setLocal(toAsciiDigits(e.target.value).replace(/\D/g, ""))}
                  placeholder="7X0000000"
                  required
                  className="flex-1 rounded-xl border border-[var(--color-hairline)] bg-white px-4 py-2.5 text-[var(--color-ink)] placeholder:text-[var(--color-ink-fade)] focus:outline-none focus:border-[var(--color-ember-300)] focus:ring-4 focus:ring-[var(--color-ember-100)]/50 transition"
                />
              </div>
            </div>

            <p className="rounded-xl bg-[#EAF9F0] px-3 py-2 text-[11.5px] font-semibold text-[#128C4A]">
              {m.loginWaTitle()}
            </p>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-600">
                {error}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={!local || loading}
                className="flex-1 bg-[var(--color-ember-500)] hover:bg-[var(--color-ember-600)] text-white text-sm font-semibold py-2.5 rounded-xl transition-colors disabled:opacity-50"
              >
                {loading ? "..." : m.sendCodeWhatsapp()}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 bg-[var(--color-cream-deep)] text-[var(--color-ink)] text-sm font-semibold py-2.5 rounded-xl hover:bg-[var(--color-cream-deep)] transition-colors"
              >
                {m.changePhoneCancel()}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-3">
            <div className="mb-2"><OtpPhoneMessage phone={e164} /></div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-ink-soft)] mb-1">
                {m.changePhoneCode()}
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(toAsciiDigits(e.target.value).replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                maxLength="6"
                required
                inputMode="numeric"
                className="w-full rounded-xl border border-[var(--color-hairline)] bg-white px-4 py-2.5 text-[var(--color-ink)] placeholder:text-[var(--color-ink-fade)] focus:outline-none focus:border-[var(--color-ember-300)] focus:ring-4 focus:ring-[var(--color-ember-100)]/50 transition text-center text-lg tracking-widest font-mono"
              />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-600">
                {error}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={loading || code.length < 6}
                className="flex-1 bg-[var(--color-ember-500)] hover:bg-[var(--color-ember-600)] text-white text-sm font-semibold py-2.5 rounded-xl transition-colors disabled:opacity-50"
              >
                {loading ? "..." : m.changePhoneVerify()}
              </button>
              <button
                type="button"
                onClick={handleBack}
                className="flex-1 bg-[var(--color-cream-deep)] text-[var(--color-ink)] text-sm font-semibold py-2.5 rounded-xl hover:bg-[var(--color-cream-deep)] transition-colors"
              >
                {m.changePhoneBack()}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
