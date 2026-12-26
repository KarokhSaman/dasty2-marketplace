import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import * as m from "@/paraglide/messages";

// Every admin action on a product, with the seller notification that goes with
// it. The server writes the admin log entry itself. Shared by the To do, Products,
// Review and Fees screens so they all behave the same.
export function useProductActions() {
  const updateStatus = useMutation(api.products.updateStatus);
  const markFeesPaidMutation = useMutation(api.products.markFeesPaid);
  const linkFeeReceiptMutation = useMutation(api.products.linkFeeReceipt);
  const markUnitSoldMutation = useMutation(api.products.markUnitSold);
  const returnUnitMutation = useMutation(api.products.returnUnit);
  const resolveDeleteRequest = useMutation(api.products.resolveDeleteRequest);
  const removeProduct = useMutation(api.products.remove);
  const setFeaturedMutation = useMutation(api.products.setFeatured);
  const updateDetails = useMutation(api.products.adminUpdateDetails);
  const updatePhotos = useMutation(api.products.adminUpdatePhotos);
  const replacePhoto = useMutation(api.products.adminReplacePhoto);
  const setStoryCropMutation = useMutation(api.products.adminSetStoryCrop);
  const soldElsewhereMutation = useMutation(api.leads.markSoldElsewhere);
  const createNotif = useMutation(api.notifications.create);

  const notify = (p, message, url = "/seller") =>
    createNotif({ sellerId: p.sellerId, productId: p._id, message, url });

  const isStocked = (p) => p.status === "approved" && p.stock > 1;

  // reviewedEdit: the version on the admin's screen (useReviewedEdit). The server
  // refuses when the seller has changed the listing since.
  async function approve(p, reviewedEdit) {
    await updateStatus({ id: p._id, status: "approved", reviewedEdit });
    await notify(p, m.adminApproveMsg({ title: p.title }), `/products/${p._id}`);
  }

  async function reject(p, reason) {
    const why = reason.trim();
    await updateStatus({ id: p._id, status: "rejected", notes: why });
    // In Kurdish, matching the Kurdish reasons the seller reads.
    await notify(p, m.adminRejectMsg({ title: p.title, reason: why }, { locale: "ckb" }), `/seller/products/${p._id}/edit?from=rejection`);
  }

  async function setPending(p) {
    await updateStatus({ id: p._id, status: "pending" });
  }

  async function returnUnit(p) {
    await returnUnitMutation({ id: p._id });
  }

  // Back to live: a sold unit entry goes back into its listing's stock.
  async function makeLive(p, reviewedEdit) {
    if (p.soldFromId && (p.status === "sold" || p.status === "paid")) return returnUnit(p);
    return approve(p, reviewedEdit);
  }

  // ownProfit: our profit, for products of our own stock (fee deal "own").
  async function markSold(p, salePrice, ownProfit) {
    if (isStocked(p)) {
      await markUnitSoldMutation({ id: p._id, status: "sold", salePrice, ownProfit });
      await notify(p, m.adminSoldMsg({ title: p.title }));
      return;
    }
    await updateStatus({ id: p._id, status: "sold", dateSold: new Date().toISOString(), salePrice, ownProfit });
    await notify(p, m.adminSoldMsg({ title: p.title }));
  }

  async function markPaid(p, salePrice, ownProfit) {
    if (isStocked(p)) {
      await markUnitSoldMutation({ id: p._id, status: "paid", salePrice, ownProfit });
      await notify(p, m.adminPaidMsg({ title: p.title }));
      return;
    }
    await updateStatus({ id: p._id, status: "paid", dateSold: p.status === "sold" ? undefined : new Date().toISOString(), salePrice, ownProfit });
    await notify(p, m.adminPaidMsg({ title: p.title }));
  }

  // Several of one seller's sales paid together (Fees page checklist). The
  // server keeps their receipt and takes it off the sales left unpaid.
  async function markFeesPaid(items) {
    await markFeesPaidMutation({ ids: items.map((p) => p._id) });
    for (const p of items) {
      await notify(p, m.adminPaidMsg({ title: p.title }));
    }
  }

  // Points a sale at a receipt the seller sent for another sale (no upload).
  async function linkFeeReceipt(p, from) {
    await linkFeeReceiptMutation({ id: p._id, fromId: from._id });
  }

  async function resolveDelete(p, action) {
    await resolveDeleteRequest({ id: p._id, action });
    if (action === "approve") {
      await notify(p, m.adminDeleteApprovedMsg({ title: p.title }));
    } else if (action === "reject") {
      await notify(p, m.adminDeleteRejectedMsg({ title: p.title }));
    } else {
      await notify(p, m.adminSoldMsg({ title: p.title }));
    }
  }

  async function remove(p) {
    await removeProduct({ id: p._id });
  }

  async function sponsor(p, { until, position }) {
    await setFeaturedMutation({ id: p._id, featured: true, featuredUntil: until, featuredPosition: position ?? undefined });
  }

  async function unsponsor(p) {
    await setFeaturedMutation({ id: p._id, featured: false });
  }

  async function saveDetails(p, next, reviewedEdit) {
    await updateDetails({ id: p._id, ...next, reviewedEdit });
  }

  async function setMainPhoto(p, i) {
    await updatePhotos({ id: p._id, mainPhotoIndex: i });
  }

  async function removePhoto(p, i) {
    const photos = p.photos.filter((_, j) => j !== i);
    const main = p.mainPhotoIndex ?? 0;
    const mainPhotoIndex = main === i ? undefined : main > i ? main - 1 : main;
    await updatePhotos({ id: p._id, photos, mainPhotoIndex });
  }

  async function addPhotos(p, urls) {
    await updatePhotos({ id: p._id, photos: [...(p.photos ?? []), ...urls] });
  }

  async function swapPhoto(p, i, oldUrl, newUrl, turns) {
    await replacePhoto({ id: p._id, index: i, oldUrl, newUrl, turns });
  }

  async function swapCroppedPhoto(p, i, oldUrl, newUrl) {
    await replacePhoto({ id: p._id, index: i, oldUrl, newUrl });
  }

  // Sold outside Mndallan: hidden, no fee; the seller is told why (in
  // Kurdish, like rejections).
  async function markSoldElsewhere(p) {
    await soldElsewhereMutation({ id: p._id });
    await notify(p, m.adminSoldElsewhereMsg({ title: p.title }, { locale: "ckb" }));
  }

  async function setStoryCrop(p, crop) {
    await setStoryCropMutation({ id: p._id, crop });
  }

  return {
    approve, reject, setPending, makeLive, returnUnit, markSold, markPaid, markFeesPaid, linkFeeReceipt, resolveDelete, remove,
    sponsor, unsponsor, saveDetails, setMainPhoto, removePhoto, addPhotos, swapPhoto, swapCroppedPhoto, setStoryCrop, markSoldElsewhere, isStocked,
  };
}
