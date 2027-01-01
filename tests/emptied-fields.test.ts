// What someone empties in a form is really removed. The form leaves it out, and a
// Convex patch keeps every field it isn't given.
import { fake, reset, find, call, ok, run, listing } from "./fake-convex";
import * as O from "../convex/offers";
import * as P from "../convex/products";

run(async () => {
  // The seller's edit form
  reset();
  fake.db.stores.push({ _id: "st", sellerId: "s1", name: "Shop" });
  const id = (await call(P.add, listing({ brand: "Chicco", storeId: "st", stock: 5 }))).v;
  const f = () => find(id);
  const edit = (changes: any = {}) => call(P.sellerUpdate, { id, ...listing(changes) });
  await edit({ brand: "Chicco", storeId: "st", stock: 5 });
  ok("an edit keeps them", f().brand === "Chicco" && f().stock === 5 && f().storeId === "st");
  await edit({ storeId: "st", stock: 5 });
  ok("brand removed", f().brand === undefined && f().stock === 5);
  await edit({ brand: "Joie", storeId: "st" });
  ok("stock emptied", f().stock === undefined && f().storeId === "st" && f().brand === "Joie");
  await edit({ storeId: "st", stock: 3 });
  ok("stock back", f().stock === 3);
  await edit();
  ok("out of the store: no stock left", f().storeId === undefined && f().stock === undefined);

  // The admin's offer form
  fake.me = "ad";
  const offer = { title: "Free week", description: "", type: "free", startDate: "2026-12-20", endDate: "2026-12-30" };
  fake.db.offers.push({ _id: "of", ...offer, maxPrice: 50000, isActive: true });
  const save = (changes: any = {}) => call(O.update, { id: "of", ...offer, ...changes });
  await save({ maxPrice: 80000 });
  ok("limit changed", find("of").maxPrice === 80000);
  await save();
  ok("limit removed", find("of").maxPrice === undefined);
});
