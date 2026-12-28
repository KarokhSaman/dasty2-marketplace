import { useEffect, useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { buildInfoStorySlides, hasLastSlide, INFO_STORY_COLOURS } from "@/lib/infoStoryImage";
import { shareStoryFiles } from "@/lib/storyImage";
import { fold, matchProducts } from "@/lib/momProductMatch";
import { useCounted } from "@/components/admin/posted";
import { Card, PageHeader, SearchBox, Segmented, Switch, btn, inputCls, labelCls, useCopy, useToast, IconCheck, IconCopy, IconRotate, IconTrash, tip } from "@/components/admin/ui";

// Admin → Stories → For Moms: the weekly "هەینیی دایکان" info story. Claude
// suggests topics (searching the web), the admin picks one (or Refresh for
// new ones), Claude writes the slides' text, the admin can change it, and the
// slides are drawn here on the phone to save and post.

const COLOURS = [
  { value: 0, label: "Wine" },
  { value: 1, label: "Teal" },
  { value: 2, label: "Navy" },
];
// The last slide: the reels' end card by default; the sticker kinds' text is
// written at once too, so switching is free.
const END_LINE = "هەموو هەینییەک لەگەڵتانین";
const LAST_SLIDES = [
  { value: "end", label: "End card" },
  { value: "quiz", label: "Quiz" },
  { value: "poll", label: "Poll" },
  { value: "ask", label: "Ask us" },
  { value: "save", label: "Recap" },
  { value: "none", label: "None" },
];
const TRUE_FALSE = [
  { value: true, label: "True · ڕاستە" },
  { value: false, label: "False · هەڵە" },
];
const SAVED_KEY = "mndallan-mom-suggestions";
// product slides after the tips: few, so it stays an info story
const MAX_PRODUCTS = 3;

const errorText = (err, fallback) => (err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback);

function Spinner() {
  return <span className="w-4 h-4 shrink-0 border-2 border-current/30 border-t-current rounded-full animate-spin" />;
}

const emptyDraft = { topic: "", title: "", intro: "", points: "", lastSlide: "end", question: "", quizStatement: "", quizTrue: true, ask: "", recap: "", endLine: END_LINE, colour: 0 };

// A saved story (or a freshly written one) as the edit form's fields.
const toDraft = (s, extra) => ({
  ...emptyDraft,
  topic: s.topic ?? "",
  title: s.title,
  intro: s.intro,
  points: s.points.join("\n"),
  lastSlide: s.lastSlide ?? (s.quiz ? "quiz" : s.question ? "poll" : "none"),
  question: s.question ?? "",
  quizStatement: s.quiz?.statement ?? "",
  quizTrue: s.quiz?.isTrue ?? true,
  ask: s.ask ?? "",
  recap: (s.recap ?? []).join("\n"),
  endLine: s.endLine || END_LINE,
  ...extra,
});

const lines = (text) => text.split("\n").map((p) => p.trim()).filter(Boolean);

// The last slide as the drawing code wants it.
const lastOf = (d) => ({
  kind: d.lastSlide,
  text: d.lastSlide === "quiz" ? d.quizStatement : d.lastSlide === "poll" ? d.question : d.ask,
  recap: lines(d.recap),
});

export default function MomStories({ products = [], Row, productLink, makeProductStory }) {
  const toast = useToast();
  const copy = useCopy();
  const suggest = useAction(api.momStoriesAi.suggestTopics);
  const write = useAction(api.momStoriesAi.writeStory);
  const save = useMutation(api.momStories.save);
  const remove = useMutation(api.momStories.remove);
  const recent = useQuery(api.momStories.recent);

  // the last suggestions are kept on this phone so leaving the page doesn't cost a new search
  const [suggestions, setSuggestions] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "null"); } catch { return null; }
  });
  const [seen, setSeen] = useState([]);
  const [loading, setLoading] = useState(false);
  const [writing, setWriting] = useState(null);
  const [ownTopic, setOwnTopic] = useState("");
  const [draft, setDraft] = useState(null);
  const [slides, setSlides] = useState(null);
  const [making, setMaking] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // products to add after the tips
  const [chosen, setChosen] = useState([]);
  const [find, setFind] = useState("");
  const [withPrice, setWithPrice] = useState(false);
  const [copiedIds, setCopiedIds] = useState([]);
  const counted = useCounted();

  // Products that fit the story, matched on its words here on the phone (free).
  const storyText = draft ? [draft.topic, draft.title, draft.intro, draft.points].join("\n") : "";
  const matches = useMemo(() => (storyText ? matchProducts(products, storyText) : []), [products, storyText]);
  const found = useMemo(() => {
    const q = fold(find.trim());
    if (!q) return [];
    return products.filter((p) => fold(p.title).includes(q) || (p.seq ?? "").includes(q)).slice(0, 8);
  }, [products, find]);
  const chosenProducts = chosen.map((id) => products.find((p) => p._id === id)).filter(Boolean);
  const toggleProduct = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  // a new draft starts with no products ticked
  const openDraft = (d) => { setChosen([]); setFind(""); setDraft(d); };

  // this week's story: one made since Saturday (the day after last Friday)
  const weekStart = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return d.getTime(); })();
  const thisWeek = recent?.find((r) => r._creationTime >= weekStart);

  useEffect(() => {
    try {
      if (suggestions) localStorage.setItem(SAVED_KEY, JSON.stringify(suggestions));
    } catch { /* private mode: fine without */ }
  }, [suggestions]);
  useEffect(() => () => slides?.forEach((s) => URL.revokeObjectURL(s.url)), [slides]);

  async function getSuggestions() {
    setLoading(true);
    try {
      const avoid = [...seen, ...(suggestions ?? []).map((s) => s.topic)];
      const next = await suggest({ avoid });
      setSeen(avoid);
      setSuggestions(next);
    } catch (err) {
      toast(errorText(err, "Could not get suggestions"), "error");
    } finally {
      setLoading(false);
    }
  }

  async function writeFor(topic) {
    setWriting(topic);
    try {
      const s = await write({ topic });
      openDraft(toDraft({ ...s, topic, lastSlide: "end" }, { colour: ((recent?.[0]?.colour ?? -1) + 1) % COLOURS.length }));
      window.scrollTo(0, 0);
    } catch (err) {
      toast(errorText(err, "Could not write the story"), "error");
    } finally {
      setWriting(null);
    }
  }

  const points = (d) => lines(d.points);

  async function makeSlides() {
    const pts = points(draft);
    if (!draft.title.trim() || !pts.length) { toast("Add a title and at least one point", "error"); return; }
    setMaking(true);
    try {
      const end = draft.lastSlide === "end";
      const blobs = (await buildInfoStorySlides({ title: draft.title, intro: draft.intro, points: pts, last: lastOf(draft), colour: draft.colour, extraPages: end ? 1 : 0 })).map((blob) => ({ blob }));
      // the ticked products, in the usual product story design, after the tips
      // and before the closing slide (a sticker slide, or the end card below)
      const closing = hasLastSlide(lastOf(draft)) ? blobs.splice(-1) : [];
      for (const [i, p] of chosenProducts.entries()) {
        const blob = await makeProductStory(p, i, !withPrice);
        if (blob) blobs.push({ blob, product: p });
      }
      blobs.push(...closing);
      if (end) {
        // the reels' end card, drawn by the reel code (loaded only when needed)
        const { buildEndCardImage } = await import("@/lib/reelVideo");
        blobs.push({ blob: await buildEndCardImage(draft.endLine.trim() || END_LINE) });
      }
      const day = new Date().toISOString().slice(0, 10);
      const made = blobs.map(({ blob, product }, i) => {
        const file = new File([blob], `mndallan-moms-${day}-${i + 1}.png`, { type: "image/png" });
        return { file, url: URL.createObjectURL(file), product };
      });
      setCopiedIds([]);
      counted.reset();
      if (!draft.savedId) {
        const id = await save({
          topic: draft.topic || draft.title, title: draft.title, intro: draft.intro, points: pts, colour: draft.colour,
          lastSlide: draft.lastSlide, question: draft.question, quiz: { statement: draft.quizStatement, isTrue: draft.quizTrue },
          ask: draft.ask, recap: lines(draft.recap), endLine: draft.endLine,
        });
        setDraft((d) => ({ ...d, savedId: id }));
      }
      setSlides(made);
      window.scrollTo(0, 0);
    } catch (err) {
      console.error(err);
      toast(errorText(err, "Could not make the slides"), "error");
    } finally {
      setMaking(false);
    }
  }

  async function saveAll() {
    const result = await shareStoryFiles(slides.map((s) => s.file));
    if (result === "downloaded") toast(`${slides.length} downloaded`);
    else if (result === "failed") toast("Could not save the slides", "error");
    // the products among them were in a story too
    if (result === "shared" || result === "downloaded") await counted.count("story", slides.flatMap((s) => (s.product ? [s.product._id] : [])));
  }

  // ── The made slides ──
  if (slides) {
    return (
      <div className="max-w-[760px]">
        <PageHeader title={`${slides.length} slides ready`} sub={draft?.title}
          actions={<button type="button" onClick={() => setSlides(null)} className={btn("ghost")}>Back</button>} />
        <p className="rounded-2xl bg-adm-sunk px-3.5 py-3 text-[12.5px] text-adm-soft leading-relaxed mb-3">
          1. Save all to Photos. 2. In Instagram, add a story and pick them in order.
          {hasLastSlide(lastOf(draft)) && draft.lastSlide === "quiz" && <> 3. On the last one, add a <b>Quiz</b> sticker on the dashed space: question <b dir="rtl">ڕاستە یان هەڵە؟</b>, answers <b dir="rtl">ڕاستە</b> and <b dir="rtl">هەڵە</b>, and mark <b dir="rtl">{draft.quizTrue ? "ڕاستە" : "هەڵە"}</b> as correct.</>}
          {hasLastSlide(lastOf(draft)) && draft.lastSlide === "poll" && <> 3. On the last one, add a <b>Poll</b> sticker on the dashed space.</>}
          {hasLastSlide(lastOf(draft)) && draft.lastSlide === "ask" && <> 3. On the last one, add a <b>Questions</b> sticker on the dashed space. Answers you get are ideas for next Fridays.</>}
          {slides.some((s) => s.product) && <> On each product slide, add a <b>Link</b> sticker with the link copied below it.</>}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-24">
          {slides.map((s, i) => (
            <div key={s.url} className="rounded-2xl border border-adm-line bg-adm-surface p-1.5">
              <img src={s.url} alt={`Slide ${i + 1}`} className="w-full aspect-[9/16] rounded-xl object-cover bg-adm-sunk" />
              {s.product && (() => {
                const copied = copiedIds.includes(s.product._id);
                return (
                  <button type="button" className={`${btn(copied ? "approve" : "outline", "sm")} w-full mt-1.5`} {...tip(copied ? "Link copied" : "Copy link")}
                    onClick={async () => { await copy(productLink(s.product), `Link for #${s.product.seq} copied`); setCopiedIds((c) => [...c, s.product._id]); }}>
                    {copied ? <IconCheck className="w-3.5 h-3.5" /> : <IconCopy className="w-3.5 h-3.5" />}
                  </button>
                );
              })()}
            </div>
          ))}
        </div>
        <div className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] lg:bottom-0 lg:start-[232px] z-20 bg-adm-bg/95 backdrop-blur border-t border-adm-line px-4 lg:px-8 py-3">
          <div className="max-w-[760px]">
            {counted.row}
            <button type="button" onClick={saveAll} className={`${btn("primary", "lg")} w-full`}>
              Save all {slides.length} to Photos
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Editing the text ──
  if (draft) {
    const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value, savedId: undefined }));
    return (
      <div className="max-w-[760px] mb-32">
        <PageHeader title="Check the text"
          actions={<button type="button" onClick={() => setDraft(null)} className={btn("ghost")}>Back</button>} />
        <Card className="p-3.5 space-y-3">
          <div>
            <label className={labelCls} htmlFor="ms-title">Title</label>
            <input id="ms-title" dir="rtl" lang="ckb" className={inputCls} value={draft.title} onChange={set("title")} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ms-intro">Line under the title</label>
            <input id="ms-intro" dir="rtl" lang="ckb" className={inputCls} value={draft.intro} onChange={set("intro")} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ms-points">Tips · one per line</label>
            <textarea id="ms-points" dir="rtl" lang="ckb" rows={8} className={`${inputCls} h-auto py-2.5 leading-relaxed`} value={draft.points} onChange={set("points")} />
          </div>
          <div>
            <span className={labelCls}>Last slide</span>
            <Segmented options={LAST_SLIDES} value={draft.lastSlide} onChange={(lastSlide) => setDraft((d) => ({ ...d, lastSlide, savedId: undefined }))} size="sm" className="mb-2" />
            {draft.lastSlide === "end" && (
              <>
                <label className={labelCls} htmlFor="ms-end">Line on the end card · as on the reels</label>
                <input id="ms-end" dir="rtl" lang="ckb" className={inputCls} value={draft.endLine} onChange={set("endLine")} />
              </>
            )}
            {draft.lastSlide === "quiz" && (
              <>
                <label className={labelCls} htmlFor="ms-quiz">True or false statement · for the Quiz sticker</label>
                <input id="ms-quiz" dir="rtl" lang="ckb" className={`${inputCls} mb-2`} value={draft.quizStatement} onChange={set("quizStatement")} />
                <Segmented options={TRUE_FALSE} value={draft.quizTrue} onChange={(quizTrue) => setDraft((d) => ({ ...d, quizTrue, savedId: undefined }))} size="sm" />
              </>
            )}
            {draft.lastSlide === "poll" && (
              <>
                <label className={labelCls} htmlFor="ms-q">Poll question · for the Poll sticker</label>
                <input id="ms-q" dir="rtl" lang="ckb" className={inputCls} value={draft.question} onChange={set("question")} />
              </>
            )}
            {draft.lastSlide === "ask" && (
              <>
                <label className={labelCls} htmlFor="ms-ask">Invitation · for the Questions sticker</label>
                <input id="ms-ask" dir="rtl" lang="ckb" className={inputCls} value={draft.ask} onChange={set("ask")} />
              </>
            )}
            {draft.lastSlide === "save" && (
              <>
                <label className={labelCls} htmlFor="ms-recap">The 3 main points, short · one per line</label>
                <textarea id="ms-recap" dir="rtl" lang="ckb" rows={3} className={`${inputCls} h-auto py-2.5 leading-relaxed`} value={draft.recap} onChange={set("recap")} />
              </>
            )}
          </div>
          <div>
            <span className={labelCls}>Colour</span>
            <div className="flex gap-2 mb-2">
              {INFO_STORY_COLOURS.map((c, i) => (
                <span key={i} className="flex-1 h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${c[0]}, ${c[1]})` }} />
              ))}
            </div>
            <Segmented options={COLOURS} value={draft.colour} onChange={(colour) => setDraft((d) => ({ ...d, colour }))} />
          </div>
        </Card>

        <Card className="p-3.5 mt-3">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[14px] font-bold text-adm-ink">Products after the tips</span>
            <span className="text-[12px] font-semibold text-adm-fade">{chosen.length}/{MAX_PRODUCTS}</span>
          </div>
          <p className="text-[12px] text-adm-soft mb-3">
            {matches.length ? "These fit the tips' words. Tick up to 3, or none." : "Nothing on the site fits these tips. Search below, or post without products."}
          </p>
          {[...chosenProducts.filter((p) => !matches.includes(p)), ...matches].map((p) => (
            <Row key={p._id} product={p} picked={chosen.includes(p._id)} onToggle={() => toggleProduct(p._id)}
              disabled={!chosen.includes(p._id) && chosen.length >= MAX_PRODUCTS} />
          ))}
          <div className="mt-3">
            <SearchBox value={find} onChange={setFind} placeholder="Find another product by name or code" />
          </div>
          {find.trim() && (
            <div className="mt-2">
              {found.length ? found.filter((p) => !matches.includes(p) && !chosen.includes(p._id)).map((p) => (
                <Row key={p._id} product={p} picked={false} onToggle={() => toggleProduct(p._id)} disabled={chosen.length >= MAX_PRODUCTS} />
              )) : <p className="text-[12px] text-adm-fade px-1">No product found</p>}
            </div>
          )}
          {chosen.length > 0 && (
            <label className="flex items-center justify-between gap-2 mt-3 text-[13px] font-semibold text-adm-ink">
              Price on product slides
              <Switch checked={withPrice} onChange={setWithPrice} label="Price on product slides" />
            </label>
          )}
        </Card>
        <div className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] lg:bottom-0 lg:start-[232px] z-20 bg-adm-bg/95 backdrop-blur border-t border-adm-line px-4 lg:px-8 py-3">
          <button type="button" onClick={makeSlides} disabled={making} className={`${btn("primary", "lg")} w-full max-w-[760px]`}>
            {making ? <><Spinner /> Making…</> : `Make ${1 + Math.ceil(points(draft).length / 4) + chosenProducts.length + (hasLastSlide(lastOf(draft)) || draft.lastSlide === "end" ? 1 : 0)} slides`}
          </button>
        </div>
      </div>
    );
  }

  // ── Picking a topic ──
  const busy = loading || !!writing;
  return (
    <div className="max-w-[760px] mb-24">
      <Card className="p-3.5 mb-3">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-[14px] font-bold text-adm-ink">This Friday</span>
          {thisWeek ? (
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11.5px] font-bold text-st-approved bg-st-approved-bg">
              <IconCheck className="w-3 h-3" /> Made
            </span>
          ) : (
            <span className="inline-flex items-center h-6 px-2.5 rounded-full text-[11.5px] font-bold text-st-pending bg-st-pending-bg">Not made yet</span>
          )}
        </div>
        {thisWeek && <p dir="rtl" lang="ckb" className="text-[13px] font-semibold text-adm-soft truncate mb-3">{thisWeek.title}</p>}
        <button type="button" onClick={getSuggestions} disabled={busy} className={`${btn(suggestions ? "outline" : "primary", "lg")} w-full`}>
          {loading ? <Spinner /> : <IconRotate className="w-4 h-4" />} {loading ? "Searching…" : suggestions ? "New suggestions" : "Suggest topics"}
        </button>
        <p className="text-[11.5px] text-adm-fade mt-2 text-center">
          {loading ? "Claude is searching the web, about a minute" : "Claude finds timely topics on the web · tap one to write it"}
        </p>
      </Card>

      {suggestions?.map((s) => (
        <button key={s.topic} type="button" onClick={() => writeFor(s.topic)} disabled={busy}
          className="w-full text-start rounded-2xl border border-adm-line bg-adm-surface p-3 mb-2 hover:border-adm-fade disabled:opacity-50">
          <span dir="rtl" lang="ckb" className="flex items-center gap-2 text-[14.5px] font-bold text-adm-ink">
            {writing === s.topic && <Spinner />}{s.topic}
          </span>
          {s.why && <span dir="rtl" lang="ckb" className="block text-[12.5px] text-adm-soft mt-1 leading-relaxed">{s.why}</span>}
        </button>
      ))}

      <Card className="p-3 mt-3">
        <label className={labelCls} htmlFor="ms-own">Or your own topic</label>
        <div className="flex gap-2">
          <input id="ms-own" dir="rtl" lang="ckb" className={inputCls} value={ownTopic} onChange={(e) => setOwnTopic(e.target.value)} placeholder="بۆ نموونە: خەوی منداڵ لە زستاندا" />
          <button type="button" onClick={() => writeFor(ownTopic.trim())} disabled={busy || !ownTopic.trim()} className={btn("primary")}>
            {writing && writing === ownTopic.trim() ? <Spinner /> : "Write"}
          </button>
        </div>
        <button type="button" onClick={() => openDraft({ ...emptyDraft })} className={`${btn("ghost", "sm")} mt-2`}>Write it all myself</button>
      </Card>

      {recent?.length > 0 && (
        <>
          <h3 className="text-[12.5px] font-bold text-adm-fade mt-5 mb-2">Made before</h3>
          {(showAll ? recent : recent.slice(0, 5)).map((r) => (
            <div key={r._id} className="flex items-center gap-2 rounded-2xl border border-adm-line bg-adm-surface p-2.5 mb-2">
              <span className="w-3 h-8 rounded-full shrink-0" style={{ background: INFO_STORY_COLOURS[r.colour]?.[0] }} />
              <button type="button" className="flex-1 min-w-0 text-start" disabled={busy}
                onClick={() => openDraft(toDraft(r, { colour: r.colour, savedId: r._id }))}>
                <span dir="rtl" lang="ckb" className="block text-[13.5px] font-semibold truncate">{r.title}</span>
                <span className="block text-[11.5px] text-adm-fade">{new Date(r._creationTime).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {r.madeBy}</span>
              </button>
              <button type="button" aria-label="Delete" onClick={() => { if (window.confirm("Delete this story from the list?")) remove({ id: r._id }); }} className={`${btn("ghost", "sm")} text-adm-fade`}>
                <IconTrash className="w-4 h-4" />
              </button>
            </div>
          ))}
          {!showAll && recent.length > 5 && (
            <button type="button" onClick={() => setShowAll(true)} className={`${btn("ghost", "sm")} w-full`}>Show all {recent.length}</button>
          )}
        </>
      )}
    </div>
  );
}
