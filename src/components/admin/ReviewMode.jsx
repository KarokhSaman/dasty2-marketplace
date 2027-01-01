import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { rotatePhoto, cropPhoto } from "@/lib/rotateImage";
import PhotoCropSheet from "@/components/admin/PhotoCropSheet";
import { useImageUpload } from "@/lib/useImageUpload";
import * as m from "@/paraglide/messages";
import { errorMessage } from "@/lib/errors";
import { photoProps } from "@/lib/images";
import { lockScroll } from "@/lib/scrollLock";
import { useProductActions } from "@/components/admin/useProductActions";
import { useReviewedEdit } from "@/components/admin/useReviewedEdit";
import { RejectBox } from "@/components/admin/ProductPanel";
import { BrandPicker, CategoryPicker } from "@/components/admin/choices";
import { brandFitsCategory } from "@/lib/brands";
import BoughtFor from "@/components/ui/BoughtFor";
import { StoreTag, NoWhatsappTag, Code, Segmented, AmountInput, btn, fmtIQD, inputCls, labelCls, useToast, waLink, waNumber, fmtPhone, IconX, IconCheck, IconRotate, IconStar, IconTrash, IconCrop, IconScissors, IconWhatsApp, tip, IconPhone } from "@/components/admin/ui";
import { combinedApprovalMessage } from "@/components/admin/approvalMessage";
import { rejectionMessage, reasonKey } from "@/components/admin/rejectionMessage";
import { StoryCropSheet } from "@/components/admin/ProductPanel";

const CONDITION = { new: () => m.conditionNew(), likenew: () => m.conditionLikeNew(), used: () => m.conditionUsed() };

// New products one at a time: big photos, the facts that matter, then Approve
// or Reject. On phones the photo can be swiped right (approve) or left (reject).
// Keys on a laptop: A approve, R reject, ← → photos, Esc close. The photo
// shown can be rotated, made the main one or deleted before deciding.
// WhatsApp button for one seller: all their approved posts in one message.
// A seller marked "No WhatsApp" gets a Call button instead.
function SendButton({ seller, onSent }) {
  const { items } = seller;
  const sent = items.every((a) => a.sent);
  if (seller.noWa) {
    return <a href={`tel:${seller.phone}`} onClick={() => onSent(items)} className={`${btn(sent ? "outline" : "dark", "sm")} shrink-0`} {...tip(sent ? "Called" : "Call")}>{sent ? <IconCheck className="w-4 h-4" /> : <IconPhone className="w-4 h-4" />}</a>;
  }
  return (
    <a href={waLink(seller.phone, seller.message ?? combinedApprovalMessage(items))} target="_blank" rel="noopener noreferrer"
      onClick={() => onSent(items)} className={`${btn(sent ? "outline" : "wa", "sm")} shrink-0`} {...tip(sent ? "Sent" : "Send on WhatsApp")}>
      {sent ? <IconCheck className="w-4 h-4" /> : <IconWhatsApp className="w-4 h-4" />}
    </a>
  );
}

export default function ReviewMode({ queue, onClose }) {
  const actions = useProductActions();
  const toast = useToast();
  const [ids] = useState(() => queue.map((p) => p._id));
  const [index, setIndex] = useState(0);
  const [photo, setPhoto] = useState(() => queue[0]?.mainPhotoIndex ?? 0);
  const [turns, setTurns] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [trimming, setTrimming] = useState(false); // cutting the photo itself, not the story frame
  const upload = useImageUpload();
  const live = useQuery(api.products.getAll);
  const accounts = useQuery(api.users.getAll);
  const noWaPhones = useMemo(() => new Set((accounts ?? []).filter((s) => s.noWhatsapp).map((s) => waNumber(s.phone))), [accounts]);
  const isNoWa = (phone) => !!phone && noWaPhones.has(waNumber(phone));
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState({ approved: 0, rejected: 0 });
  // Posts passed over this session. They stay pending, so they come back in the
  // next review; the count is just for the running tally.
  const [skipped, setSkipped] = useState(0);
  // Posts approved in this session, for the seller's WhatsApp message; `sent`
  // once its button was tapped.
  const [approvedList, setApprovedList] = useState([]);
  const markSent = (items) => setApprovedList((list) => list.map((a) => (items.some((x) => x.id === a.id) ? { ...a, sent: true } : a)));
  // Rejected posts: one message each, since each has its own reason and fix.
  const [rejectedList, setRejectedList] = useState([]);
  const markRejectSent = (items) => setRejectedList((list) => list.map((a) => (items.some((x) => x.id === a.id) ? { ...a, sent: true } : a)));
  const [lastDecision, setLastDecision] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const [mounted, setMounted] = useState(false);
  const swipe = useRef(null);
  const [dx, setDx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null); // { title, category, brand, condition, boughtFor, description }

  // Live copies, so photo edits show at once; the queue is the fallback.
  const byId = Object.fromEntries(queue.map((p) => [p._id, p]));
  for (const x of live ?? []) if (byId[x._id]) byId[x._id] = x;
  const p = byId[ids[index]];
  const review = useReviewedEdit(p);
  const total = ids.length;

  // One row and one message per seller.
  const sellers = [];
  for (const a of [...approvedList].reverse()) {
    const key = waNumber(a.sellerPhone);
    let s = sellers.find((x) => x.key === key);
    if (!s) sellers.push(s = { key, name: a.sellerName, phone: a.sellerPhone, noWa: isNoWa(a.sellerPhone), items: [] });
    s.items.push(a);
  }
  // One message per seller and reason: their posts rejected for the same
  // reason(s) go in one message; different reasons need different fixes, so
  // they stay apart. Posts already messaged don't join a new message.
  const rejections = [];
  for (const a of [...rejectedList].reverse()) {
    const key = `${waNumber(a.sellerPhone)}|${reasonKey(a.reason)}|${a.sent ? "sent" : "new"}`;
    let g = rejections.find((x) => x.key === key);
    if (!g) rejections.push(g = { key, name: a.sellerName, phone: a.sellerPhone, noWa: isNoWa(a.sellerPhone), reason: a.reason, items: [] });
    g.items.push(a);
  }
  for (const g of rejections) g.message = rejectionMessage(g.items, g.reason);
  // The group the post just rejected is in, and how many of that seller's
  // posts are still to review (wait for them, so one message covers all).
  const lastRejection = rejectedList[0] && rejections.find((g) => g.items.some((a) => a.id === rejectedList[0].id));
  const moreFromRejected = rejectedList[0] ? ids.slice(index).filter((id) => waNumber(byId[id]?.sellerPhone) === waNumber(rejectedList[0].sellerPhone)).length : 0;
  const unsentSellers = new Set([
    ...sellers.filter((s) => s.items.some((a) => !a.sent)).map((s) => s.key),
    ...rejectedList.filter((a) => !a.sent).map((a) => waNumber(a.sellerPhone)),
  ]).size;
  // The seller just approved, and how many of their posts are still to review.
  const lastKey = approvedList[0] && waNumber(approvedList[0].sellerPhone);
  const lastSeller = sellers.find((s) => s.key === lastKey);
  const moreFromLast = lastKey ? ids.slice(index).filter((id) => waNumber(byId[id]?.sellerPhone) === lastKey).length : 0;
  const left = total - done.approved - done.rejected;
  const close = () => { if (unsentSellers > 0 && !leaving) setLeaving(true); else onClose(); };

  useEffect(() => setMounted(true), []);
  useEffect(() => lockScroll(), []);

  // Each product opens on its main photo, with its details not being edited.
  useEffect(() => { setPhoto(byId[ids[index]]?.mainPhotoIndex ?? 0); setTurns(0); setConfirmDel(false); setCropping(false); setTrimming(false); setEditing(false); setDraft(null); }, [index]);

  // Detail fixes made during review. Saved with "Save" or together with Approve.
  const startEdit = () => {
    setDraft({ title: p.title, category: p.category, brand: p.brand ?? "", condition: p.storeId ? "new" : p.condition, boughtFor: p.boughtFor ?? 0, description: p.description ?? "" });
    setEditing(true);
  };
  const dirty = !!draft && !!p && (
    draft.title.trim() !== p.title || draft.category !== p.category ||
    (draft.brand || "") !== (p.brand ?? "") || draft.condition !== (p.storeId ? "new" : p.condition) ||
    draft.boughtFor !== (p.boughtFor ?? 0) || draft.description.trim() !== (p.description ?? "").trim());
  const liveBrands = useQuery(api.products.listBrands, draft?.category ? { category: draft.category } : "skip");
  const brandCounts = useMemo(() => Object.fromEntries((liveBrands ?? []).map((b) => [b.brand, b.count])), [liveBrands]);
  async function saveDraft() {
    if (!draft.title.trim()) throw new Error("Title is required");
    await actions.saveDetails(p, {
      title: draft.title.trim(), category: draft.category, brand: draft.brand || undefined,
      condition: draft.condition, description: draft.description.trim(), price: p.price, boughtFor: draft.boughtFor || null,
    }, review.reviewedEdit);
  }
  useEffect(() => { setTurns(0); setConfirmDel(false); }, [photo]);
  const count = p?.photos?.length ?? 0;
  useEffect(() => { if (count && photo > count - 1) setPhoto(count - 1); }, [count, photo]);

  function next() { setIndex((i) => i + 1); setRejecting(false); setDx(0); }

  async function photoAction(fn, done) {
    setPhotoBusy(true);
    try { await fn(); toast(done); }
    catch (err) { toast(errorMessage(err, "Could not change the photo"), "error"); }
    finally { setPhotoBusy(false); }
  }
  const saveRotation = () => photoAction(async () => {
    const url = p.photos[photo];
    const newUrl = await upload(await rotatePhoto(url, turns));
    await actions.swapPhoto(p, photo, url, newUrl, turns);
    setTurns(0);
  }, "Photo rotated");
  const makeMain = () => photoAction(() => actions.setMainPhoto(p, photo), "Main photo changed");
  const deletePhoto = () => photoAction(async () => { setConfirmDel(false); await actions.removePhoto(p, photo); }, "Photo deleted");

  async function decide(kind, reason) {
    if (!p || busy) return;
    if (kind === "approve" && review.changed) {
      setDx(0);
      toast("The seller changed this post. Check the new version first.", "error");
      return;
    }
    setBusy(true);
    try {
      if (kind === "approve" && dirty) await saveDraft();
      if (kind === "approve") {
        await actions.approve(p, review.reviewedEdit);
        if (p.sellerPhone) setApprovedList((list) => [{ id: p._id, seq: p.seq, title: p.title, sellerName: p.sellerName, sellerPhone: p.sellerPhone, sent: false }, ...list]);
      }
      else {
        await actions.reject(p, reason);
        if (p.sellerPhone) setRejectedList((list) => [{ id: p._id, seq: p.seq, title: p.title, sellerName: p.sellerName, sellerPhone: p.sellerPhone, reason: reason.trim(), sent: false }, ...list]);
      }
      setLastDecision(kind);
      setDone((d) => ({ ...d, [kind === "approve" ? "approved" : "rejected"]: d[kind === "approve" ? "approved" : "rejected"] + 1 }));
      toast(kind === "approve" ? `${dirty ? "Saved and approved" : "Approved"} ${p.seq ?? ""}` : `Rejected ${p.seq ?? ""}`);
      next();
    } catch (err) {
      toast(errorMessage(err, "Something went wrong"), "error");
    } finally {
      setBusy(false);
    }
  }

  // Pass over a post without a decision: it stays pending and comes back in the
  // next review. Nothing is saved.
  function skip() {
    if (!p || busy) return;
    setLastDecision("skip");
    setSkipped((n) => n + 1);
    toast(`Skipped ${p.seq ?? ""} — still in To review`);
    next();
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.("input, textarea")) return;
      // a cropper is open on top: its own keys only (Esc closes it)
      if (cropping || trimming) return;
      if (e.key === "Escape") close();
      else if (!p) return;
      else if (e.key === "a" || e.key === "A") decide("approve");
      else if (e.key === "r" || e.key === "R") setRejecting((v) => !v);
      else if (e.key === "s" || e.key === "S") skip();
      else if (e.key === "ArrowRight") setPhoto((i) => Math.min(i + 1, (p.photos?.length ?? 1) - 1));
      else if (e.key === "ArrowLeft") setPhoto((i) => Math.max(i - 1, 0));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // Swipe on the photo. Direction is physical: right = approve in every language.
  const onDown = (e) => { if (busy || turns || confirmDel || photoBusy || editing || cropping || trimming) return; swipe.current = e.clientX; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const onMove = (e) => { if (swipe.current != null) setDx(e.clientX - swipe.current); };
  const onUp = () => {
    if (swipe.current == null) return;
    swipe.current = null;
    if (dx > 100) decide("approve");
    else if (dx < -100) { setRejecting(true); setDx(0); }
    else setDx(0);
  };

  if (!mounted) return null;

  const photos = p?.photos ?? [];
  const checks = p ? [
    [photos.length >= 2, photos.length >= 2 ? `${photos.length} photos` : "Only one photo"],
    [!!p.brand, p.brand ? `Brand: ${p.brand}` : "No brand chosen"],
    [(p.description ?? "").trim().length >= 15, (p.description ?? "").trim().length >= 15 ? "Has a description" : "Very short description"],
  ] : [];

  return createPortal(
    <div className="adm-scope fixed inset-0 z-[85] bg-adm-bg text-adm-ink flex flex-col" role="dialog" aria-modal="true" aria-label="Review new products">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-adm-line shrink-0" style={{ marginTop: "env(safe-area-inset-top, 0px)" }}>
        <button type="button" onClick={close} aria-label="Close review" className="w-9 h-9 rounded-xl border border-adm-line bg-adm-surface grid place-items-center"><IconX className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">
          <p className="text-[14.5px] font-bold">Review new products</p>
          <p className="text-[11.5px] text-adm-fade tabular-nums">{Math.min(index + 1, total)} of {total}</p>
        </div>
        <div className="w-24 h-1.5 rounded-full bg-adm-line overflow-hidden">
          <div className="h-full bg-adm-accent transition-[width] duration-300" style={{ width: `${(index / Math.max(total, 1)) * 100}%` }} />
        </div>
      </div>

      {leaving && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 border-b border-adm-line bg-st-pending-bg shrink-0">
          <p className="flex-1 min-w-[140px] text-[12.5px] font-semibold">{unsentSellers} {unsentSellers === 1 ? "seller" : "sellers"} not messaged yet</p>
          {p && <button type="button" onClick={() => { setIndex(total); setLeaving(false); }} className={`${btn("dark", "sm")} shrink-0`}>See messages</button>}
          <button type="button" onClick={onClose} className={`${btn("outline", "sm")} shrink-0`}>Close anyway</button>
        </div>
      )}

      {review.changed && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 border-b border-adm-line bg-st-pending-bg shrink-0">
          <p className="flex-1 min-w-[140px] text-[12.5px] font-semibold">The seller just changed this post. Check the new version before you approve it.</p>
          <button type="button" onClick={() => { review.accept(); setEditing(false); setDraft(null); }} className={`${btn("dark", "sm")} shrink-0`}>I checked it</button>
        </div>
      )}

      {p && lastDecision === "reject" && rejections.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 border-b border-adm-line bg-st-rejected-bg shrink-0">
          <IconX className="w-4 h-4 text-st-rejected shrink-0" />
          <p className="flex-1 min-w-[140px] text-[12.5px] font-semibold truncate">Rejected {rejectedList[0].seq ? `#${rejectedList[0].seq}` : ""} · {rejectedList[0].sellerName}</p>
          {moreFromRejected > 0 ? (
            <p className="text-[12px] font-semibold text-adm-soft shrink-0">{moreFromRejected} more from this seller</p>
          ) : lastRejection && (
            <SendButton seller={lastRejection} onSent={markRejectSent} label="Send message" />
          )}
        </div>
      )}

      {p && lastDecision === "skip" && (
        <div className="flex items-center gap-x-3 px-4 py-2 border-b border-adm-line bg-adm-sunk shrink-0">
          <p className="flex-1 min-w-0 text-[12.5px] font-semibold text-adm-soft truncate">Skipped — it stays in To review for next time</p>
        </div>
      )}

      {p && lastDecision !== "reject" && lastDecision !== "skip" && approvedList[0] && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 border-b border-adm-line bg-st-approved-bg shrink-0">
          <IconCheck className="w-4 h-4 text-st-approved shrink-0" />
          <p className="flex-1 min-w-[140px] text-[12.5px] font-semibold truncate">Approved {approvedList[0].seq ? `#${approvedList[0].seq}` : ""} · {approvedList[0].sellerName}</p>
          {moreFromLast > 0 ? (
            <p className="text-[12px] font-semibold text-adm-soft shrink-0">{moreFromLast} more from this seller</p>
          ) : (
            <SendButton seller={lastSeller} onSent={markSent} label="Send message" />
          )}
        </div>
      )}

      {!p ? (
        <div className="flex-1 overflow-y-auto overflow-x-hidden grid place-items-center px-4 py-8 text-center">
          {/* min-w-0: a long one-line reason must not widen the column past the screen */}
          <div className="space-y-3 w-full max-w-sm min-w-0">
            <div className="mx-auto w-16 h-16 rounded-full bg-st-approved-bg text-st-approved grid place-items-center"><IconCheck className="w-8 h-8" /></div>
            <p className="text-[19px] font-bold">{left > 0 ? "Messages to send" : "All caught up"}</p>
            <p className="text-[13.5px] text-adm-soft">{done.approved} approved · {done.rejected} rejected{skipped > 0 ? ` · ${skipped} skipped` : ""}{left > 0 ? ` · ${left} still to review` : ""}. Sellers have been notified.</p>
            {approvedList.length > 0 && (
              <div className="text-start rounded-2xl border border-adm-line bg-adm-surface divide-y divide-adm-line">
                <p className="px-3.5 py-2.5 text-[12px] font-bold text-adm-soft">Send each seller the approval message</p>
                {sellers.map((c) => (
                  <div key={c.key} className="flex items-center gap-3 px-3.5 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13.5px] font-semibold truncate">{c.name}</p>
                      {c.items.length === 1
                        ? <p className="text-[12px] text-adm-fade truncate">{c.items[0].seq ? `#${c.items[0].seq} · ` : ""}{c.items[0].title}</p>
                        : <p className="text-[12px] text-adm-fade">{c.items.length} posts · {c.items.map((a) => (a.seq ? `#${a.seq}` : a.title)).join(", ")}</p>}
                    </div>
                    <SendButton seller={c} onSent={markSent} />
                  </div>
                ))}
              </div>
            )}
            {rejections.length > 0 && (
              <div className="text-start rounded-2xl border border-adm-line bg-adm-surface divide-y divide-adm-line">
                <p className="px-3.5 py-2.5 text-[12px] font-bold text-adm-soft">Tell each seller why, and how to fix it</p>
                {rejections.map((c) => (
                  <div key={c.key} className="flex items-center gap-3 px-3.5 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13.5px] font-semibold truncate">{c.name}</p>
                      {c.items.length === 1
                        ? <p className="text-[12px] text-adm-fade truncate">{c.items[0].seq ? `#${c.items[0].seq} · ` : ""}{c.items[0].title}</p>
                        : <p className="text-[12px] text-adm-fade">{c.items.length} posts · {c.items.map((a) => (a.seq ? `#${a.seq}` : a.title)).join(", ")}</p>}
                      <p dir="auto" className="text-[12px] text-st-rejected line-clamp-2 break-words">{c.reason}</p>
                    </div>
                    <SendButton seller={c} onSent={markRejectSent} />
                  </div>
                ))}
              </div>
            )}
            <button type="button" onClick={close} className={`${btn("dark", "lg")} w-full`}>Done</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
            <div className="max-w-5xl mx-auto p-4 lg:p-6 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <div>
                <div className="relative aspect-square rounded-2xl overflow-hidden bg-adm-sunk select-none touch-pan-y"
                  onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                  style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 30}deg)` : undefined, transition: swipe.current == null ? "transform 180ms ease" : "none" }}>
                  {photos[photo] && <img {...photoProps(photos[photo], 900)} alt="" draggable={false} className="w-full h-full object-cover pointer-events-none transition-transform duration-200" style={turns ? { transform: `rotate(${turns * 90}deg)` } : undefined} />}
                  {photo === (p.mainPhotoIndex ?? 0) && <span className="absolute top-3 end-3 text-[11px] font-bold bg-adm-accent text-white rounded-full px-2.5 py-0.5">Main</span>}
                  {photoBusy && <div className="absolute inset-0 grid place-items-center bg-black/35"><span className="w-8 h-8 border-2 border-white/40 border-t-white rounded-full animate-spin" /></div>}
                  <span className="absolute top-4 start-4 px-3 py-1 rounded-lg border-[3px] border-st-approved text-st-approved bg-adm-surface/80 font-black tracking-widest text-[16px] -rotate-12" style={{ opacity: Math.max(0, Math.min(1, dx / 100)) }}>APPROVE</span>
                  <span className="absolute top-4 end-4 px-3 py-1 rounded-lg border-[3px] border-st-rejected text-st-rejected bg-adm-surface/80 font-black tracking-widest text-[16px] rotate-12" style={{ opacity: Math.max(0, Math.min(1, -dx / 100)) }}>REJECT</span>
                  {photos.length > 1 && (
                    <span className="absolute bottom-3 end-3 text-[11px] font-bold bg-black/55 text-white rounded-full px-2 py-0.5 tabular-nums">{photo + 1}/{photos.length}</span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-2.5">
                  {confirmDel ? (
                    <>
                      <span className="flex-1 text-[13px] font-semibold">Delete this photo?</span>
                      <button type="button" disabled={photoBusy} onClick={deletePhoto} className={btn("primary", "sm")}><IconTrash className="w-4 h-4" /> Delete</button>
                      <button type="button" onClick={() => setConfirmDel(false)} className={btn("outline", "sm")}>{m.adminCancel()}</button>
                    </>
                  ) : turns ? (
                    <>
                      <button type="button" onClick={() => setTurns((t) => (t + 1) % 4)} className={btn("outline", "sm")} {...tip("Rotate again")}><IconRotate className="w-4 h-4" /></button>
                      <button type="button" disabled={photoBusy} onClick={saveRotation} className={btn("dark", "sm")} {...tip("Save rotation")}><IconCheck className="w-4 h-4" /></button>
                      <button type="button" onClick={() => setTurns(0)} className={btn("ghost", "sm")} {...tip(m.adminCancel())}><IconX className="w-4 h-4" /></button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={photoBusy} onClick={() => setTurns(1)} className={btn("outline", "sm")} {...tip("Rotate")}><IconRotate className="w-4 h-4" /></button>
                      <button type="button" disabled={photoBusy} onClick={() => setTrimming(true)} className={btn("outline", "sm")} {...tip("Crop")}><IconScissors className="w-4 h-4" /></button>
                      {photo === (p.mainPhotoIndex ?? 0) ? (
                        <button type="button" disabled={photoBusy} onClick={() => setCropping(true)} className={btn("outline", "sm")} {...tip("Story crop")}><IconCrop className="w-4 h-4" /></button>
                      ) : (
                        <button type="button" disabled={photoBusy} onClick={makeMain} className={btn("outline", "sm")} {...tip("Make main")}><IconStar className="w-4 h-4" /></button>
                      )}
                      {photos.length > 1 && (
                        <button type="button" disabled={photoBusy} onClick={() => setConfirmDel(true)} className={`${btn("ghost", "sm")} ms-auto text-st-rejected`} aria-label="Delete photo"><IconTrash className="w-4 h-4" /></button>
                      )}
                    </>
                  )}
                </div>
                {photos.length > 1 && (
                  <div className="flex gap-2 mt-2.5 overflow-x-auto scrollbar-hide">
                    {photos.map((u, i) => (
                      <button key={u + i} type="button" onClick={() => setPhoto(i)} aria-label={`Photo ${i + 1}`}
                        className={`relative w-14 h-14 shrink-0 rounded-xl overflow-hidden ring-2 ${i === photo ? "ring-adm-accent" : "ring-transparent"}`}>
                        <img {...photoProps(u, 120)} alt="" className="w-full h-full object-cover" />
                        {i === (p.mainPhotoIndex ?? 0) && <span className="absolute inset-x-0 bottom-0 bg-adm-accent text-white text-[9px] font-bold text-center leading-4">Main</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap text-[12px] text-adm-fade">
                  {p.seq && <Code>{p.seq}</Code>}
                  {p.storeId && <StoreTag />}
                  <span>{new Date(p.dateAdded).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                </div>
                {!editing && (
                  <div className="flex items-start gap-2">
                    <h2 className="flex-1 min-w-0 text-[21px] font-bold leading-tight tracking-[-0.01em]">{p.title}</h2>
                    <button type="button" onClick={startEdit} className={`${btn("outline", "sm")} shrink-0`}>Edit details</button>
                  </div>
                )}
                <div>
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <span className="text-[24px] font-bold text-adm-accent tabular-nums" dir="ltr">{fmtIQD(p.price)} IQD</span>
                    <span className="text-[13px] text-adm-soft">{m.adminProfitLabel()} {fmtIQD(p.profit)}</span>
                  </div>
                  {/* as buyers will see it */}
                  <BoughtFor product={draft ? { ...p, boughtFor: draft.boughtFor } : p} className="mt-1" />
                </div>
                {editing && draft && (
                  <div className="rounded-2xl border border-adm-line bg-adm-surface p-3.5 space-y-3">
                    <div>
                      <label htmlFor="rv-title" className={labelCls}>{m.fieldTitle()}</label>
                      <input id="rv-title" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className={inputCls} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className={labelCls}>{m.fieldCategory()}</p>
                        <CategoryPicker value={draft.category}
                          onChange={(c) => setDraft((d) => ({ ...d, category: c, brand: brandFitsCategory(d.brand, c) ? d.brand : "" }))} />
                      </div>
                      <div>
                        <p className={labelCls}>{m.fieldBrand()}</p>
                        <BrandPicker category={draft.category} counts={brandCounts} value={draft.brand}
                          onChange={(b) => setDraft((d) => ({ ...d, brand: b }))} />
                      </div>
                    </div>
                    <div>
                      <p className={labelCls}>{m.fieldCondition()}</p>
                      <Segmented size="sm" value={draft.condition} onChange={(v) => !p.storeId && setDraft((d) => ({ ...d, condition: v }))}
                        options={Object.entries(CONDITION).map(([value, label]) => ({ value, label: label() }))} />
                    </div>
                    {!p.storeId && (
                      <div>
                        <label htmlFor="rv-paid" className={labelCls}>Bought for (IQD)</label>
                        <AmountInput id="rv-paid" value={draft.boughtFor} onChange={(n) => setDraft((d) => ({ ...d, boughtFor: n }))} />
                      </div>
                    )}
                    <div>
                      <label htmlFor="rv-desc" className={labelCls}>{m.fieldDescription()}</label>
                      <textarea id="rv-desc" rows={4} dir="auto" value={draft.description}
                        onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                        className={`${inputCls} h-auto py-2.5 resize-y`} />
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={!dirty || busy}
                        onClick={async () => { setBusy(true); try { await saveDraft(); toast("Changes saved"); setEditing(false); setDraft(null); } catch (err) { toast(errorMessage(err, "Could not save"), "error"); } finally { setBusy(false); } }}
                        className={`${btn("dark", "sm")} flex-1`}>Save</button>
                      <button type="button" onClick={() => { setEditing(false); setDraft(null); }} className={`${btn("outline", "sm")} flex-1`}>{m.adminCancel()}</button>
                    </div>
                    {dirty && <p className="text-[11.5px] text-adm-fade">Approve also saves these changes.</p>}
                  </div>
                )}
                {!editing && <div className="grid grid-cols-2 gap-2">
                  {[["Category", p.category], ["Brand", p.brand || "—"], ["Condition", CONDITION[p.condition]?.() ?? p.condition], ["City", p.city || "—"]].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-adm-line bg-adm-surface px-3 py-2">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-adm-fade">{k}</p>
                      <p className="text-[13.5px] font-semibold truncate">{v}</p>
                    </div>
                  ))}
                </div>}
                <div className="rounded-xl border border-adm-line bg-adm-surface px-3 py-2.5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="flex items-center gap-1.5 min-w-0">
                      <bdi className="text-[13.5px] font-semibold truncate">{p.sellerName}</bdi>
                      {isNoWa(p.sellerPhone) && <NoWhatsappTag />}
                    </p>
                    <p className="text-[12px] text-adm-soft tabular-nums" dir="ltr">{fmtPhone(p.sellerPhone)}</p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {checks.map(([ok, text]) => (
                    <p key={text} className="flex items-center gap-2 text-[12.5px]">
                      <span className={`w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold ${ok ? "bg-st-approved-bg text-st-approved" : "bg-st-pending-bg text-st-pending"}`}>{ok ? "✓" : "!"}</span>
                      <span className="text-adm-soft">{text}</span>
                    </p>
                  ))}
                </div>
                {!editing && p.description && <p className="text-[13.5px] text-adm-soft leading-relaxed whitespace-pre-line">{p.description}</p>}
                {rejecting && <RejectBox busy={busy} onCancel={() => setRejecting(false)} onReject={(why) => decide("reject", why)} />}
              </div>
            </div>
          </div>

          {!rejecting && (
            <div className="shrink-0 border-t border-adm-line bg-adm-bg px-4 pt-3 max-w-5xl w-full mx-auto"
              style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" disabled={busy} onClick={() => setRejecting(true)} className={`${btn("danger", "lg")}`}>
                  {m.adminReject()} <kbd className="max-lg:hidden text-[10px] border border-current rounded px-1 opacity-60">R</kbd>
                </button>
                <button type="button" disabled={busy} onClick={() => decide("approve")} className={`${btn("approve", "lg")}`}>
                  {dirty ? "Save & approve" : m.adminApprove()} <kbd className="max-lg:hidden text-[10px] border border-current rounded px-1 opacity-60">A</kbd>
                </button>
              </div>
              <button type="button" disabled={busy} onClick={skip} className={`${btn("ghost", "sm")} w-full mt-2 text-adm-soft`}>
                Skip for now <kbd className="max-lg:hidden text-[10px] border border-current rounded px-1 opacity-60">S</kbd>
              </button>
            </div>
          )}

          {trimming && photos[photo] && (
            <PhotoCropSheet url={photos[photo]} onClose={() => setTrimming(false)}
              note={photo === (p.mainPhotoIndex ?? 0) && p.storyCrop?.url === photos[photo] ? "This photo's story crop goes back to automatic." : null}
              onSave={(part) => photoAction(async () => {
                const url = photos[photo];
                const newUrl = await upload(await cropPhoto(url, part));
                await actions.swapCroppedPhoto(p, photo, url, newUrl);
                setTrimming(false);
              }, "Photo cropped")} />
          )}

          {cropping && photos[photo] && (
            <StoryCropSheet url={photos[photo]} saved={p.storyCrop?.url === photos[photo] ? p.storyCrop : null}
              onClose={() => setCropping(false)}
              onSave={async (crop) => {
                try {
                  await actions.setStoryCrop(p, crop);
                  toast(crop ? "Story crop saved" : "Story crop back to automatic");
                  setCropping(false);
                } catch (err) {
                  toast(errorMessage(err, "Could not save the crop"), "error");
                }
              }} />
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
