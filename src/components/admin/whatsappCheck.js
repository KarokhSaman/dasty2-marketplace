// Login codes have gone out on WhatsApp only since this day, so a number that
// signed up or was confirmed by its owner after it must have WhatsApp.
const WHATSAPP_ONLY_SINCE = "2026-12-20";

// "no" | "yes" | "unknown" for the number on this account now.
export function whatsappState(s) {
  if (s.noWhatsapp) return "no";
  if (s.whatsappOkAt) return "yes";
  const last = s.previousPhones?.[0];
  if (last) return last.by === "seller" && last.until >= WHATSAPP_ONLY_SINCE ? "yes" : "unknown";
  return (s.registeredAt ?? "") >= WHATSAPP_ONLY_SINCE ? "yes" : "unknown";
}
