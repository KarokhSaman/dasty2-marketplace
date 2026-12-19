// "For Moms" info stories: a short series of story slides with tips for
// mothers (no product, no price), made from Admin → Stories. They share the
// Spotlight look — a deep wine, teal or navy gradient with the baby drawings
// faint in white and the headline in Noto Kufi on a red highlight — so the
// series sits with the How to buy / sell highlights.
//
// Slides: a cover (series badge, title, one-line intro), then the points as
// numbered white cards, a few per slide, and optionally a last slide: a
// true-or-false statement for Instagram's quiz sticker, a poll question, an
// invitation for the questions sticker, or a short recap to screenshot.

import {
  STORY_W as W, STORY_H as H, BRAND, INK, STORY_FONT,
  loadImage, loadStoryFonts, roundedRect,
} from "@/lib/storyImage";
import { SPOTLIGHT_COLOURS, SPOT_FONT, loadSpotFont } from "@/lib/spotlightImage";
import { CATEGORY_CONFIG } from "@/lib/categories";

export const INFO_STORY_COLOURS = SPOTLIGHT_COLOURS;
export const INFO_SERIES_NAME = "هەینیی دایکان";
const POINTS_PER_SLIDE = 4;

const SOFT = "rgba(255,255,255,0.88)";
const QUIET = "rgba(255,255,255,0.7)";

// Split `text` into lines no wider than `max` at the current font.
function wrap(ctx, text, max) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > max) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Wrap at `px`, shrinking until it fits in `maxLines`.
function fitWrap(ctx, font, text, px, max, maxLines, min = 40) {
  let f = px, lines;
  for (;;) {
    ctx.font = font(f);
    lines = wrap(ctx, text, max);
    if (lines.length <= maxLines || f <= min) return { f, lines };
    f -= 4;
  }
}

function drawBackground(ctx, colours, drawings) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, colours[0]); g.addColorStop(1, colours[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (!drawings.length) return;
  const size = 86, step = 150;
  const inks = drawings.map((d) => {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const t = c.getContext("2d");
    const k = Math.min(size / d.width, size / d.height);
    t.drawImage(d, (size - d.width * k) / 2, (size - d.height * k) / 2, d.width * k, d.height * k);
    t.globalCompositeOperation = "source-in"; t.fillStyle = "#ffffff"; t.fillRect(0, 0, size, size);
    return c;
  });
  let n = 0;
  for (let row = 0, y = -30; y < H; row++, y += step * 0.86) {
    for (let x = row % 2 ? -10 : -85; x < W; x += step, n++) {
      ctx.save(); ctx.globalAlpha = 0.09;
      ctx.translate(x + size / 2, y + size / 2); ctx.rotate((((n * 37) % 11) - 5) * 0.06);
      ctx.drawImage(inks[(n * 5 + row) % inks.length], -size / 2, -size / 2);
      ctx.restore();
    }
  }
}

// The series name as an outlined pill.
function drawBadge(ctx, { text, y, family }) {
  ctx.save();
  ctx.font = `900 40px ${family}`;
  const w = ctx.measureText(text).width + 80, h = 84;
  roundedRect(ctx, (W - w) / 2, y, w, h, h / 2);
  ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, W / 2, y + h / 2 + 4);
  ctx.restore();
}

function drawPageMark(ctx, { page, pages, pageFamily }) {
  if (pages < 2) return;
  ctx.save();
  const dot = 14, gap = 14, total = pages * dot + (pages - 1) * gap;
  // right to left, as the Kurdish reads
  for (let i = 0; i < pages; i++) {
    const x = W / 2 + total / 2 - dot / 2 - i * (dot + gap);
    ctx.beginPath(); ctx.arc(x, H - 92, dot / 2, 0, Math.PI * 2);
    ctx.fillStyle = i === page ? "#ffffff" : "rgba(255,255,255,0.35)"; ctx.fill();
  }
  ctx.fillStyle = QUIET; ctx.font = `700 30px ${pageFamily}`; ctx.direction = "ltr";
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  ctx.fillText("mndallan.com", W / 2, H - 130);
  ctx.restore();
}

function drawCover(ctx, { title, intro, series, family, pageFamily }) {
  const font = (px) => `900 ${px}px ${family}`;
  drawBadge(ctx, { text: series, y: 560, family });

  // the title: every line white, the last one on the red highlight
  const { f, lines } = fitWrap(ctx, font, title, 104, W - 220, 3, 64);
  const lh = f * 1.6;
  let y = 860 + (3 - lines.length) * lh * 0.35;
  ctx.save();
  ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => {
    ctx.font = font(f);
    if (i === lines.length - 1) {
      const w = ctx.measureText(line).width;
      roundedRect(ctx, W / 2 - w / 2 - 40, y - f * 1.08, w + 80, f * 1.55, 28);
      ctx.fillStyle = BRAND; ctx.fill();
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillText(line, W / 2, y);
    y += lh;
  });
  ctx.restore();

  if (intro) {
    ctx.save();
    const { f: fi, lines: il } = fitWrap(ctx, (px) => `600 ${px}px ${pageFamily}`, intro, 50, W - 240, 3, 36);
    ctx.fillStyle = SOFT; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    il.forEach((line, i) => ctx.fillText(line, W / 2, y + 40 + i * fi * 1.6));
    ctx.restore();
  }

  // "swipe on" hint with a small arrow pointing left (the next story)
  ctx.save();
  ctx.fillStyle = "#ffffff"; ctx.font = font(44); ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("بەردەوام بە بۆ خوێندنەوە", W / 2, 1640);
  ctx.strokeStyle = BRAND; ctx.lineWidth = 8; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(W / 2 + 14, 1700); ctx.lineTo(W / 2 - 6, 1720); ctx.lineTo(W / 2 + 14, 1740); ctx.stroke();
  ctx.restore();
}

function drawPoints(ctx, { title, points, start, family, pageFamily }) {
  // the title, small, at the top
  ctx.save();
  const { f, lines } = fitWrap(ctx, (px) => `900 ${px}px ${family}`, title, 60, W - 180, 2, 40);
  ctx.fillStyle = "#ffffff"; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 300 + i * f * 1.5));
  const top = 300 + (lines.length - 1) * f * 1.5 + 70;
  ctx.restore();

  // measure the cards, then centre them in the space between title and footer
  const cx = 64, cw = W - 128, pad = 48, num = 92;
  const textW = cw - pad * 2 - num - 28;
  const body = (px) => `600 ${px}px ${pageFamily}`;
  const gap = 40;
  const bottom = H - 220;
  // the largest text size at which all the cards fit above the footer
  let cards, total;
  for (let size = 56; ; size -= 4) {
    cards = points.map((p) => {
      const { f: fp, lines: pl } = fitWrap(ctx, body, p, size, textW, 4, 34);
      return { fp, pl, h: Math.max(num + pad * 1.2, pl.length * fp * 1.55 + pad * 1.4) };
    });
    total = cards.reduce((s, c) => s + c.h, 0) + gap * (cards.length - 1);
    if (total <= bottom - top || size <= 36) break;
  }
  let y = Math.max(top, top + (bottom - top - total) / 2);

  cards.forEach((c, i) => {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
    roundedRect(ctx, cx, y, cw, c.h, 36); ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.restore();

    // the number in a red circle on the right (RTL start)
    const nx = cx + cw - pad - num / 2, ny = y + c.h / 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(nx, ny, num / 2, 0, Math.PI * 2); ctx.fillStyle = BRAND; ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.font = `900 48px ${pageFamily}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "ltr";
    ctx.fillText(String(start + i + 1).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]), nx, ny + 3);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = INK; ctx.font = body(c.fp); ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    const lh = c.fp * 1.55, tx = nx - num / 2 - 28, ty = y + c.h / 2 - ((c.pl.length - 1) * lh) / 2;
    c.pl.forEach((line, k) => ctx.fillText(line, tx, ty + k * lh + 2));
    ctx.restore();
    y += c.h + gap;
  });
}

// A last slide for one of Instagram's stickers: an optional badge, the text,
// and an empty dashed space where the sticker goes.
function drawSticker(ctx, { badge, text, family }) {
  const font = (px) => `900 ${px}px ${family}`;
  if (badge) drawBadge(ctx, { text: badge, y: 360, family });
  ctx.save();
  const { f, lines } = fitWrap(ctx, font, text, 84, W - 200, 3, 52);
  ctx.fillStyle = "#ffffff"; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 600 + i * f * 1.6));
  ctx.restore();

  const sw = 820, sh = 520, sx = (W - sw) / 2, sy = 960;
  ctx.save();
  roundedRect(ctx, sx, sy, sw, sh, 48);
  ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill();
  ctx.setLineDash([22, 18]); ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 5; ctx.stroke();
  ctx.restore();
}

// A short recap of the most important points, to screenshot (viewers can't
// save a story, but they can screenshot it).
function drawRecap(ctx, { title, recap, family, pageFamily }) {
  drawBadge(ctx, { text: "کورتەی ئەمڕۆ", y: 300, family });
  ctx.save();
  const { f, lines } = fitWrap(ctx, (px) => `900 ${px}px ${family}`, title, 72, W - 200, 2, 48);
  ctx.fillStyle = "#ffffff"; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 560 + i * f * 1.5));
  let y = 560 + (lines.length - 1) * f * 1.5 + 100;
  ctx.restore();

  const cx = 64, cw = W - 128, h = 150, mark = 80;
  for (const r of recap) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
    roundedRect(ctx, cx, y, cw, h, 36); ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.restore();
    // a tick in a red circle on the right
    const mx = cx + cw - 48 - mark / 2, my = y + h / 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(mx, my, mark / 2, 0, Math.PI * 2); ctx.fillStyle = BRAND; ctx.fill();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(mx - 17, my + 1); ctx.lineTo(mx - 5, my + 13); ctx.lineTo(mx + 18, my - 12); ctx.stroke();
    ctx.restore();
    ctx.save();
    const { f: fr } = fitWrap(ctx, (px) => `700 ${px}px ${pageFamily}`, r, 54, cw - 48 * 2 - mark - 28, 1, 34);
    ctx.font = `700 ${fr}px ${pageFamily}`;
    ctx.fillStyle = INK; ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    ctx.fillText(r, mx - mark / 2 - 28, my + 2);
    ctx.restore();
    y += h + 36;
  }

  ctx.save();
  ctx.fillStyle = "#ffffff"; ctx.font = `900 46px ${family}`; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("سکرینشۆتی بکە، بیرت نەچێت", W / 2, Math.max(y + 90, 1560));
  ctx.restore();
}

// What each last slide says above its sticker.
const STICKER_BADGE = { quiz: "ڕاستە یان هەڵە؟", poll: null, ask: "پرسیارت هەیە؟" };

// Whether `last` has the text its slide needs.
export function hasLastSlide(last) {
  if (!last || last.kind === "none" || last.kind === "end") return false;
  if (last.kind === "save") return (last.recap ?? []).some((r) => r.trim());
  return !!last.text?.trim();
}

/**
 * Draw a For Moms info story and return its slides as PNG blobs.
 *
 * @param {object} p
 * @param {string}   p.title     headline, e.g. "What to pack in your hospital bag"
 * @param {string}   [p.intro]   one short line under the title on the cover
 * @param {string[]} p.points    the tips, one per card
 * @param {object}   [p.last]    the last slide: { kind: "quiz" | "poll" | "ask" | "save" | "none",
 *                               text (the quiz statement, poll question or ask line), recap (for "save") }
 * @param {number}   [p.colour]  0 wine, 1 teal, 2 navy
 * @param {string}   [p.series]  the series badge (default "هەینیی دایکان")
 * @param {number}   [p.extraPages] slides that follow these (e.g. the end card), counted in the page dots
 * @returns {Promise<Blob[]>}
 */
export async function buildInfoStorySlides({ title, intro, points = [], last = { kind: "none" }, colour = 0, series = INFO_SERIES_NAME, extraPages = 0 }) {
  const drawingUrls = CATEGORY_CONFIG.filter((c) => c.value !== "all").map((c) => c.img);
  const [storyOk, spotOk, ...drawingImgs] = await Promise.all([
    loadStoryFonts(),
    loadSpotFont(),
    ...drawingUrls.map((u) => loadImage(u, { cors: true })),
  ]);
  const page = getComputedStyle(document.body).fontFamily || "sans-serif";
  const pageFamily = storyOk ? `"${STORY_FONT}", ${page}` : page;
  const family = spotOk ? `"${SPOT_FONT}", ${pageFamily}` : pageFamily;
  const colours = INFO_STORY_COLOURS[((colour % INFO_STORY_COLOURS.length) + INFO_STORY_COLOURS.length) % INFO_STORY_COLOURS.length];

  const clean = points.map((p) => String(p).trim()).filter(Boolean);
  // as few slides as fit POINTS_PER_SLIDE each, with the points shared evenly (6 → 3 + 3)
  const chunks = [];
  const nSlides = Math.ceil(clean.length / POINTS_PER_SLIDE);
  for (let i = 0, at = 0; i < nSlides; i++) {
    const take = Math.ceil((clean.length - at) / (nSlides - i));
    chunks.push({ pts: clean.slice(at, at + take), start: at });
    at += take;
  }
  const slides = [
    { kind: "cover" },
    ...chunks.map((c) => ({ kind: "points", ...c })),
    ...(hasLastSlide(last) ? [{ kind: "last" }] : []),
  ];

  const toBlob = (canvas) => new Promise((resolve, reject) => {
    try { canvas.toBlob(resolve, "image/png"); } catch (err) { reject(err); }
  });

  const render = (s, i, drawings) => {
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    drawBackground(ctx, colours, drawings);
    if (s.kind === "cover") drawCover(ctx, { title, intro, series, family, pageFamily });
    else if (s.kind === "points") drawPoints(ctx, { title, points: s.pts, start: s.start, family, pageFamily });
    else if (last.kind === "save") drawRecap(ctx, { title, recap: last.recap.map((r) => r.trim()).filter(Boolean), family, pageFamily });
    else drawSticker(ctx, { badge: STICKER_BADGE[last.kind], text: last.text.trim(), family });
    drawPageMark(ctx, { page: i, pages: slides.length + extraPages, pageFamily });
    return canvas;
  };

  const drawings = drawingImgs.filter(Boolean);
  const out = [];
  for (let i = 0; i < slides.length; i++) {
    try {
      out.push(await toBlob(render(slides[i], i, drawings)));
    } catch {
      // a drawing without CORS made the canvas unexportable: draw it without
      out.push(await toBlob(render(slides[i], i, [])));
    }
  }
  return out.filter(Boolean);
}
