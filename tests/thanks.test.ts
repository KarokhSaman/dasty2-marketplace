// Thank-you messages: the buyer once sold, the seller once paid, each remembered.
import { fake, reset, find, call, ok, run } from "./fake-convex";
import * as L from "../convex/leads";
import * as P from "../convex/products";

run(async () => {
  const DAY = 864e5;
  const iso = (daysAgo = 0) => new Date(fake.now - daysAgo * DAY).toISOString();
  const item = (id: string, more: any = {}) => ({
    _id: id, _creationTime: 1, seq: id, title: id, status: "approved", sellerId: "s1", sellerName: "Sara", sellerPhone: "1",
    price: 50000, profit: 3000, photos: [], category: "strollers", condition: "used", dateAdded: iso(40), ...more,
  });
  const start = (...items: any[]) => { reset(); fake.db.products.push(...items); fake.me = "ad"; };
  const list = async () => (await call(L.buyersToThank, { since: iso(14) })).v;
  const connect = (id: string, buyerPhone?: string) => call(L.connectBuyer, { id, buyerPhone });

  start(item("a"));
  await connect("a", "+9647501234567");
  await connect("a", "+9647507654321");
  await connect("a", "+9647501234567");
  await connect("a", "@ahmed");
  await connect("a");
  ok("nobody to thank before it is sold", (await list()).length === 0);
  await call(L.markThanked, { ids: ["a"], who: "buyer" });
  ok("a live item can't be marked thanked", !find("a").buyerThankedAt);
  await call(P.updateStatus, { id: "a", status: "sold", dateSold: iso() });
  let l = await list();
  ok("sold: its buyer is listed", l.length === 1 && l[0].productId === "a");
  ok("each number once, newest first, no usernames", l[0].buyers.map((b: any) => b.phone).join() === "+9647501234567,+9647507654321");
  await call(L.markThanked, { ids: ["a"], who: "seller" });
  ok("the seller waits until it is paid", !find("a").sellerThankedAt);
  await call(L.markThanked, { ids: ["a"], who: "buyer" });
  ok("thanked: off the list", (await list()).length === 0 && find("a").buyerThankedAt);
  await call(P.updateStatus, { id: "a", status: "paid" });
  ok("paid keeps the buyer as thanked", !!find("a").buyerThankedAt && (await list()).length === 0);
  await call(L.markThanked, { ids: ["a"], who: "seller" });
  ok("paid: the seller is thanked", !!find("a").sellerThankedAt);
  await call(P.updateStatus, { id: "a", status: "approved" });
  ok("undoing the sale clears both", !find("a").buyerThankedAt && !find("a").sellerThankedAt);

  start(item("old", { status: "sold", dateSold: iso(15), leadCount: 1 }), item("paid", { status: "paid", dateSold: iso(3), leadCount: 1 }), item("none", { status: "sold", dateSold: iso(1) }));
  for (const id of ["old", "paid"]) fake.db.buyerLeads.push({ _id: `l-${id}`, _creationTime: fake.now - 20 * DAY, productId: id, buyerPhone: "0750", adminName: "Boss", createdAt: iso(20) });
  l = await list();
  ok("only the last 14 days, paid ones too, none without a buyer", l.length === 1 && l[0].productId === "paid");

  start(item("stock", { stock: 3 }));
  await connect("stock", "0750 1");
  find("stock").buyerThankedAt = iso();
  fake.now += 1000;
  await call(P.markUnitSold, { id: "stock", status: "sold" });
  fake.now += 1000;
  await connect("stock", "0750 2");
  l = await list();
  ok("a sold unit finds the buyer on its listing, not later ones", l.length === 1 && l[0].buyers.length === 1 && l[0].buyers[0].phone === "0750 1");
  ok("the same in the unit's own panel", (await call(L.listForProduct, { id: l[0].productId })).v.length === 1);

  fake.me = "s1";
  ok("a seller can't read the list", !!(await call(L.buyersToThank, { since: iso(14) })).e);
  ok("a seller can't mark thanked", !!(await call(L.markThanked, { ids: [l[0].productId], who: "buyer" })).e && !find(l[0].productId).buyerThankedAt);
  const own = (await call(P.getBySeller)).v.concat((await call(P.getPublic)).v ?? []);
  ok("never sent to sellers or buyers", own.length > 0 && !JSON.stringify(own).includes("ThankedAt"));
});
