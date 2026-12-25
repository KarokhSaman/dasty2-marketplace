import { useMemo } from "react";
import { useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import { SectionTitle } from "@/components/admin/ui";

// Visitors per product: a Map from product id to its numbers, or undefined while
// loading. Products nobody opened since counting began aren't in it.
// useQueries hands back an error instead of throwing it: if the numbers can't be
// read, they stay hidden and the page itself keeps working.
const QUERY = { rows: { query: api.stats.getAll, args: {} } };
export function useProductStats() {
  const { rows } = useQueries(QUERY);
  return useMemo(() => (Array.isArray(rows) ? new Map(rows.map((r) => [r.productId, r])) : undefined), [rows]);
}

const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
export const statsText = (s) => `${plural(s.views, "view")} · ${plural(s.taps, "tap")}`;

const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const daysSince = (iso) => (Date.now() - Date.parse(`${iso}T00:00:00+03:00`)) / 864e5;

// What the numbers suggest doing, once there is enough to go on.
function advice(s, p) {
  if (p.status !== "approved") return null;
  if (s.taps >= 3) return "Buyers are asking. Ask the seller whether it sold.";
  if (s.views >= 30 && s.taps === 0) return "People look but nobody asks. Check the price and the photos.";
  if (s.views < 10 && daysSince(s.since) >= 7) return "Few people see it. Put it in a story or sponsor it.";
  return null;
}

export function VisitorStats({ product: p, stats: s }) {
  const tip = s && advice(s, p);
  const box = (label, total, week) => (
    <div className="rounded-xl bg-adm-sunk px-3 py-2.5 min-w-0">
      <p className="text-[11px] text-adm-fade font-semibold truncate">{label}</p>
      <p className="text-[15px] font-bold tabular-nums">{total.toLocaleString("en-US")}</p>
      {week != null && <p className="text-[11px] text-adm-fade">{week.toLocaleString("en-US")} in 7 days</p>}
    </div>
  );
  return (
    <section>
      <SectionTitle>Visitors</SectionTitle>
      {s ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {box("Views", s.views, s.weekViews)}
            {box("WhatsApp taps", s.taps, s.weekTaps)}
            {box("Connected", p.leadCount ?? 0)}
          </div>
          {tip && <p className="mt-2 text-[12.5px] font-semibold bg-st-sold-bg text-st-sold rounded-xl px-3 py-2">{tip}</p>}
          <p className="text-[11.5px] text-adm-fade mt-1.5">Views and taps counted since {day(s.since)}. Only admins see this.</p>
        </>
      ) : (
        <p className="text-[12.5px] text-adm-fade">Nobody has been counted yet. Only admins see this.</p>
      )}
    </section>
  );
}
