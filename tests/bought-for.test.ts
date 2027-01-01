// What the seller paid: who sees it, from which saving, and how it is changed.
import { fake, reset, find, call, ok, run, listing } from "./fake-convex";
import * as P from "../convex/products";
import { MIN_SAVING, savingOn } from "../convex/discount";
import { MAX_BOUGHT_FOR } from "../convex/limits";

run(async () => {
  // The saving
  const at = (price: number, boughtFor?: any, more = {}) => savingOn({ price, boughtFor, ...more });
  ok("125,000 to 75,000 is 40%", at(75000, 125000)?.percent === 40 && at(75000, 125000)?.boughtFor === 125000);
  ok("from 20%", MIN_SAVING === 20 && at(80000, 100000)?.percent === 20 && at(80001, 100000) === null);
  ok("rounded down", at(70100, 100000)?.percent === 29);
  ok("same price, a higher one, none", !at(100000, 100000) && !at(150000, 100000) && !at(5000) && !at(5000, null) && !at(5000, 0));
  ok("never on a store product", !at(50000, 100000, { storeId: "st" }) && !at(50000, 100000, { isStore: true }));

  // Posting
  reset();
  const post = async (changes: any = {}) => call(P.add, listing({ price: 75000, ...changes }));
  const id = (await post({ boughtFor: 125000 })).v;
  const f = () => find(id);
  ok("saved with the post", f().boughtFor === 125000);
  ok("box left empty", find((await post({ boughtFor: null })).v).boughtFor === undefined);
  ok("page from before the box", find((await post()).v).boughtFor === undefined);
  for (const wrong of [0, -5, 1.5, NaN, Infinity, MAX_BOUGHT_FOR + 1]) {
    ok(`${wrong} refused`, /whole number/.test((await post({ boughtFor: wrong })).e));
  }
  ok("the most allowed", (await post({ boughtFor: MAX_BOUGHT_FOR })).e === undefined);

  // Buyers
  f().status = "approved";
  const pub = async () => (await call(P.getPublicById, { id })).v;
  const inList = async () => (await call(P.getPublic, {})).v.find((p: any) => p._id === id);
  ok("buyers see it", (await pub()).boughtFor === 125000 && (await inList()).boughtFor === 125000);
  f().price = 110000;
  ok("a small saving stays private", (await pub()).boughtFor === undefined && (await inList()).boughtFor === undefined);
  f().price = 200000;
  ok("asking more than they paid stays private", (await pub()).boughtFor === undefined);
  f().price = 75000;
  f().storeId = "st";
  ok("not on a store product", (await pub())?.boughtFor === undefined);
  f().storeId = undefined;

  // The seller
  f().price = 200000;
  ok("own seller always sees it", (await call(P.getById, { id })).v.boughtFor === 125000);
  fake.me = "s2";
  ok("another seller doesn't", (await call(P.getById, { id })).v?.boughtFor === undefined);
  fake.db.stores.push({ _id: "st", linkedUserId: "s2", sellerId: "s1", name: "Shop" });
  f().storeId = "st";
  ok("nor the store's owner", (await call(P.getById, { id })).v?.boughtFor === undefined);
  f().storeId = undefined;
  fake.me = "s1";

  // Editing
  const edit = (changes: any = {}) => call(P.sellerUpdate, { id, ...listing({ price: 75000, ...changes }) });
  await edit({ boughtFor: 150000 });
  ok("changed", f().boughtFor === 150000 && f().status === "pending");
  await edit();
  ok("an old page keeps it", f().boughtFor === 150000);
  ok("wrong edit refused", /whole number/.test((await edit({ boughtFor: 2.5 })).e) && f().boughtFor === 150000);
  await edit({ boughtFor: null });
  ok("cleared", f().boughtFor === undefined);

  // The admin
  await edit({ boughtFor: 125000 });
  fake.me = "ad";
  const { photos: _p, ...details } = listing({ price: 75000 });
  const save = (changes: any = {}) => call(P.adminUpdateDetails, { id, ...details, ...changes });
  const note = () => fake.db.adminLogs.at(-1).notes;
  const entries = () => fake.db.adminLogs.length;
  let before = entries();
  await save({ boughtFor: 125000 });
  await save();
  ok("no change, no entry", entries() === before && f().boughtFor === 125000);
  await save({ boughtFor: 130000 });
  ok("noted: " + note(), note() === "Changed: bought for 125,000 IQD → 130,000 IQD" && f().boughtFor === 130000);
  await save({ boughtFor: null });
  ok("removed: " + note(), note() === "Changed: bought for 130,000 IQD → none" && f().boughtFor === undefined);
  before = entries();
  ok("wrong number refused", /whole number/.test((await save({ boughtFor: -1 })).e) && entries() === before);

  // A store product has none, whoever sends it
  f().storeId = "st";
  await save({ boughtFor: 200000 });
  ok("admin can't give a store product one", f().boughtFor === undefined);
});
