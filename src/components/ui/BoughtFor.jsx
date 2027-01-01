import * as m from "@/paraglide/messages";
import { savingOn } from "@/convex/discount";
import { formatAmount } from "./PriceTag";

// For under the price: what the seller paid, and how much less the item costs now.
// Nothing when they didn't say, or when the saving is too small to tell (savingOn).
export default function BoughtFor({ product, className = "" }) {
  const saving = savingOn(product);
  if (!saving) return null;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] leading-snug text-[var(--color-ink-soft)] ${className}`}>
      <span>{m.boughtForLine({ price: formatAmount(saving.boughtFor) })}</span>
      <span className="rounded-full bg-[var(--color-jade-50)] text-[var(--color-jade-600)] text-[12.5px] font-bold px-2.5 py-0.5">
        {m.percentLess({ percent: saving.percent })}
      </span>
    </p>
  );
}
