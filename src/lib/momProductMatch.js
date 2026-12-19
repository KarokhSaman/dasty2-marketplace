import { CATEGORY_CONFIG } from "@/lib/categories";

// Which live products fit a For Moms story, worked out here on the phone from
// the story's own words — no AI call, so it costs nothing.
//
// Each category has words a tip about it would use (Kurdish, some Arabic and
// English). A category scores 1 for each of those words in the story, and 2
// for its own name ("عارەبانە"); it needs 2 to count, so one passing word
// ("calm", "outside") doesn't bring in unrelated products. A product scores
// its category's points, plus a bit for each word of its title in the story.

const WORDS = {
  Stroller: ["عارەبانە", "عەرەبانە", "پیاسە", "دەرەوە", "دەرچوون", "بازاڕ", "پارک", "stroller", "عربة"],
  "Car Seat": ["ئۆتۆمبێل", "سەیارە", "سەفەر", "گەشت", "ڕێگا", "پشتێن", "car seat", "سيارة"],
  "Carry Cot": ["کاری کۆت", "هەڵگرتن", "تازە لەدایکبوو", "ساوا", "carry cot"],
  Crib: ["سیسەم", "خەو", "نوستن", "نووستن", "جێگا", "crib", "سرير"],
  Cradle: ["لانک", "خەو", "ڕاژاندن", "ژاندن", "هەژاندن", "cradle"],
  Bassinet: ["جێخەو", "خەو", "نوستن", "نووستن", "تازە لەدایکبوو", "ساوا", "bassinet"],
  "Breast Pump": ["شیردۆش", "شیر", "مەمک", "شیرپێدان", "شیردان", "pump", "حليب", "رضاعة"],
  Bouncer: ["جۆلانە", "ئارام", "گریان", "هەژاندن", "bouncer"],
  "High Chair": ["نانخواردن", "خواردن", "خۆراک", "ژەم", "high chair", "طعام"],
  "Baby Walker": ["ڕۆیشتن", "هەنگاو", "پێگرە", "ڕەوڕەوە", "ڕێکردن", "walker"],
  Toy: ["یاری", "گەشە", "فێربوون", "مێشک", "هەستەکان", "toy", "لعب"],
  Electronic: ["چاودێری", "مۆنیتەر", "کامێرا", "گەرمکەرەوە", "ئامێر", "پلەی گەرمی", "monitor", "جهاز"],
};

// Kurdish is typed with Arabic or Persian letters as often as Kurdish ones;
// fold them together so "جۆلانه" matches "جۆلانە".
export const fold = (s) =>
  (s ?? "")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةه]/g, "ە")
    .replace(/[‌‍ـ]/g, "")
    .replace(/\s+/g, " ");

const MIN_SCORE = 2;
const words = (list) => [...new Set(list.map(fold).filter((w) => w.length >= 3))];
const CATEGORY_WORDS = Object.fromEntries(
  CATEGORY_CONFIG.filter((c) => c.value !== "all" && c.value !== "Other").map((c) => {
    const names = words(Object.values(c.labels));
    return [c.value, { names, hints: words(WORDS[c.value] ?? []).filter((w) => !names.includes(w)) }];
  }),
);

// The categories the story talks about, most mentioned first: [{ value, score }].
export function storyCategories(text) {
  const t = fold(text);
  return Object.entries(CATEGORY_WORDS)
    .map(([value, { names, hints }]) => ({
      value,
      score: 2 * names.filter((w) => t.includes(w)).length + hints.filter((w) => t.includes(w)).length,
    }))
    .filter((c) => c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
}

// The products that fit, best first (newest first on a tie), at most `limit`.
export function matchProducts(products, text, limit = 8) {
  const t = fold(text);
  const cats = Object.fromEntries(storyCategories(text).map((c) => [c.value, c.score]));
  return products
    .map((p, i) => {
      const titleHits = fold(p.title).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && t.includes(w)).length;
      return { p, i, cat: cats[p.category] ?? 0, score: (cats[p.category] ?? 0) * 3 + titleHits };
    })
    // a fitting category, or a title word the tips name (e.g. a brand)
    .filter((x) => x.cat > 0 || x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);
}
