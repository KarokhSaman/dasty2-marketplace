// Which products were already in an Instagram story or reel.
import { fake, reset, find, call, ok, run } from "./fake-convex";
import * as I from "../convex/instagramPosts";
import * as F from "../convex/firstReels";

run(async () => {
  const start = (n = 12) => {
    reset();
    fake.now = Date.parse("2026-12-28T12:00:00Z");
    for (let i = 1; i <= n; i++) fake.db.products.push({ _id: `p${i}`, _creationTime: i, seq: `26-00${i}`, title: `T${i}`, status: "approved", photos: [] });
    fake.me = "ad";
  };
  const add = (kind: string, productIds: string[], day?: string) => call(I.add, { kind, productIds, day });
  const list = async () => (await call(I.getAll)).v as any[];
  const ids = (r: any) => r.productIds.join();

  start();
  for (const who of ["", "s1"]) {
    fake.me = who;
    ok("only admins add", (await add("reel", ["p1"])).e);
    ok("only admins see them", (await call(I.getAll)).e);
    ok("only admins remove", (await call(I.remove, { id: "x" })).e);
  }
  ok("nothing was added", fake.db.instagramPosts.length === 0);

  // Reels: the same one made again counts once, a different one is its own.
  start();
  const first = (await add("reel", ["p1", "p2", "p3", "p4", "p5"])).v;
  ok("a reel is kept with its day and who made it", find(first).day === "2026-12-28" && find(first).madeBy === "Boss");
  ok("saved again: still one reel", (await add("reel", ["p1", "p2", "p3", "p4", "p5"])).v === first && (await list()).length === 1);
  ok("made again with one swapped: the swapped one is free", (await add("reel", ["p1", "p2", "p3", "p4", "p6"])).v === first && ids(find(first)) === "p1,p2,p3,p4,p6");
  await add("reel", ["p1", "p7", "p8", "p9", "p10"]);
  ok("another reel the same day with one product repeated on purpose", (await list()).length === 2 && ids(find(first)) === "p1,p2,p3,p4,p6");
  fake.now += 864e5;
  await add("reel", ["p1", "p2", "p3", "p4", "p6"]);
  ok("the same products on another day are a new reel", (await list()).length === 3);

  // Stories: each product once a day, whatever batch it was saved in.
  start();
  const batch = (await add("story", ["p1", "p2", "p3"])).v;
  ok("saved again: nothing new", (await add("story", ["p2"])).v === null && (await list()).length === 1);
  const second = (await add("story", ["p3", "p4"])).v;
  ok("only the new ones are added", ids(find(second)) === "p4" && ids(find(batch)) === "p1,p2,p3");
  ok("a spotlight is its own post", (await add("spotlight", ["p1"])).v && (await list()).length === 3);
  fake.now += 864e5;
  ok("the next day it counts again", (await add("story", ["p1"])).v);
  await call(I.remove, { id: batch });
  ok("removing takes only that batch", (await list()).length === 3 && !(await list()).some((r) => ids(r) === "p1,p2,p3"));
  ok("removing it twice is no error", (await call(I.remove, { id: batch })).e === undefined);

  // Added by hand, for an earlier day.
  start();
  await add("reel", ["p1"], "2026-12-20");
  await add("story", ["p2"], "2026-12-24");
  await add("reel", ["p3"]);
  ok("newest day first", (await list()).map((r) => r.day).join() === "2026-12-28,2026-12-24,2026-12-20");
  ok("not in the future", (await add("reel", ["p4"], "2026-12-29")).e);
  ok("a real date", (await add("reel", ["p4"], "2026-13-45")).e && (await add("reel", ["p4"], "yesterday")).e);
  // 21:30 UTC is already the next day in Iraq.
  fake.now = Date.parse("2026-12-28T21:30:00Z");
  ok("days are Iraq's", find((await add("reel", ["p4"])).v).day === "2026-12-29");
  ok("the same product twice in a list counts once", ids(find((await add("reel", ["p5", "p5", "p6"])).v)) === "p5,p6");
  ok("deleted products are left out", ids(find((await add("reel", ["p7", "gone"])).v)) === "p7");
  ok("no products, no post", (await add("reel", [])).e && (await add("reel", ["gone"])).e);
  ok("not more than 20", (await add("reel", Array.from({ length: 21 }, (_, i) => `x${i}`))).e);

  // The reels from before the app kept track.
  start(0);
  const product = (id: string, seq: string, more: any = {}) => fake.db.products.push({ _id: id, _creationTime: 1, seq, title: id, status: "approved", photos: [], ...more });
  product("a", "26-0137");
  product("b", "26-0144");
  product("c", "26-0144");
  product("unit", "26-0144", { soldFromId: "b" });
  product("d", "26-0004", { status: "paid" });
  let r = (await call(F.add, { dryRun: true })).v;
  ok("a dry run changes nothing", r.added === 3 && fake.db.instagramPosts.length === 0);
  ok("codes without a product are named", r.notFound.length === 84 - 4 && r.notFound.includes("26-0092"));
  r = (await call(F.add, {})).v;
  ok("the reels go in on their own days", r.added === 3 && (await list()).map((x) => `${x.day} ${ids(x)}`).join() === "2026-12-18 a,2026-12-15 a,2026-12-13 d,b,c");
  r = (await call(F.add, {})).v;
  ok("a second run adds nothing", r.added === 0 && r.alreadyThere === 3 && fake.db.instagramPosts.length === 3);
});
