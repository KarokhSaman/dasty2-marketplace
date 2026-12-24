// Text lengths, posting limits, the notification bell and the admin log pages.
import { fake, reset, call, ok, run, photos, listing, letters } from "./fake-convex";
import * as P from "../convex/products";
import * as U from "../convex/users";
import * as N from "../convex/notifications";
import * as A from "../convex/adminLogs";
import { ACTIONS, actionInfo, actionLabel } from "../src/components/admin/logActions";

run(async () => {
  reset();
  const first = await call(P.add, listing());
  ok("normal post works " + first.e, first.v);
  for (const [k, m] of [
    ["title", 100],
    ["description", 2000],
    ["brand", 60],
  ] as any) {
    ok(k + " at limit", (await call(P.add, listing({ [k]: letters(m) }))).v);
    const r = await call(P.add, listing({ [k]: letters(m + 1) }));
    ok(k + " over add", /too long/.test(r.e));
    if (k !== "notes") {
      ok(
        k + " over edit",
        /too long/.test((await call(P.sellerUpdate, { id: first.v, ...listing({ [k]: letters(m + 1) }) })).e),
      );
      fake.me = "ad";
      const { photos: _, ...d } = listing();
      ok(
        k + " over admin",
        /too long/.test((await call(P.adminUpdateDetails, { id: first.v, ...d, [k]: letters(m + 1) })).e),
      );
      ok(
        k + " admin at limit",
        (await call(P.adminUpdateDetails, { id: first.v, ...d, [k]: letters(m) })).e === undefined,
      );
      fake.me = "s1";
    }
  }
  const rows = JSON.stringify(fake.db);
  await call(P.add, listing({ title: letters(1e6) }));
  ok("refused post writes nothing", JSON.stringify(fake.db) === rows);
  reset();
  for (const f of [U.updateProfile, U.completeSellerProfile] as any[])
    for (const [k, m] of [
      ["name", 60],
      ["city", 60],
      ["address", 200],
      ["email", 254],
    ] as any) {
      if (k === "email" && f === U.updateProfile) continue;
      const b = { name: "A", city: "Erbil", address: "x" };
      ok("profile " + k + " at limit", (await call(f, { ...b, [k]: letters(m) })).e === undefined);
      ok("profile " + k + " over", /too long/.test((await call(f, { ...b, [k]: letters(m + 1) })).e));
    }
  reset();
  for (let i = 0; i < 40; i++) {
    const r = await call(P.add, listing());
    if (!r.v) ok("post " + i + r.e, false);
  }
  ok("41st same day", (await call(P.add, listing())).e === "TOO_MANY_TODAY");
  fake.me = "s2";
  ok("other seller unaffected", (await call(P.add, listing())).v);
  fake.me = "s1";
  ok(
    "edit still works at the cap",
    (await call(P.sellerUpdate, { id: fake.db.products[0]._id, ...listing() })).e === undefined,
  );
  fake.now += 25 * 36e5;
  for (let i = 0; i < 10; i++) ok("next day", (await call(P.add, listing())).v);
  ok("51st pending", (await call(P.add, listing())).e === "TOO_MANY_PENDING");
  fake.db.products[0].status = "approved";
  ok("after one is reviewed", (await call(P.add, listing())).v);
  reset();
  for (let i = 0; i < 60; i++)
    fake.db.products.push({
      _id: "unit" + i,
      _creationTime: fake.now - 1,
      sellerId: "s1",
      status: "sold",
      soldFromId: "x",
    });
  ok("sold units don't count as posts", (await call(P.add, listing())).v);
  reset();
  const id = (await call(P.add, listing())).v;
  const nt = () => fake.db.notifications.filter((x: any) => /^Product resub/.test(x.message));
  for (let i = 0; i < 30; i++) {
    fake.now += 1000;
    await call(P.sellerUpdate, { id, ...listing({ title: "T" + i }) });
  }
  ok(
    "30 edits: one unread notice, newest title",
    nt().length === 1 && /T29/.test(nt()[0].message) && fake.db.notifications.length === 2,
  );
  fake.me = "ad";
  await call(N.markAllRead, { sellerId: "ADMIN" });
  fake.me = "s1";
  await call(P.sellerUpdate, { id, ...listing() });
  ok("read notice kept, new one added", nt().length === 2);
  reset();
  for (let i = 0; i < 1300; i++)
    fake.db.notifications.push({
      _id: "n" + i,
      _creationTime: i,
      sellerId: i % 13 === 0 ? "s1" : "ADMIN",
      read: i < 600,
      message: "m" + i,
      createdAt: new Date(fake.now + i).toISOString(),
    });
  fake.me = "ad";
  const g = (await call(N.getBySeller, { sellerId: "ADMIN" })).v;
  ok("newest 100", g.length === 100 && g[0]._id === "n1299" && g.every((x: any) => x.sellerId === "ADMIN"));
  ok("unread capped", (await call(N.getUnreadCount, { sellerId: "ADMIN" })).v === 100);
  await call(N.markAllRead, { sellerId: "ADMIN" });
  ok(
    "opening the bell clears the badge",
    (await call(N.getBySeller, { sellerId: "ADMIN" })).v.every((x: any) => x.read),
  );
  ok(
    "others' notices untouched",
    fake.db.notifications.some((x: any) => x.sellerId === "s1" && !x.read),
  );
  fake.me = "s1";
  ok("seller can't read admin bell", (await call(N.getBySeller, { sellerId: "ADMIN" })).v.length === 0);
  reset();
  for (let i = 0; i < 3421; i++)
    fake.db.adminLogs.push({
      _id: "l" + i,
      _creationTime: 5000 - i,
      action: "approved",
      productId: "p" + (i % 50),
      createdAt: new Date(1.7e12 + i * 1000).toISOString(),
    });
  for (const f of [A.list, A.getByProduct, A.getAll] as any[]) {
    fake.me = "s1";
    ok(
      "log refused to seller",
      (await call(f, { productId: "p1", paginationOpts: { numItems: 5, cursor: null } })).e === "Unauthorized",
    );
  }
  fake.me = "ad";
  const seen: any[] = [];
  let cur: any = null,
    pages = 0;
  for (;;) {
    const r = (await call(A.list, { paginationOpts: { numItems: 500, cursor: cur } })).v;
    pages++;
    seen.push(...r.page);
    if (r.isDone) break;
    cur = r.continueCursor;
  }
  ok(
    "all pages: every entry once, newest first",
    pages === 7 &&
      seen.length === 3421 &&
      new Set(seen.map((x) => x._id)).size === 3421 &&
      seen.every((x, i) => !i || x.createdAt <= seen[i - 1].createdAt),
  );
  const h = (await call(A.getByProduct, { productId: "p7" })).v;
  const old = [...fake.db.adminLogs]
    .filter((x: any) => x.productId === "p7")
    .sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  ok("history same as before", JSON.stringify(h) === JSON.stringify(old));
  ok("old call: newest 500", (await call(A.getAll)).v.length === 500);
  ok("logSellerAction gone", !("logSellerAction" in A));
  for (const a of ["constructor", "toString", "__proto__", "hasOwnProperty", "", undefined, "some_new"]) {
    const [l, t] = actionInfo(a as any);
    ok("action " + a, typeof l === "string" && t === "grey" && typeof actionLabel(a as any) === "string");
  }
  ok("known action", actionInfo("approved") === (ACTIONS as any).approved);
});
