import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as m from "@/paraglide/messages";
import { useMediaQuery } from "@/components/ui/useMediaQuery";
import { BrandIcon, CategoryIcon } from "@/components/ui/ItemIcons";
import { CATEGORY_CONFIG } from "@/lib/categories";
import { getBrandChoices, OTHER_BRAND } from "@/lib/brands";
import { normalizeDigits } from "@/lib/utils";
import {
  Empty, Panel, SearchBox, SectionTitle, btn, inputCls, tip, IconCheck, IconChevron, IconSliders, IconSort, IconX,
} from "@/components/admin/ui";

// Choosing one of several, the same way on every admin page: from the bottom at full
// width on phones, in a box beside the button on laptops.
//   FilterButton + ActiveFilters   sorting and filtering a list
//   Picker                         one field of a form

const GAP = 6;
const EDGE = 12;

function Choices({ open, onClose, anchor, title, footer, tall = false, children, ...box }) {
  const laptop = useMediaQuery("(min-width: 1024px)");
  if (!open) return null;
  const list = <List anchor={anchor} laptop={laptop} onClose={onClose}>{children}</List>;
  if (laptop) return <Box anchor={anchor} title={title} footer={footer} onClose={onClose} {...box}>{list}</Box>;
  // `tall` keeps a searched list at full height, or it would shrink under the keyboard.
  return <Panel over open short={!tall} title={title} footer={footer} onClose={onClose}>{list}</Panel>;
}

// What is inside while it is open: starts at the chosen one, and the keys work.
function List({ anchor, laptop, onClose, children }) {
  const self = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const button = anchor.current;
    const area = self.current.parentElement;
    const all = () => [...self.current.querySelectorAll("[data-choice]")];
    const search = self.current.querySelector("input");
    const chosen = all().find((el) => el.dataset.choice === "on") ?? all()[0];
    if (chosen) area.scrollTop += chosen.getBoundingClientRect().top - area.getBoundingClientRect().top - area.clientHeight / 2;
    // On phones the search waits for a tap: its keyboard would cover the list.
    (laptop && search ? search : chosen)?.focus({ preventScroll: true });
    // The keys stay here: behind it, "a" approves a product in Review and Escape
    // closes the whole panel.
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === "Escape") return close.current();
      const pick = e.key === "Enter" && document.activeElement === search;
      if (!pick && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      // Without this, the same Enter opens the list again from its button.
      e.preventDefault();
      if (pick) return all()[0]?.click();
      const list = all();
      const at = list.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? at + 1 : at - 1;
      (next < 0 && search ? search : list[Math.min(Math.max(next, 0), list.length - 1)])?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      button?.focus({ preventScroll: true });
    };
  }, [anchor, laptop]);

  return <div ref={self} className="space-y-5 pb-[env(safe-area-inset-bottom)] lg:pb-0">{children}</div>;
}

// Under the button, or above it when there is more room there.
function beside(button, { width, height, align }) {
  const r = button.getBoundingClientRect();
  const w = Math.max(width, r.width);
  const rtl = document.documentElement.dir === "rtl";
  const left = (align === "end") !== rtl ? r.right - w : r.left;
  const below = window.innerHeight - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const up = below < Math.min(height, 320) && above > below;
  return {
    width: w,
    left: Math.min(Math.max(left, EDGE), window.innerWidth - w - EDGE),
    maxHeight: Math.min(height, up ? above : below),
    ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
  };
}

// The laptop box. A click outside closes only this, not also the panel behind it.
function Box({ anchor, onClose, title, footer, width = 280, height = 560, align = "start", children }) {
  const self = useRef(null);
  const [place, setPlace] = useState(() => beside(anchor.current, { width, height, align }));
  useEffect(() => {
    const follow = (e) => {
      if (e.type === "scroll" && self.current.contains(e.target)) return; // only its own list moved
      setPlace(beside(anchor.current, { width, height, align }));
    };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  }, [anchor, width, height, align]);

  return createPortal(
    <div className="adm-scope fixed inset-0 z-[92]" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={self} role="dialog" aria-label={title} style={place}
        className="fixed flex flex-col overflow-hidden rounded-2xl border border-adm-line bg-adm-bg shadow-[var(--a-shadow)]">
        <div className="flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {footer && <div className="flex items-center gap-2 p-3 border-t border-adm-line">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ── Sorting and filtering a list ──────────────────────────
// Both take the same `groups`: { key, title, value, none, options, onChange }. `none` is
// the value that leaves the list as it is; an option is { value, label, count?, most? }:
// `most` is the highest its count can get.
const active = (groups) => groups.filter((g) => g.value !== g.none);

// The button beside a search box, with how many are on. One group closes after a tap;
// several stay open, and `result` ("Show 17 products") closes them.
export function FilterButton({ groups, result }) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const single = groups.length === 1;
  const title = single ? groups[0].title : groups.some((g) => g.key === "sort") ? "Sort and filter" : "Filter";
  const on = active(groups);
  const Icon = groups.every((g) => g.key === "sort") ? IconSort : IconSliders;
  const close = () => setOpen(false);
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} {...tip(on.length ? `${title}, ${on.length} on` : title)}
        className="relative grid place-items-center w-11 h-11 shrink-0 rounded-xl border border-adm-line bg-adm-surface text-adm-ink hover:border-adm-fade aria-expanded:border-adm-fade">
        <Icon />
        {!single && on.length > 0 && (
          <span className="absolute -top-1.5 -end-1.5 grid place-items-center min-w-[19px] h-[19px] px-1 rounded-full bg-adm-accent text-white text-[11px] font-bold tabular-nums">{on.length}</span>
        )}
      </button>
      <Choices open={open} onClose={close} anchor={button} title={title} align="end" width={single ? 320 : 460} height={680}
        footer={!single && (
          <>
            {on.length > 0 && <button type="button" onClick={() => on.forEach((g) => g.onChange(g.none))} className={btn("outline", "lg")}>Clear</button>}
            <button type="button" onClick={close} className={`${btn("primary", "lg")} flex-1`}>{result}</button>
          </>
        )}>
        {groups.map((g) => (
          <div key={g.key} role="group" aria-label={g.title}>
            {!single && <SectionTitle>{g.title}</SectionTitle>}
            <div className="flex flex-wrap gap-1.5">
              {g.options.map((o) => {
                const chosen = o.value === g.value;
                return (
                  <button key={o.value} type="button" aria-pressed={chosen} data-choice={chosen ? "on" : ""}
                    onClick={() => { g.onChange(o.value); if (single) close(); }}
                    className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-[13px] font-semibold whitespace-nowrap transition-colors ${
                      chosen ? "bg-adm-ink text-adm-surface border-adm-ink" : `bg-adm-surface border-adm-line hover:border-adm-fade ${o.count === 0 ? "text-adm-fade" : "text-adm-ink"}`}`}>
                    {o.label}
                    {/* as wide as `most`: the chips stay in place while the numbers change */}
                    {o.count != null && <span className="text-[11.5px] opacity-60 tabular-nums" style={{ minWidth: `${String(o.most ?? o.count).length}ch` }}>{o.count}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </Choices>
    </>
  );
}

// What is on, above the list; a tap takes it off.
export function ActiveFilters({ groups }) {
  const on = active(groups);
  if (!on.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {on.map((g) => {
        const label = g.options.find((o) => o.value === g.value)?.label ?? g.value;
        return (
          <button key={g.key} type="button" onClick={() => g.onChange(g.none)} {...tip(`Remove ${label}`)}
            className="inline-flex items-center gap-1.5 h-8 ps-3 pe-2 rounded-full bg-adm-accent-soft text-adm-accent text-[12.5px] font-semibold">
            {label} <IconX className="w-3.5 h-3.5" />
          </button>
        );
      })}
    </div>
  );
}

// ── One field of a form ───────────────────────────────────
// Lists longer than this can be searched.
const SEARCH_FROM = 15;
// "0750 111" finds 0750111…, in Kurdish digits too.
const fold = (text) => normalizeDigits(String(text ?? "")).toLowerCase().replace(/\s+/g, "");

// Looks like the other fields. Options are { value, label, icon?, hint? }; the one with
// the value "" means nothing is chosen.
export function Picker({ title, value, onChange, options }) {
  const [open, setOpen] = useState(false);
  const field = useRef(null);
  const label = options.find((o) => o.value === value)?.label ?? value;
  return (
    <>
      <button ref={field} type="button" onClick={() => setOpen(true)} aria-haspopup="listbox" aria-expanded={open} aria-label={`${title}: ${label}`}
        className={`${inputCls} flex items-center justify-between gap-2 text-start aria-expanded:border-adm-fade`}>
        <span className={`truncate ${value ? "" : "text-adm-fade"}`}>{label}</span>
        <IconChevron className="w-4 h-4 shrink-0 rotate-90 text-adm-fade" />
      </button>
      <Choices open={open} onClose={() => setOpen(false)} anchor={field} title={title} tall={options.length > SEARCH_FROM}>
        <Rows options={options} value={value} onPick={(next) => { setOpen(false); onChange(next); }} />
      </Choices>
    </>
  );
}

function Rows({ options, value, onPick }) {
  const [q, setQ] = useState("");
  const needle = fold(q);
  const shown = needle ? options.filter((o) => fold(`${o.label}${o.hint ?? ""}`).includes(needle)) : options;
  return (
    <div>
      {options.length > SEARCH_FROM && (
        <div className="sticky -top-4 z-10 -mt-4 pt-4 pb-2 bg-adm-bg"><SearchBox value={q} onChange={setQ} placeholder="Search" /></div>
      )}
      <div role="listbox" className="-mx-2">
        {shown.map((o) => {
          const chosen = o.value === value;
          return (
            <button key={o.value} type="button" role="option" aria-selected={chosen} data-choice={chosen ? "on" : ""} onClick={() => onPick(o.value)}
              className={`w-full flex items-center gap-3 min-h-12 lg:min-h-10 px-3 rounded-xl text-[15px] lg:text-[13.5px] text-start outline-none ${
                chosen ? "bg-adm-accent-soft text-adm-accent font-semibold" : "text-adm-ink hover:bg-adm-sunk active:bg-adm-sunk focus-visible:bg-adm-sunk"}`}>
              {o.icon}
              <span className="flex-1 min-w-0 truncate">{o.label}</span>
              {o.hint && <span dir="ltr" className="shrink-0 text-[12.5px] font-medium text-adm-fade tabular-nums">{o.hint}</span>}
              {chosen && <IconCheck className="w-4 h-4 shrink-0" />}
            </button>
          );
        })}
      </div>
      {!shown.length && <Empty>Nothing found</Empty>}
    </div>
  );
}

const CATEGORIES = CATEGORY_CONFIG.filter((c) => c.value !== "all").map((c) => ({ value: c.value, label: c.value, icon: <CategoryIcon src={c.img} /> }));
export const CategoryPicker = (props) => <Picker title={m.fieldCategory()} options={CATEGORIES} {...props} />;

const NO_BRAND = { value: "", label: "None", icon: <span className="w-8 h-8 rounded-[10px] border border-dashed border-adm-line" /> };
// `counts` (products per brand) puts the most used brands first.
export function BrandPicker({ category, counts, ...props }) {
  const brands = getBrandChoices(category, props.value, counts);
  return <Picker title={m.fieldBrand()} {...props}
    options={[NO_BRAND, ...brands.map((b) => ({ value: b, label: b, icon: <BrandIcon brand={b === OTHER_BRAND ? null : b} /> }))]} />;
}
