import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORY_CONFIG } from "@/lib/categories";
import { photoProps } from "@/lib/images";
import { getLocale } from "@/paraglide/runtime";
import { todayBaghdad } from "@/convex/discount";

const PEEK_KEY = "dasty2-catbar-peek-day"; // holds the date (Iraq time) it last played
const PEEK_DISTANCE = 76; // about one category icon
const LINE_START = { width: "41%" }; // on a phone, until the row is measured

function glide(el, to, ms, isCancelled) {
  return new Promise((resolve) => {
    const from = el.scrollLeft;
    const start = performance.now();
    const step = (now) => {
      if (isCancelled()) return resolve();
      const t = Math.min(1, (now - start) / ms);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      el.scrollLeft = from + (to - from) * eased;
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

// Once a day per device, slide the row about one icon along and back, so buyers
// see there are more categories to swipe to. Skipped when motion is reduced, when
// the row doesn't overflow, or if the buyer touches it first. `peeking` is true
// while it plays; `onEnd` runs after it.
function useOneTimePeek(ref, peeking, onEnd) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const today = todayBaghdad();
    try {
      if (localStorage.getItem(PEEK_KEY) === today) return;
    } catch {
      // Storage blocked: still peek, just not remembered.
    }

    let cancelled = false;
    const cancel = () => { cancelled = true; };
    el.addEventListener("pointerdown", cancel, { passive: true });
    el.addEventListener("wheel", cancel, { passive: true });

    const timer = setTimeout(async () => {
      if (cancelled || el.scrollWidth <= el.clientWidth || el.scrollLeft !== 0) return;
      // Remember it only once it really plays (a cancelled first mount, as in
      // React's development double-mount, must not use up the visit's peek).
      try { localStorage.setItem(PEEK_KEY, today); } catch { /* not remembered */ }
      // In right-to-left pages the row scrolls the other way.
      const dir = getComputedStyle(el).direction === "rtl" ? -1 : 1;
      peeking.current = true;
      await glide(el, dir * PEEK_DISTANCE, 520, () => cancelled);
      if (!cancelled) await new Promise((r) => setTimeout(r, 160));
      if (!cancelled) await glide(el, 0, 620, () => cancelled);
      peeking.current = false;
      onEnd();
    }, 700);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      el.removeEventListener("pointerdown", cancel);
      el.removeEventListener("wheel", cancel);
    };
  }, [ref, peeking, onEnd]);
}

// The arrow at one end of the row. Buyers using a keyboard or a screen reader
// reach every category without it, so it is hidden from them.
function RowArrow({ side, shown, onClick }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      data-catarrow={side}
      onClick={onClick}
      className={`absolute top-1 h-14 sm:h-[60px] w-11 grid place-items-center text-[var(--color-ember-600)] transition-[opacity,visibility] duration-200 ${
        side === "end" ? "end-1" : "start-1"
      } ${shown ? "" : "opacity-0 invisible"}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`w-7 h-7 ${side === "end" ? "rtl:-scale-x-100" : "ltr:-scale-x-100"}`}
      >
        <path d="m9.5 5 7 7-7 7" />
      </svg>
    </button>
  );
}

export default function CategoryBar({ selected, onSelect }) {
  const locale = getLocale();
  const rowRef = useRef(null);
  const lineRef = useRef(null);
  const peeking = useRef(false);
  // Which ends have more categories. Until the row is measured in the browser,
  // `fits` is null and the first paint shows the arrow on phones only.
  const [{ fits, before, after }, setEnds] = useState({ fits: null, before: false, after: true });

  const measure = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const at = Math.abs(el.scrollLeft); // negative in right-to-left pages
    const next = { fits: max < 6, before: at > 6 && !peeking.current, after: at < max - 6 };
    setEnds((was) => (Object.keys(next).every((k) => was[k] === next[k]) ? was : next));
    if (lineRef.current && max > 0) {
      const seen = el.clientWidth / el.scrollWidth;
      lineRef.current.style.width = `${seen * 100}%`;
      lineRef.current.style.marginInlineStart = `${Math.min(1, at / max) * (1 - seen) * 100}%`;
    }
  }, []);

  useEffect(() => {
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(rowRef.current);
    return () => sizes.disconnect();
  }, [measure]);
  useOneTimePeek(rowRef, peeking, measure);

  const move = (way) => {
    const el = rowRef.current;
    const dir = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const max = el.scrollWidth - el.clientWidth;
    let to = Math.abs(el.scrollLeft) + way * el.clientWidth * 0.72;
    // Less than one circle left over: go all the way, not one more tap for it.
    if (to < PEEK_DISTANCE) to = 0;
    if (to > max - PEEK_DISTANCE) to = max;
    el.scrollTo({ left: dir * to, behavior: calm ? "auto" : "smooth" });
  };

  const whenItOverflows = fits === null ? "lg:hidden" : fits ? "hidden" : "";

  return (
    <div className="relative -mx-4 sm:-mx-6">
      <div className="px-1 scroll-fade-x" data-before={before} data-after={after} data-measured={fits !== null}>
        <div
          ref={rowRef}
          data-catbar
          onScroll={measure}
          className="flex gap-2.5 sm:gap-3 overflow-x-auto py-1 px-4 sm:px-6 scrollbar-hide"
        >
          {CATEGORY_CONFIG.map((cat) => {
            const isActive = selected === cat.value;
            const label = cat.labels?.[locale] ?? cat.labels?.en ?? cat.value;

            return (
              <button
                key={cat.value}
                onClick={() => onSelect(cat.value)}
                className="flex flex-col items-center gap-1.5 shrink-0 group focus:outline-none w-14 sm:w-16"
                aria-pressed={isActive}
              >
                <div
                  className={`w-[56px] h-[56px] sm:w-[60px] sm:h-[60px] rounded-full flex items-center justify-center overflow-hidden transition-all duration-300 ${
                    isActive
                      ? "bg-[var(--color-ember-50)] shadow-[inset_0_0_0_1px_var(--color-ember-200)] scale-[1.04]"
                      : "bg-[var(--color-sand)] group-hover:bg-[var(--color-ember-50)] group-hover:scale-[1.03]"
                  }`}
                >
                  {cat.img ? (
                    <img
                      {...photoProps(cat.img, 108)}
                      alt={label}
                      width={36}
                      height={36}
                      className={`w-9 h-9 object-contain transition-opacity duration-300 ${
                        isActive ? "opacity-100" : "opacity-85 group-hover:opacity-100"
                      }`}
                    />
                  ) : (
                    <span className="text-xl">{cat.emoji}</span>
                  )}
                </div>

                <span
                  className={`text-[10.5px] font-semibold text-center leading-[1.15] max-w-[70px] transition-colors ${
                    locale === "en" ? "whitespace-nowrap" : ""
                  } ${
                    isActive ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)] group-hover:text-[var(--color-ink)]"
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={whenItOverflows}>
        <RowArrow side="start" shown={before} onClick={() => move(-1)} />
        <RowArrow side="end" shown={after} onClick={() => move(1)} />
        <div aria-hidden="true" data-catline className="mx-auto mt-1 mb-2.5 w-14 h-1 rounded-full overflow-hidden bg-[#eadfd3]">
          <div ref={lineRef} className="h-full rounded-full bg-[var(--color-ember-600)]" style={LINE_START} />
        </div>
      </div>
    </div>
  );
}
