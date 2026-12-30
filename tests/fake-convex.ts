// A small stand-in for Convex: an in-memory database, the logged-in user and the
// clock. Import it first, since it also sets the environment.
Object.assign(process.env, {
  R2_PUBLIC_URL: "https://assets.mndallan.com",
  CONVEX_CLOUD_URL: "https://x.convex.cloud",
  R2_BUCKET: "bucket",
  R2_ENDPOINT: "https://x.r2.cloudflarestorage.com",
  R2_ACCESS_KEY_ID: "test",
  R2_SECRET_ACCESS_KEY: "test",
});

// The tests change these: the database, the clock, and who is logged in (`me` is a
// user id; `token`, when set, is the whole login instead).
export const fake: { db: any; now: number; me: string; token: any } = {
  db: {},
  now: Date.parse("2026-12-24T12:00:00Z"),
  me: "s1",
  token: undefined,
};

export const RealDate = Date;
(globalThis as any).Date = class extends RealDate {
  constructor(...a: any[]) {
    if (a.length) super(...(a as [any]));
    else super(fake.now);
  }
  static now() {
    return fake.now;
  }
};

// An empty shop with two sellers (s1, s2) and an admin (ad), with s1 logged in.
export const reset = () => {
  fake.db = {
    products: [],
    notifications: [],
    adminLogs: [],
    counters: [],
    offers: [],
    stores: [],
    endedSessions: [],
    pixelenceOtp: [],
    otpSends: [],
    productStats: [],
    buyerLeads: [],
    instagramPosts: [],
    users: [
      { _id: "s1", role: "seller", isActive: true, name: "Sara", phone: "+9647501111111", city: "Erbil", address: "a" },
      { _id: "s2", role: "seller", isActive: true, name: "Two", phone: "+9647502222222" },
      { _id: "ad", role: "admin", isActive: true, name: "Boss", phone: "+9647503333333" },
    ],
  };
  fake.me = "s1";
};

// The stored row itself, for looking at it or changing it directly.
export const find = (id: any) =>
  Object.values(fake.db)
    .flat()
    .find((r: any) => r._id === id) as any;

// Indexes that sort by something other than the creation time.
const SORTED_BY: Record<string, string> = { by_createdAt: "createdAt", by_productId_and_createdAt: "createdAt", by_status_and_dateSold: "dateSold", by_kind_and_day: "day" };

const query = (table: string) => {
  let rows = [...fake.db[table]].sort((a, b) => a._creationTime - b._creationTime);
  const q: any = {
    withIndex(name: string, range?: any) {
      const keep = (test: (r: any) => boolean) => {
        rows = rows.filter(test);
        return r;
      };
      const r: any = {
        eq: (k: string, v: any) => keep((x) => x[k] === v),
        gt: (k: string, v: any) => keep((x) => x[k] > v),
        lt: (k: string, v: any) => keep((x) => x[k] < v),
        gte: (k: string, v: any) => keep((x) => x[k] >= v),
        lte: (k: string, v: any) => keep((x) => x[k] <= v),
      };
      range?.(r);
      const by = SORTED_BY[name];
      if (by) rows.sort((a, b) => (a[by] < b[by] ? -1 : a[by] > b[by] ? 1 : 0));
      return q;
    },
    order(direction: string) {
      if (direction === "desc") rows.reverse();
      return q;
    },
    filter(f: any) {
      rows = rows.filter(f({ eq: (a: any, b: any) => (r: any) => a(r) === b, field: (k: string) => (r: any) => r[k] }));
      return q;
    },
    take: async (k: number) => rows.slice(0, k),
    collect: async () => rows,
    first: async () => rows[0] ?? null,
    unique: async () => rows[0] ?? null,
    paginate: async ({ numItems, cursor }: any) => {
      const start = +(cursor ?? 0);
      return {
        page: rows.slice(start, start + numItems),
        isDone: start + numItems >= rows.length,
        continueCursor: String(start + numItems),
      };
    },
  };
  return q;
};

let count = 0;
export const ctx: any = {
  auth: {
    getUserIdentity: async () => (fake.token !== undefined ? fake.token : fake.me ? { subject: fake.me } : null),
  },
  db: {
    query,
    normalizeId: (_: string, id: string) => id,
    // A copy, as in Convex: a later patch must not change what was read.
    get: async (id: any) => {
      const row = find(id);
      return row ? structuredClone(row) : null;
    },
    insert: async (table: string, doc: any) => {
      count++;
      const row = { ...doc, _id: table + count, _creationTime: fake.now + count / 1e6 };
      fake.db[table].push(row);
      return row._id;
    },
    patch: async (id: any, fields: any) => {
      Object.assign(find(id), fields);
    },
    delete: async (id: any) => {
      for (const t in fake.db) fake.db[t] = fake.db[t].filter((r: any) => r._id !== id);
    },
  },
};

// Calls a Convex function: { v: its result } or { e: its error }.
export const call = async (fn: any, args: any = {}): Promise<{ v?: any; e?: any }> => {
  try {
    return { v: await fn.handler(ctx, args) };
  } catch (e: any) {
    return { e: e.data?.code ?? e.data ?? e.message };
  }
};

let checks = 0;
let failed = 0;
export const ok = (name: string, passed: any) => {
  checks++;
  if (passed) return;
  failed++;
  console.log("FAILED", name);
};
export const run = (tests: () => Promise<void>) =>
  tests().then(
    () => {
      console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
      process.exitCode = failed || !checks ? 1 : 0;
    },
    (e) => {
      console.error(e);
      process.exitCode = 1;
    },
  );

export const ASSETS = "https://assets.mndallan.com/";
export const photos = [1, 2].map((i) => `${ASSETS}0000000${i}-1111-4111-8111-111111111111`);
// A valid listing form, with changes.
export const listing = (changes: any = {}) => ({
  title: "Stroller",
  description: "ok",
  category: "strollers",
  condition: "used",
  price: 50000,
  photos,
  ...changes,
});
export const letters = (n: number) => "ک".repeat(n);
