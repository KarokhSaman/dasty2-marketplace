// Visitors of a product: who counts, the days kept, and who may see them.
import { fake, reset, call, ok, run } from "./fake-convex";
import * as S from "../convex/stats";
import * as P from "../convex/products";

run(async () => {
  const start = () => {
    reset();
    fake.db.products.push(
      { _id: "p1", _creationTime: 1, seq: "26-0001", title: "Stroller", status: "approved", sellerId: "s1", photos: [] },
      { _id: "p2", _creationTime: 2, seq: "26-0002", title: "Crib", status: "pending", sellerId: "s1", photos: [] },
    );
    fake.me = "";
  };
  const stats = () => fake.db.productStats[0];
  const add = (kind = "view", id = "p1") => call(S.record, { id, kind });

  start();
  await add();
  await add();
  await add("tap");
  ok("a visitor counts", stats().views === 2 && stats().taps === 1);
  ok("one row per product", fake.db.productStats.length === 1);
  fake.me = "s2";
  await add();
  ok("another seller counts", stats().views === 3);
  const before = JSON.stringify(fake.db);
  for (const who of ["ad", "s1"]) {
    fake.me = who;
    await add();
    await add("tap");
  }
  ok("admins and the item's seller don't", JSON.stringify(fake.db) === before);
  fake.me = "";
  await add("view", "p2");
  ok("an item that isn't live doesn't", JSON.stringify(fake.db) === before);
  ok("a deleted item is no error", (await add("view", "gone")).e === undefined);

  fake.me = "";
  ok("strangers can't see them", (await call(S.getAll)).e);
  fake.me = "s1";
  ok("sellers can't see them", (await call(S.getAll)).e);
  fake.me = "ad";
  ok("admins can", (await call(S.getAll)).v?.[0].views === 3);

  // Store items: the store's owner account isn't a visitor either.
  fake.db.stores.push({ _id: "st", sellerId: "s1", linkedUserId: "s2" });
  fake.db.products[0].storeId = "st";
  fake.me = "s2";
  await add();
  ok("the store's owner doesn't count", stats().views === 3);

  // 20:59 UTC is still the same day in Iraq, 21:01 is the next one.
  start();
  fake.now = Date.parse("2026-12-24T20:59:00Z");
  await add();
  fake.now = Date.parse("2026-12-24T21:01:00Z");
  await add();
  ok("days are Iraq's", stats().days.map((d: any) => d.day).join() === "2026-12-24,2026-12-25");
  for (let i = 0; i < 40; i++) {
    fake.now += 24 * 36e5;
    await add();
  }
  fake.me = "ad";
  const { v } = await call(S.getAll);
  ok("30 days are kept, totals stay", stats().days.length === 30 && stats().views === 42);
  ok("the last 7 days", v[0].weekViews === 7 && v[0].views === 42);

  start();
  for (let i = 0; i < S.MAX_PER_DAY + 5; i++) await add();
  ok("a flood stops at the daily limit", stats().views === S.MAX_PER_DAY);
  ok("and taps still count", (await add("tap"), stats().taps === 1));

  fake.me = "ad";
  await call(P.remove, { id: "p1" });
  ok("deleting the item deletes them", fake.db.productStats.length === 0);
});
