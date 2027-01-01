import { ConvexError } from "convex/values";

// The longest text each field may hold. The forms stop at the same lengths, so
// only a call that skips the website ever reaches the errors below. Without a
// limit, a few huge rows could stop the admin pages from loading.
export const TEXT_LIMITS = {
  title: 100,
  description: 2_000,
  brand: 60,
  name: 60,
  city: 60,
  address: 200,
  email: 254,
} as const;

// The most a seller can say they paid for an item, in IQD: 9 digits, as in the form.
export const MAX_BOUGHT_FOR = 999_999_999;

// Per seller: new listings in 24 hours, and listings waiting for review.
export const MAX_POSTS_PER_DAY = 40;
export const MAX_PENDING = 50;

// A title or name as one line. Line breaks would let a seller add lines of their
// own to the WhatsApp messages it is put in; the other characters removed here
// can reverse the order in which the rest of the text is shown.
export const oneLine = (text: string) =>
  text.replace(/[\u202A-\u202E\u2066-\u2069]/g, "").replace(/[\s\p{Cc}]+/gu, " ").trim();

export function checkTextLengths(fields: Partial<Record<keyof typeof TEXT_LIMITS, string>>) {
  for (const key of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
    if ((fields[key]?.length ?? 0) > TEXT_LIMITS[key]) {
      throw new ConvexError(`The ${key} is too long (at most ${TEXT_LIMITS[key]} characters)`);
    }
  }
}
