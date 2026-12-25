// Approving the reviewed version, server-written log entries, ended offers and upload links.
import { fake, reset, find, call, ok, run, photos, ASSETS, listing, RealDate } from "./fake-convex";
import * as P from "../convex/products";
import * as U from "../convex/users";
import * as RM from "../convex/r2";
import * as A from "../convex/adminLogs";
import { ACTIONS } from "../src/components/admin/logActions";
const { r2 } = RM;

run(async () => {
  const last = () => fake.db.adminLogs.at(-1);
  const logs = (a?: string) => fake.db.adminLogs.filter((l: any) => !a || l.action === a).length;
  (r2 as any).deleteObject = async () => {};
  // Approving the version that was reviewed
  reset();
  let id = (await call(P.add, listing())).v;
  const f = () => find(id);
  fake.me = "ad";
  const rv = f().editCount ?? 0;
  fake.me = "s1";
  await call(P.sellerUpdate, { id, ...listing({ title: "Scam" }) });
  ok("edit counted", f().editCount === 1);
  fake.me = "ad";
  let r = await call(P.updateStatus, { id, status: "approved", reviewedEdit: rv });
  ok("stale approval refused", /changed this listing/.test(r.e) && f().status === "pending" && !logs("approved"));
  const { photos: _p, ...D } = listing({ title: "Old" });
  r = await call(P.adminUpdateDetails, { id, ...D, reviewedEdit: rv });
  ok("stale save refused", /changed this listing/.test(r.e) && f().title === "Scam");
  r = await call(P.updateStatus, { id, status: "approved", reviewedEdit: 1, approvedBy: "fake@x" });
  ok(
    "current approval ok " + r.e,
    f().status === "approved" &&
      f().approvedBy === "Boss" &&
      logs("approved") === 1 &&
      last().adminName === "Boss" &&
      last().productTitle === "Scam",
  );
  await call(P.adminUpdateDetails, { id, ...D, title: "Fixed", reviewedEdit: 1 });
  ok(
    "admin edit does not count as seller edit",
    f().editCount === 1 && f().title === "Fixed" && last().notes === "Changed: title",
  );
  const n0 = logs();
  await call(P.adminUpdateDetails, { id, ...D, title: "Fixed", price: 50000 });
  ok("no change, no entry", logs() === n0);
  await call(P.adminUpdateDetails, { id, ...D, title: "Fixed", price: 60000 });
  ok("price noted " + last().notes, last().notes === "Changed: price 50,000 → 60,000 IQD");
  f().status = "pending";
  r = await call(P.updateStatus, { id, status: "approved" });
  ok("old open page still approves", f().status === "approved");
  // The log: every action one entry
  const one = async (n: string, fn: any, a: any, act: string, notes?: string) => {
    const b = logs();
    const x = await call(fn, a);
    ok(
      n + " " + JSON.stringify([x.e, last()?.action, last()?.notes]),
      !x.e &&
        logs() === b + 1 &&
        last().action === act &&
        last().adminName === "Boss" &&
        (notes === undefined || last().notes === notes),
    );
  };
  await one("reject", P.updateStatus, { id, status: "rejected", notes: "why" }, "rejected", "why");
  await one("pending", P.updateStatus, { id, status: "pending" }, "status_changed_to_pending");
  await call(P.updateStatus, { id, status: "approved" });
  await one(
    "sold",
    P.updateStatus,
    { id, status: "sold", salePrice: 55000, dateSold: "x" },
    "marked_sold",
    "Sale price 55,000 IQD",
  );
  await one("fees paid", P.markFeesPaid, { ids: [id] }, "marked_paid");
  await call(P.updateStatus, { id, status: "approved" });
  f().stock = 3;
  f().storeId = undefined;
  await one("unit", P.markUnitSold, { id, status: "sold" }, "marked_sold", "1 unit, 2 left");
  const unit = fake.db.products.find((p: any) => p.soldFromId === id)._id;
  await one("return", P.returnUnit, { id: unit }, "unit_returned");
  ok("stock back", f().stock === 3);
  f().stock = undefined;
  await one(
    "feature",
    P.setFeatured,
    { id, featured: true, featuredUntil: "2027-01-04", featuredPosition: 3 },
    "featured",
    "Until 2027-01-04 · Position #3",
  );
  await one("unfeature", P.setFeatured, { id, featured: false }, "unfeatured");
  const p3 = ASSETS + "00000003-1111-4111-8111-111111111111";
  await one("add photo", P.adminUpdatePhotos, { id, photos: [...photos, p3] }, "photo_added", "1 photo added");
  await one("remove photo", P.adminUpdatePhotos, { id, photos: [photos[0], p3] }, "photo_removed", "Photo 2 removed");
  await one("main", P.adminUpdatePhotos, { id, mainPhotoIndex: 1 }, "main_photo_set", "Photo 2 set as main");
  await one(
    "rotate",
    P.adminReplacePhoto,
    { id, index: 1, oldUrl: p3, newUrl: photos[1], turns: 2 },
    "photo_rotated",
    "Photo 2 rotated 180°",
  );
  await one(
    "crop",
    P.adminReplacePhoto,
    { id, index: 1, oldUrl: photos[1], newUrl: p3 },
    "photo_cropped",
    "Photo 2 cropped",
  );
  await one(
    "story crop",
    P.adminSetStoryCrop,
    { id, crop: { url: photos[0], x: 0, y: 0, w: 1, h: 1 } },
    "story_crop_set",
  );
  await one("story clear", P.adminSetStoryCrop, { id, crop: null }, "story_crop_cleared");
  const del = () => Object.assign(f(), { status: "deletion_requested", deleteRequestFrom: "approved" });
  del();
  await one("del reject", P.resolveDeleteRequest, { id, action: "reject" }, "delete_rejected");
  del();
  await one("del sold", P.resolveDeleteRequest, { id, action: "sold" }, "marked_sold");
  del();
  await one("del approve", P.resolveDeleteRequest, { id, action: "approve" }, "deleted");
  reset();
  fake.me = "ad";
  fake.db.users[2].role = "super_admin";
  await one("deactivate", U.setActive, { id: "s1", isActive: false }, "seller_deactivated");
  await one("activate", U.setActive, { id: "s1", isActive: true }, "seller_activated");
  ok("account named", last().sellerName === "Sara");
  await one(
    "fee",
    U.setFeeArrangement,
    { id: "s1", feeMode: "flat", feeValue: 7000 },
    "seller_fee_changed",
    "Flat 7,000 IQD",
  );
  await one("fee none", U.setFeeArrangement, { id: "s1", feeMode: "none" }, "seller_fee_changed", "No service fee");
  await one("to admin", U.setRole, { id: "s1", role: "admin" }, "seller_promoted_to_admin");
  await one("to super", U.setRole, { id: "s1", role: "super_admin" }, "admin_promoted_to_super_admin");
  await one("to plain", U.setRole, { id: "s1", role: "admin" }, "super_admin_demoted_to_admin");
  await one("to seller", U.setRole, { id: "s1", role: "seller" }, "admin_demoted_to_seller");
  await one("delete seller", U.deleteSeller, { id: "s2" }, "seller_deleted");
  await call(U.setRole, { id: "s1", role: "admin" });
  await one("delete admin", U.deleteAdmin, { id: "s1" }, "admin_deleted");
  let b = logs();
  r = await call(A.create, { action: "approved", productTitle: "made up" });
  ok("client can't write entries", !r.e && logs() === b);
  reset();
  b = logs();
  ok(
    "seller refused, nothing logged",
    (await call(P.setFeatured, { id: "x", featured: true })).e &&
      (await call(A.create, { action: "x" })).e &&
      logs() === b,
  );
  for (const k of new Set([
    "approved",
    "rejected",
    "unit_returned",
    "seller_fee_changed",
    "featured",
    "photo_cropped",
    "delete_rejected",
  ]))
    ok("label " + k, Object.hasOwn(ACTIONS, k));
  // Offers and a changed category
  const offer = (x: any = {}) => ({
    _id: "of",
    title: "Free week",
    type: "free",
    isActive: true,
    startDate: "2026-12-20",
    endDate: "2026-12-25",
    ...x,
  });
  const T0 = RealDate.parse("2026-12-24T12:00:00Z"),
    day = 864e5;
  reset();
  fake.db.offers.push(offer());
  id = (await call(P.add, listing())).v;
  ok("free while posting", f().profit === 0 && f().offerId === "of");
  await call(P.sellerUpdate, { id, ...listing({ category: "toys" }) });
  ok("category change while running keeps it", f().profit === 0 && !f().offerDropped);
  fake.now = T0 + 5 * day;
  await call(P.sellerUpdate, {
    id,
    ...listing({ category: "toys", price: 80000, title: "New name", photos: [photos[1], photos[0]] }),
  });
  ok("other edits after the end keep it", f().profit === 0);
  ok("form is told it ended", (await call(P.getById, { id })).v.postingOffer.ended === true);
  await call(P.sellerUpdate, { id, ...listing({ category: "strollers", price: 80000 }) });
  ok(
    "category after the end: normal fee " + last().notes,
    f().profit === 5000 &&
      f().offerDropped === true &&
      /normal fee now/.test(last().notes) &&
      /toys → strollers/.test(last().notes),
  );
  await call(P.sellerUpdate, { id, ...listing({ category: "toys", price: 80000 }) });
  ok("changing back does not bring it back", f().profit === 5000);
  ok("form shows no offer", (await call(P.getById, { id })).v.postingOffer === null);
  fake.me = "ad";
  await call(P.updateStatus, { id, status: "approved" });
  await call(P.updateStatus, { id, status: "sold", salePrice: 200000 });
  ok("sale at another price: normal fee", f().profit === 15000);
  await call(P.updateStatus, { id, status: "approved" });
  ok("sale undone: normal fee", f().profit === 5000);
  const pub2 = (await call(P.getPublic)).v[0];
  ok("new fields private", pub2 && !("editCount" in pub2) && !("offerDropped" in pub2) && !("approvedBy" in pub2));
  fake.me = "s1";
  const own = (await call(P.getBySeller)).v[0];
  ok("not sent to seller", !("editCount" in own) && !("offerDropped" in own));
  fake.now = T0;
  reset();
  fake.db.offers.push(offer());
  id = (await call(P.add, listing())).v;
  delete f().offerId;
  fake.now = T0 + 5 * day;
  await call(P.sellerUpdate, { id, ...listing({ category: "toys" }) });
  ok("older post without offerId: dropped too", f().profit === 5000);
  await call(P.sellerUpdate, { id, ...listing({ category: "toys" }) });
  ok("stays dropped", f().profit === 5000);
  fake.now = T0;
  reset();
  fake.db.offers.push(offer());
  id = (await call(P.add, listing())).v;
  find("of").isActive = false;
  await call(P.sellerUpdate, { id, ...listing({ category: "toys" }) });
  ok("switched-off offer counts as ended", f().profit === 5000);
  fake.now = T0;
  reset();
  id = (await call(P.add, listing())).v;
  fake.now = T0 + day;
  fake.db.offers.push(offer({ startDate: "2026-12-25" }));
  await call(P.sellerUpdate, { id, ...listing({ category: "toys" }) });
  ok("no offer at posting: none by editing", f().profit === 5000 && !f().offerDropped);
  // Upload links
  const G = RM.generateUploadUrl;
  (r2 as any).config.bucket = "bk";
  const mk = async (a: any) => {
    const x = await call(G, a);
    return x.v ? new URL(x.v.url).searchParams.get("X-Amz-SignedHeaders") : x.e;
  };
  const J = { contentType: "image/jpeg" };
  fake.now = T0;
  reset();
  let h = await mk({ ...J, size: 1234 });
  ok("size signed: " + h, h === "content-length;content-type;host;if-none-match");
  h = await mk({ ...J, size: 8 * 1024 * 1024 });
  ok("8 MB ok", /content-length/.test(h!));
  for (const z of [8 * 1024 * 1024 + 1, 0, -1, 1.5, NaN, Infinity])
    ok("refused " + z, /too large/.test((await mk({ ...J, size: z }))!));
  h = await mk(J);
  ok("old page works now: " + h, h === "content-type;host;if-none-match");
  fake.now = RealDate.parse("2027-01-08T00:00:01Z");
  ok("old page refused later", /refresh the page/.test((await mk(J))!));
  ok("new page fine later", /content-length/.test((await mk({ ...J, size: 5 }))!));
});
