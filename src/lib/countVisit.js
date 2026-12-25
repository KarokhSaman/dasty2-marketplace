import { useCallback, useEffect } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

// Counts a product's visitors for the admin: a view after 3 seconds on the page,
// and a tap on the WhatsApp button. Each once per phone, product and day.
const KEY = "mndallan-counted";
const VIEW_AFTER_MS = 3000;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i;

// Iraq's date, the same day the server counts under.
const today = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

// True the first time today; remembers it. Without storage (private mode) it
// still remembers until the page is reloaded.
let memory = { day: "", seen: [] };
function firstToday(what) {
  try { memory = JSON.parse(localStorage.getItem(KEY)) ?? memory; } catch { /* keep the one in memory */ }
  if (memory.day !== today() || !Array.isArray(memory.seen)) memory = { day: today(), seen: [] };
  if (memory.seen.includes(what)) return false;
  memory.seen.push(what);
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* private mode */ }
  return true;
}

// `id` is empty until the product has loaded. Returns the function to call when
// the WhatsApp button is tapped.
export function useCountVisit(id) {
  const record = useMutation(api.stats.record);
  // Wait for the login, so the server can leave out admins and the seller.
  const { isLoading } = useConvexAuth();

  const count = useCallback((kind) => {
    if (!id || navigator.webdriver || BOT.test(navigator.userAgent) || !firstToday(`${kind}:${id}`)) return;
    record({ id, kind }).catch(() => { /* a missed count must never bother a buyer */ });
  }, [id, record]);

  useEffect(() => {
    if (!id || isLoading) return;
    let timer;
    // Only time spent looking at the page counts, not a tab in the background.
    const start = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(() => count("view"), VIEW_AFTER_MS);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", start); };
  }, [id, isLoading, count]);

  return useCallback(() => count("tap"), [count]);
}
