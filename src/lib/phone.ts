// Phone helpers for the OTP login. Codes need the full number, E.164
// (`+<country><number>`); sellers type a local Iraqi number like 07XXXXXXXXX.

export const DEFAULT_DIAL_CODE = '+964' // Iraq

// Country dial codes. Iraq first (default market). Shows flag + code for compact display.
export const DIAL_CODES: Array<{ code: string; label: string }> = [
  // Middle East
  { code: '+964', label: '🇮🇶 +964' },
  { code: '+966', label: '🇸🇦 +966' },
  { code: '+971', label: '🇦🇪 +971' },
  { code: '+965', label: '🇰🇼 +965' },
  { code: '+968', label: '🇴🇲 +968' },
  { code: '+974', label: '🇶🇦 +974' },
  { code: '+973', label: '🇧🇭 +973' },
  { code: '+972', label: '🇵🇸 +972' },
  { code: '+962', label: '🇯🇴 +962' },
  { code: '+963', label: '🇸🇾 +963' },
  { code: '+961', label: '🇱🇧 +961' },
  // Africa
  { code: '+20', label: '🇪🇬 +20' },
  { code: '+212', label: '🇲🇦 +212' },
  { code: '+216', label: '🇹🇳 +216' },
  // Europe
  { code: '+44', label: '🇬🇧 +44' },
  { code: '+33', label: '🇫🇷 +33' },
  { code: '+49', label: '🇩🇪 +49' },
  { code: '+39', label: '🇮🇹 +39' },
  { code: '+34', label: '🇪🇸 +34' },
  { code: '+31', label: '🇳🇱 +31' },
  { code: '+41', label: '🇨🇭 +41' },
  { code: '+43', label: '🇦🇹 +43' },
  { code: '+45', label: '🇩🇰 +45' },
  { code: '+46', label: '🇸🇪 +46' },
  { code: '+47', label: '🇳🇴 +47' },
  { code: '+358', label: '🇫🇮 +358' },
  { code: '+48', label: '🇵🇱 +48' },
  // Americas
  { code: '+1', label: '🇺🇸 +1' },
  { code: '+1', label: '🇨🇦 +1' },
  { code: '+52', label: '🇲🇽 +52' },
  { code: '+55', label: '🇧🇷 +55' },
  { code: '+54', label: '🇦🇷 +54' },
  // Asia
  { code: '+86', label: '🇨🇳 +86' },
  { code: '+81', label: '🇯🇵 +81' },
  { code: '+82', label: '🇰🇷 +82' },
  { code: '+91', label: '🇮🇳 +91' },
  { code: '+60', label: '🇲🇾 +60' },
  { code: '+65', label: '🇸🇬 +65' },
  { code: '+66', label: '🇹🇭 +66' },
  { code: '+62', label: '🇮🇩 +62' },
]

// OTP delivery methods
export const OTP_METHODS: Array<{ id: string; label: string; icon: string }> = [
  { id: 'whatsapp-otp', label: 'WhatsApp', icon: '💬' },
  { id: 'sms-otp', label: 'SMS', icon: '📱' },
  { id: 'telegram-otp', label: 'Telegram', icon: '✈️' },
]

// Accept Kurdish/Arabic digits too, stored as 0-9.
export function toAsciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => String(((d.charCodeAt(0) - 0x0660) % 0x90) % 10))
}

// The number after the country code: without the leading 0 (07.. → 7..), and for
// Iraq also without a country code that was typed too, or filled in by the phone
// (+964 750.., 00964 0750..). An Iraqi mobile number is a 7 and nine more digits.
function localDigits(dialCode: string, local: string): string {
  const digits = local.replace(/\D/g, '').replace(/^0+/, '')
  return dialCode === DEFAULT_DIAL_CODE ? digits.replace(/^9640*(?=7\d{9}$)/, '') : digits
}

// Combine a selected dial code with a locally-typed number into E.164.
export function toE164(dialCode: string, local: string): string {
  const cc = dialCode.replace(/[^\d+]/g, '')
  return `${cc.startsWith('+') ? cc : `+${cc}`}${localDigits(dialCode, local)}`
}

// Whether it can be a real number: exact for Iraq, a loose check on the length
// elsewhere. The server decides (isValidPhone in convex/otpLimits.ts).
export function isPlausiblePhone(dialCode: string, local: string): boolean {
  const digits = localDigits(dialCode, local)
  return dialCode === DEFAULT_DIAL_CODE ? /^7\d{9}$/.test(digits) : digits.length >= 6 && digits.length <= 14
}
