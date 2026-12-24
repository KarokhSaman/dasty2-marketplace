import { ConvexError } from "convex/values";

// The longest text each field may hold. The forms stop at the same lengths, so
// only a call that skips the website ever reaches the errors below. Without a
// limit, a few huge rows could stop the admin pages from loading.
export const TEXT_LIMITS = {
  title: 100,
  description: 2_000,
  brand: 60,
  notes: 500,
  name: 60,
  city: 60,
  address: 200,
  email: 254,
} as const;

// Per seller: new listings in 24 hours, and listings waiting for review.
export const MAX_POSTS_PER_DAY = 40;
export const MAX_PENDING = 50;

export function checkTextLengths(fields: Partial<Record<keyof typeof TEXT_LIMITS, string>>) {
  for (const key of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
    if ((fields[key]?.length ?? 0) > TEXT_LIMITS[key]) {
      throw new ConvexError(`The ${key} is too long (at most ${TEXT_LIMITS[key]} characters)`);
    }
  }
}
