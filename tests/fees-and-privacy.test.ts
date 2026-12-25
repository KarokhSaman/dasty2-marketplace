// The fee table, one-line texts, private fields, photos and receipts.
import { fake, reset, find, call, ok, run, photos, ASSETS, listing } from "./fake-convex";
import * as P from "../convex/products";
import * as U from "../convex/users";
import { r2 } from "../convex/r2";
import { tableProfit } from "../convex/fees";
import { oneLine } from "../convex/limits";
import { byAdmin } from "../src/components/admin/logActions";

run(async () => {
  const gone: string[] = [];
  (r2 as any).deleteObject = async (_: any, k: string) => {
    gone.push(k);
  };
  // fees: every price, against the old table
  const old = (p: number) => {
    const B: any = [
      [5e3, 9e3, 2e3],
      [1e4, 29e3, 3e3],
      [3e4, 49e3, 4e3],
      [5e4, 99e3, 5e3],
      [1e5, 199e3, 1e4],
      [2e5, 299e3, 15e3],
      [3e5, 399e3, 2e4],
      [4e5, 499e3, 25e3],
      [5e5, 1e6, 3e4],
    ];
    for (const [a, b, f] of B) if (p >= a && p <= b) return f;
    return p > 1e6 ? 35e3 : 0;
  };
  let changed = 0,
    wrong = 0,
    last = 0;
  for (let p = 0; p <= 1100000; p++) {
    const o = old(p),
      n = tableProfit(p);
    if (o !== n) {
      changed++;
      if (o !== 0 || n !== old(Math.floor(p / 1000) * 1000)) wrong++;
    }
    if (n < last) wrong++;
    last = n;
  }
  ok("only gap prices change, to the step below", wrong === 0 && changed === 8 * 999);
  ok("199,500", tableProfit(199500) === 10000);
  ok("bad price", tableProfit(NaN) === 0);
  reset();
  const a = await call(P.add, listing({ price: 199500 }));
  ok("posting 199,500 owes 10,000", find(a.v).profit === 10000);
  // one line titles
  reset();
  const id = (await call(P.add, listing({ title: "  Stroller\n\nPay to 0750\u2028now\u202Eabc\u0000 " }))).v;
  ok("title one line: " + JSON.stringify(find(id).title), find(id).title === "Stroller Pay to 0750 nowabc");
  ok("kurdish joiner kept", oneLine("می\u200Cخوازم ڕەنگ") === "می\u200Cخوازم ڕەنگ");
  ok("blank title refused", (await call(P.add, listing({ title: "\n \u202E" }))).e);
  await call(P.sellerUpdate, { id, ...listing({ title: "a\nb" }) });
  ok("edit one line", find(id).title === "a b");
  fake.me = "ad";
  const { photos: _p, ...d } = listing({ title: "c\r\nd" });
  await call(P.adminUpdateDetails, { id, ...d });
  ok("admin edit one line", find(id).title === "c d");
  fake.me = "s1";
  await call(U.updateProfile, { name: "Sa\nra", city: "Erbil", address: "a" });
  ok("name one line", find("s1").name === "Sa ra");
  // sponsored
  ok("featured/notes not accepted", !("featured" in (P.add as any).args) && !("notes" in (P.add as any).args));
  // statuses
  for (const st of ["pending", "approved", "rejected"]) {
    find(id).status = st;
    ok(
      "edit " + st,
      (await call(P.sellerUpdate, { id, ...listing() })).e === undefined && find(id).status === "pending",
    );
  }
  for (const st of ["sold", "paid", "deletion_requested", "sold_elsewhere", "new_status"]) {
    find(id).status = st;
    const b = JSON.stringify(find(id));
    ok(
      "no edit " + st,
      /can't be edited/.test((await call(P.sellerUpdate, { id, ...listing() })).e) && JSON.stringify(find(id)) === b,
    );
  }
  // private fields
  const ADM = ["approvedBy", "leadCount", "lastLeadAt", "followUpAt", "availabilityCheckedAt"],
    OTH = [
      "sellerId",
      "sellerName",
      "sellerPhone",
      "notes",
      "offerId",
      "feeReceiptUrl",
      "feeReceiptAt",
      "deleteRequestReason",
    ];
  reset();
  fake.db.stores.push({ _id: "st", linkedUserId: "s2", sellerId: "s1", name: "Shop" });
  const full = (x: any) => ({
    _creationTime: 1,
    seq: "1",
    title: "t",
    description: "d",
    category: "c",
    condition: "new",
    price: 1e5,
    profit: 1e4,
    photos,
    city: "Erbil",
    dateAdded: "x",
    status: "sold",
    sellerId: "s1",
    sellerName: "Sara",
    sellerPhone: "+964",
    notes: "n",
    offerId: "o",
    feeReceiptUrl: photos[0],
    feeReceiptAt: "x",
    deleteRequestReason: "r",
    approvedBy: "admin@x",
    leadCount: 1,
    lastLeadAt: "x",
    followUpAt: "x",
    availabilityCheckedAt: "x",
    soldReportedAt: "x",
    storyCrop: { url: photos[0], x: 0, y: 0, w: 1, h: 1 },
    ...x,
  });
  fake.db.products.push(full({ _id: "m", storeId: "st" }), full({ _id: "mine", sellerId: "s2", status: "approved" }));
  fake.me = "s2";
  const l = (await call(P.getBySeller)).v;
  const m = l.find((x: any) => x._id === "m"),
    mine = l.find((x: any) => x._id === "mine");
  ok("store owner sees no private fields", m.postedByManager && [...ADM, ...OTH].every((k) => !(k in m)));
  ok(
    "store owner still sees the sale",
    m.price === 1e5 && m.profit === 1e4 && m.status === "sold" && m.photos.length === 2 && m.storeId === "st",
  );
  ok("own: admin fields hidden, own kept", ADM.every((k) => !(k in mine)) && OTH.every((k) => k in mine));
  const g = (await call(P.getById, { id: "mine" })).v;
  ok("getById seller", ADM.every((k) => !(k in g)) && g.sellerId === "s2" && "postingOffer" in g && g.notes === "n");
  ok("getById other seller's", (await call(P.getById, { id: "m" })).v === null);
  fake.me = "ad";
  const ga = (await call(P.getById, { id: "mine" })).v;
  ok(
    "getById admin sees all",
    [...ADM, ...OTH].every((k) => k in ga),
  );
  // story crop
  const pub = async () => {
    fake.db.users = fake.db.users.map((x: any) => x);
    return (await call(P.getPublic)).v?.[0];
  };
  const shown = await pub();
  ok("public product has no private field", shown?.price === 1e5 && [...ADM, ...OTH, "profit"].every((k) => !(k in shown)));
  ok("crop public while photo is there", (await pub())?.storyCrop?.url === photos[0]);
  find("mine").photos = [photos[1]];
  ok("old row with a removed photo: crop hidden", (await pub()).storyCrop === undefined);
  find("mine").photos = [...photos];
  await call(P.adminUpdatePhotos, { id: "mine", photos: [photos[1]] });
  ok("admin removes photo: crop cleared", find("mine").storyCrop === undefined);
  Object.assign(find("mine"), { photos: [...photos], storyCrop: { url: photos[0], x: 0, y: 0, w: 1, h: 1 } });
  await call(P.adminUpdatePhotos, { id: "mine", mainPhotoIndex: 0 });
  ok("other photo change keeps crop", find("mine").storyCrop);
  fake.me = "s2";
  const p3 = ASSETS + "00000003-1111-4111-8111-111111111111";
  await call(P.sellerUpdate, { id: "mine", ...listing({ photos: [photos[1], photos[0]] }) });
  ok("reorder keeps crop", find("mine").storyCrop);
  await call(P.sellerUpdate, { id: "mine", ...listing({ photos: [photos[1], p3] }) });
  ok("seller removes photo: crop cleared", find("mine").storyCrop === undefined);
  // receipts
  const R = ASSETS + "0000000a-1111-4111-8111-111111111111",
    X = ASSETS + "0000000b-1111-4111-8111-111111111111";
  reset();
  fake.db.products.push(
    full({ _id: "victim", status: "paid", feeReceiptUrl: R, photos }),
    full({
      _id: "bad",
      sellerId: "s2",
      feeReceiptUrl: undefined,
      photos: [R, X, "https://evilmndallan.com/0000000c-1111-4111-8111-111111111111"],
    }),
  );
  fake.me = "ad";
  await call(P.remove, { id: "bad" });
  ok(
    "someone else's receipt is kept, own file deleted: " + gone,
    gone.join() === "0000000b-1111-4111-8111-111111111111",
  );
  // who did it
  reset();
  fake.db.products.push(full({ _id: "o", feeReceiptUrl: undefined }));
  const s = await call(P.submitFeeReceipt, { url: R });
  ok("receipt still sent " + s.e, s.v === 1 && find("o").feeReceiptUrl === R);
  const e1 = fake.db.adminLogs.at(-1);
  ok("receipt logged as seller", !e1.adminName && e1.sellerName === "Sara" && !byAdmin(e1));
  await call(U.setVerifiedPhone, { userId: "s1", newPhone: "+9647509999999", onWhatsapp: true });
  ok(
    "number change logged as seller",
    fake.db.adminLogs.at(-1).action === "phone_updated" && !byAdmin(fake.db.adminLogs.at(-1)),
  );
  ok(
    "older rows show as seller too",
    !byAdmin({ action: "phone_updated", adminName: "Boss" }) && byAdmin({ action: "approved", adminName: "Boss" }),
  );
});
