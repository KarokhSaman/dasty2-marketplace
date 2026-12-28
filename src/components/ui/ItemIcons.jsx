import { useState } from "react";
import { brandLogo } from "@/lib/brands";

// Small category picture for a list of choices: the same icons as the home page
// category bar, on the same sand tile. Falls back to a plain tile.
export function CategoryIcon({ src }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="w-8 h-8 shrink-0 rounded-[10px] bg-[var(--color-sand)] grid place-items-center overflow-hidden">
      {src && !broken && <img src={src} alt="" className="w-[78%] h-[78%] object-contain" loading="lazy" onError={() => setBroken(true)} />}
    </span>
  );
}

// Brand logo, on a white tile the size of the category pictures. Brands without a
// logo file yet get the same tile with a plain tag mark, so the names stay lined up.
export function BrandIcon({ brand }) {
  const src = brandLogo(brand);
  return (
    <span className="w-8 h-8 shrink-0 rounded-[10px] bg-white border border-[var(--color-hairline)] grid place-items-center overflow-hidden">
      {src ? (
        <img src={src} alt="" className="w-[84%] h-[84%] object-contain" loading="lazy" />
      ) : (
        <svg className="w-4 h-4 text-[var(--color-ink-fade)]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
          <path d="M3 12V4h8l9 9-8 8-9-9Z" /><circle cx="7.5" cy="7.5" r="1.3" />
        </svg>
      )}
    </span>
  );
}
