// How each admin-log action is named and coloured, shared by the log page and
// the product history.
export const TONE = {
  green: "bg-st-approved-bg text-st-approved",
  red: "bg-st-rejected-bg text-st-rejected",
  blue: "bg-st-sold-bg text-st-sold",
  purple: "bg-st-paid-bg text-st-paid",
  orange: "bg-st-delete-bg text-st-delete",
  amber: "bg-st-pending-bg text-st-pending",
  grey: "bg-adm-sunk text-adm-soft",
  accent: "bg-adm-accent-soft text-adm-accent",
};

export const ACTIONS = {
  approved: ["Approved", "green"],
  rejected: ["Rejected", "red"],
  marked_sold: ["Marked sold", "blue"],
  marked_paid: ["Marked paid", "purple"],
  deleted: ["Deleted", "grey"],
  photo_removed: ["Photo removed", "orange"],
  photo_added: ["Photo added", "green"],
  photo_rotated: ["Photo rotated", "grey"],
  photo_cropped: ["Photo cropped", "grey"],
  main_photo_set: ["Main photo set", "grey"],
  story_crop_set: ["Story crop set", "grey"],
  buyer_connected: ["Buyer connected", "blue"],
  sold_elsewhere: ["Sold elsewhere", "grey"],
  story_crop_cleared: ["Story crop cleared", "grey"],
  seller_deleted: ["Seller deleted", "red"],
  seller_deactivated: ["Seller deactivated", "orange"],
  seller_activated: ["Seller activated", "green"],
  unit_returned: ["Unit returned", "green"],
  sold_reported: ["Seller says sold", "blue"],
  delete_requested: ["Delete requested", "orange"],
  delete_rejected: ["Delete declined", "grey"],
  fee_receipt_submitted: ["Payment receipt uploaded", "green"],
  fee_receipt_linked: ["Payment receipt linked", "green"],
  fee_receipt_admin_uploaded: ["Payment receipt added by admin", "green"],
  seller_fee_changed: ["Fee deal changed", "amber"],
  seller_phone_changed: ["Seller number changed", "blue"],
  seller_no_whatsapp: ["Marked: no WhatsApp", "blue"],
  seller_has_whatsapp: ["Marked: has WhatsApp", "blue"],
  phone_updated: ["Seller changed their number", "blue"],
  seller_promoted_to_admin: ["Made admin", "accent"],
  admin_demoted_to_seller: ["Made seller", "grey"],
  admin_promoted_to_super_admin: ["Made super admin", "accent"],
  super_admin_demoted_to_admin: ["Made admin", "grey"],
  admin_deleted: ["Admin deleted", "red"],
  featured: ["Sponsored", "amber"],
  unfeatured: ["Sponsor stopped", "grey"],
  offer_created: ["Offer created", "accent"],
  offer_edited: ["Offer edited", "accent"],
  template_edited: ["Message template changed", "accent"],
  template_reset: ["Message template reset", "grey"],
  offer_deactivated: ["Offer switched off", "grey"],
  offer_reactivated: ["Offer switched on", "green"],
  offer_deleted: ["Offer deleted", "red"],
  details_changed: ["Details edited", "blue"],
  title_changed: ["Title edited", "blue"],
  category_changed: ["Category edited", "blue"],
  brand_changed: ["Brand edited", "blue"],
  status_changed_to_pending: ["Moved to pending", "amber"],
  product_posted: ["Posted", "green"],
  product_edited: ["Edited", "blue"],
  product_deleted: ["Deleted", "red"],
  photos_added: ["Photos added", "purple"],
  photos_removed: ["Photos removed", "orange"],
  profile_updated: ["Profile updated", "grey"],
};

// Only sellers do these. Older entries saved the seller's name as adminName.
const SELLER_ACTIONS = new Set(["fee_receipt_submitted", "phone_updated"]);
export const byAdmin = (l) => !!(l.adminName || l.adminEmail) && !SELLER_ACTIONS.has(l.action);

// [name, colour]. hasOwn: an action called "constructor" must not find the
// one every object has.
export const actionInfo = (action) =>
  Object.hasOwn(ACTIONS, action ?? "") ? ACTIONS[action] : [(action || "").replace(/_/g, " "), "grey"];
export const actionLabel = (action) => actionInfo(action)[0];
