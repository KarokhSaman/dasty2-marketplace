import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { todayBaghdad } from "@/convex/discount";
import { shareStoryFiles } from "@/lib/storyImage";
import {
  Card, Code, Empty, Panel, Segmented, Thumb, btn, inputCls, labelCls, tip, useToast, IconCheck, IconStar, IconTrash,
} from "@/components/admin/ui";

// What was already posted on Instagram (convex/instagramPosts.ts): the marks on each
// product, the Posted list, and the question before a product goes in a second reel.

export const IconStory = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <rect x="6" y="2.5" width="12" height="19" rx="3" /><path d="M10 6.5h4" />
  </svg>
);
export const IconReel = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <rect x="3" y="3" width="18" height="18" rx="4" /><path d="M3 8.5h18M8 3l2.5 5.5M14 3l2.5 5.5" /><path d="m10.5 12.5 4 2.5-4 2.5z" fill="currentColor" />
  </svg>
);
export const IconLock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </svg>
);

export const mainPhoto = (p) => p?.photos?.[p.mainPhotoIndex ?? 0] ?? p?.photos?.[0];

const DAY = 86400000;
const date = (day, more) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...more });
// "today", "yesterday", "22 Dec", and with its year once it is nearly a year old.
function shortDay(day) {
  const ago = Math.round((Date.parse(todayBaghdad()) - Date.parse(day)) / DAY);
  if (ago <= 1) return ago === 1 ? "yesterday" : "today";
  return date(day, ago > 300 ? { year: "numeric" } : {});
}

// ── What was posted ───────────────────────────────────────
// `posts`, newest first, and `marks`: product id → how often and when it was last in a
// story and in a reel. Both undefined while loading. useQueries hands back an error
// instead of throwing it, so if they can't be read the page still makes stories.
const QUERY = { posts: { query: api.instagramPosts.getAll, args: {} } };
export function usePosted() {
  const { posts } = useQueries(QUERY);
  return useMemo(() => {
    if (posts === undefined) return {};
    if (!Array.isArray(posts)) return { failed: true, posts: [], marks: new Map() };
    const marks = new Map();
    for (const { kind, day, productIds } of posts) {
      for (const id of productIds) {
        const mark = marks.get(id) ?? { stories: 0, reels: 0 };
        const reel = kind === "reel";
        mark[reel ? "reels" : "stories"]++;
        mark[reel ? "lastReel" : "lastStory"] ??= day; // newest first
        marks.set(id, mark);
      }
    }
    return { posts, marks };
  }, [posts]);
}

// ── The marks on a product ────────────────────────────────
export const MarksContext = createContext(undefined);

export function PostMarks({ id }) {
  const mark = useContext(MarksContext)?.get(id);
  if (!mark) return null;
  const chip = (cls, title, Icon, count, last, end) => (
    <span title={title} className={`inline-flex items-center gap-1 h-5 px-1.5 rounded-md text-[11px] font-semibold ${cls}`}>
      <Icon className="w-3 h-3 shrink-0" />
      <span className="sr-only">{title}</span>
      <span dir="ltr" aria-hidden>{count > 1 ? `${count} · ` : ""}{last}</span>
      {end}
    </span>
  );
  return (
    <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
      {mark.reels > 0 && chip("bg-adm-accent-soft text-adm-accent", `In ${mark.reels === 1 ? "a reel" : `${mark.reels} reels`}, last on ${shortDay(mark.lastReel)}`,
        IconReel, mark.reels, shortDay(mark.lastReel), <IconLock className="w-2.5 h-2.5 shrink-0" />)}
      {mark.stories > 0 && chip("bg-adm-sunk text-adm-soft", `In ${mark.stories === 1 ? "a story" : `${mark.stories} stories`}, last on ${shortDay(mark.lastStory)}`,
        IconStory, mark.stories, shortDay(mark.lastStory))}
    </span>
  );
}

// ── Counting what was posted ──────────────────────────────
const errorText = (err, fallback) => (err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback);

// Counts `made` (the stories or the reel that are ready) as posted, once, on the first of
// these signs: the phone says they were saved, a link or the caption is copied (`count`),
// or the admin leaves the page after opening the phone's sheet (`save`). What the phone
// says is not enough: when the pictures go straight to Instagram, an iPhone can answer
// "cancelled" or nothing at all. `row` shows whether they are counted, and changes it by hand.
export function useCounted(made, kind, productIds) {
  const add = useMutation(api.instagramPosts.add);
  const remove = useMutation(api.instagramPosts.remove);
  const toast = useToast();
  // For which `made`, and its row in the list; without one, all were there already today.
  const [counted, setCounted] = useState(null);
  const [busy, setBusy] = useState(false);
  const tried = useRef(null); // the `made` that needs no more signs, also once taken back
  const sheet = useRef(null); // the `made` the phone's sheet was opened for
  const now = made && counted?.made === made ? counted : null;

  async function put() {
    tried.current = made;
    setBusy(true);
    try {
      setCounted({ made, id: await add({ kind, productIds }) });
    } catch (err) {
      console.error(err);
      tried.current = null; // the next sign tries again
      toast("Could not add to Posted", "error");
    } finally {
      setBusy(false);
    }
  }
  async function undo() {
    setBusy(true);
    try {
      await remove({ id: now.id });
      setCounted(null);
    } catch (err) {
      console.error(err);
      toast("Could not undo", "error");
    } finally {
      setBusy(false);
    }
  }
  const count = async () => { if (made && productIds.length && tried.current !== made) await put(); };

  async function save(files) {
    sheet.current = made;
    const answer = await shareStoryFiles(files);
    if (answer === "shared" || answer === "downloaded") await count();
    else if (answer === "failed") sheet.current = null;
    return answer;
  }
  useEffect(() => {
    if (!made) return;
    const onLeave = () => { if (document.hidden && sheet.current === made) count(); };
    document.addEventListener("visibilitychange", onLeave);
    return () => document.removeEventListener("visibilitychange", onLeave);
  }, [made]);

  const row = made && productIds.length > 0 && (
    <div role="status" className={`flex items-center gap-2 h-9 ps-3 pe-1 mb-2.5 rounded-xl text-[12.5px] font-semibold ${now ? "bg-st-approved-bg text-st-approved" : "bg-adm-sunk text-adm-soft"}`}>
      {now && <IconCheck className="w-3.5 h-3.5" />}
      {!now ? "Not in Posted yet" : now.id ? "Added to Posted" : "Already in Posted"}
      {(!now || now.id) && (
        <button type="button" onClick={now ? undo : put} disabled={busy} className="ms-auto h-9 px-3 underline underline-offset-2 disabled:opacity-50">{now ? "Undo" : "Add"}</button>
      )}
    </div>
  );
  return { count, save, row };
}

// ── Before a second reel ──────────────────────────────────
export function AlreadyInReel({ products, onClose, onTakeOut, onUse }) {
  const marks = useContext(MarksContext);
  const them = products.length === 1 ? "it" : "them";
  return (
    <Panel short open={products.length > 0} onClose={onClose} title="Already in a reel"
      footer={<>
        <button type="button" onClick={onTakeOut} className={`${btn("primary", "lg")} flex-1`}>Take {them} out</button>
        <button type="button" onClick={onUse} className={`${btn("outline", "lg")} flex-1`}>Use anyway</button>
      </>}>
      <div className="space-y-3">
        {products.map((p) => (
          <div key={p._id} className="flex items-center gap-3">
            <Thumb src={mainPhoto(p)} size={48} />
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-semibold truncate" dir="auto">{p.title}</p>
              <Code>{p.seq}</Code>
            </div>
            <span dir="ltr" className="text-[12.5px] font-semibold text-adm-soft">{marks.get(p._id)?.reels && shortDay(marks.get(p._id).lastReel)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ── The Posted list ───────────────────────────────────────
const KINDS = {
  reel: { label: () => "Reel", Icon: IconReel },
  story: { label: (n) => (n === 1 ? "Story" : `${n} stories`), Icon: IconStory },
  spotlight: { label: (n) => (n === 1 ? "Spotlight" : `${n} Spotlights`), Icon: IconStar },
};
const SHOWN = 20;

function PhotoAndCode({ product: p }) {
  return (
    <div className="w-14">
      <Thumb src={mainPhoto(p)} size={56} />
      <p dir="ltr" className="mt-1 text-center font-mono text-[10px] text-adm-fade">{p?.seq ?? "deleted"}</p>
    </div>
  );
}

export function PostedList({ posts, failed, products }) {
  const remove = useMutation(api.instagramPosts.remove);
  const toast = useToast();
  const [kind, setKind] = useState("all");
  const [shown, setShown] = useState(SHOWN);
  const byId = useMemo(() => new Map(products.map((p) => [p._id, p])), [products]);
  if (failed) return <Card><Empty>Could not load this list.</Empty></Card>;
  const list = posts.filter((r) => kind === "all" || (kind === "reel") === (r.kind === "reel"));
  const reels = posts.filter((r) => r.kind === "reel").length;

  async function onRemove(post) {
    const n = post.productIds.length;
    const what = post.kind === "reel" ? "the reel" : n === 1 ? "the story" : `these ${n} stories`;
    if (!window.confirm(`Remove ${what} of ${date(post.day)}?${post.kind === "reel" ? " Its products can go in a reel again." : ""}`)) return;
    try {
      await remove({ id: post._id });
      toast("Removed");
    } catch (err) {
      console.error(err);
      toast("Could not remove it", "error");
    }
  }

  return (
    <div className="mb-24">
      <Segmented size="sm" className="mb-3" value={kind} onChange={(k) => { setKind(k); setShown(SHOWN); }}
        options={[{ value: "all", label: "All" }, { value: "reel", label: `Reels · ${reels}` }, { value: "story", label: `Stories · ${posts.length - reels}` }]} />
      {list.length === 0 && <Card><Empty>Nothing posted yet.</Empty></Card>}
      {list.slice(0, shown).map((post) => {
        const { label, Icon } = KINDS[post.kind];
        return (
          <Card key={post._id} className="p-3 mb-2" data-post={post.kind}>
            <div className="flex items-center gap-2 mb-2.5">
              <span className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${post.kind === "reel" ? "bg-adm-accent-soft text-adm-accent" : "bg-adm-sunk text-adm-soft"}`}>
                <Icon className="w-4 h-4" />
              </span>
              <span className="text-[13.5px] font-semibold">{label(post.productIds.length)}</span>
              <span dir="ltr" className="text-[12.5px] text-adm-fade">{date(post.day, { weekday: "short" })}</span>
              <button type="button" onClick={() => onRemove(post)} className={`${btn("ghost", "sm")} text-adm-fade ms-auto -me-1`} {...tip("Remove")}>
                <IconTrash className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {post.productIds.map((id) => <PhotoAndCode key={id} product={byId.get(id)} />)}
            </div>
          </Card>
        );
      })}
      {list.length > shown && (
        <button type="button" onClick={() => setShown(shown + SHOWN)} className={`${btn("ghost", "sm")} w-full`}>Show more</button>
      )}
    </div>
  );
}

// ── Adding one made outside the app ───────────────────────
// Product codes in any text: a whole caption, or typed one after another. An old
// caption can show a code the other way round ("0345-26"), and Kurdish digits count.
export function codesIn(text) {
  const western = text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  const found = western.matchAll(/(?<!\d)(?:(\d{2})[-\u2010-\u2015](\d{4})|(\d{4})[-\u2010-\u2015](\d{2}))(?!\d)/g);
  return [...new Set([...found].map(([, year, number, numberFirst, yearLast]) => `${year ?? yearLast}-${number ?? numberFirst}`))];
}

export function AddPost({ open, onClose, products }) {
  const add = useMutation(api.instagramPosts.add);
  const toast = useToast();
  const [kind, setKind] = useState("reel");
  const [day, setDay] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const today = todayBaghdad();
  const codes = useMemo(() => codesIn(text), [text]);
  // entries of single sold units carry their listing's code; only the listing counts
  const found = codes.flatMap((code) => products.filter((p) => p.seq === code && !p.soldFromId));
  const missing = codes.filter((code) => !found.some((p) => p.seq === code));

  async function save() {
    setBusy(true);
    try {
      await add({ kind, productIds: found.map((p) => p._id), ...(day ? { day } : {}) });
      toast("Added");
      setText("");
      setDay("");
      onClose();
    } catch (err) {
      console.error(err);
      toast(errorText(err, "Could not add it"), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel short open={open} onClose={onClose} title="Add to Posted"
      footer={<button type="button" onClick={save} disabled={busy || !found.length} className={`${btn("primary", "lg")} w-full`}>
        {found.length ? `Add ${found.length} ${found.length === 1 ? "product" : "products"}` : "Add"}
      </button>}>
      <div className="space-y-3">
        <Segmented value={kind} onChange={setKind} options={[{ value: "reel", label: "Reel" }, { value: "story", label: "Story" }]} />
        <div>
          <label className={labelCls} htmlFor="post-day">Date</label>
          <input id="post-day" type="date" max={today} value={day || today} onChange={(e) => setDay(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls} htmlFor="post-codes">Caption or codes</label>
          <textarea id="post-codes" rows={4} dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder="26-0092 26-0211"
            className={`${inputCls} h-auto py-2.5 leading-relaxed`} />
        </div>
        {found.length > 0 && <div className="flex flex-wrap gap-2">{found.map((p) => <PhotoAndCode key={p._id} product={p} />)}</div>}
        {missing.length > 0 && <p className="text-[12.5px] font-semibold text-st-rejected">Not found: <span dir="ltr">{missing.join(", ")}</span></p>}
      </div>
    </Panel>
  );
}
