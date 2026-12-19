import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { getCityLabel } from "@/lib/cities";
import { errorMessage } from "@/lib/errors";
import { buyerIntroMessage, sellerHeadsUpMessage } from "@/components/admin/buyerMessages";
import {
  Panel, StatusChip, Code, Thumb, btn, fmtIQD, inputCls, labelCls, useToast, waLink, waNumber, fmtPhone, waUsername, IconWhatsApp, IconCheck,
} from "@/components/admin/ui";

const daysAgo = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : null);

// Buyers already connected for a product, newest first: when, the number if
// one was entered (tap to message them), and which admin.
export function BuyerLeads({ productId, total }) {
  const leads = useQuery(api.leads.listForProduct, productId ? { id: productId } : "skip");
  if (!leads?.length) return null;
  const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <>
    {total > leads.length && <p className="mt-1 text-[11.5px] text-adm-fade">Latest {leads.length} of {total}</p>}
    <ul className="mt-1.5 space-y-1">
      {leads.map((l) => (
        <li key={l._id} className="flex items-center gap-2 text-[12px]">
          <span className="text-adm-fade w-12 shrink-0">{day(l.createdAt)}</span>
          {waUsername(l.buyerPhone) ? (
            <span className="inline-flex items-center gap-1 font-semibold text-adm-ink" dir="ltr">{waUsername(l.buyerPhone)}</span>
          ) : l.buyerPhone ? (
            <a href={waLink(l.buyerPhone)} target="_blank" rel="noopener noreferrer" dir="ltr"
              className="inline-flex items-center gap-1 font-semibold text-adm-wa tabular-nums">
              <IconWhatsApp className="w-3.5 h-3.5" /> {fmtPhone(l.buyerPhone)}
            </a>
          ) : (
            <span className="text-adm-fade">no number entered</span>
          )}
          <span className="ms-auto text-adm-fade truncate">{l.adminName}</span>
        </li>
      ))}
    </ul>
    </>
  );
}

// A numbered step that shows a tick once done.
function Step({ n, done, title, children }) {
  return (
    <div className="rounded-2xl border border-adm-line bg-adm-surface p-2.5 space-y-2">
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <span className={`w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${done ? "bg-st-approved text-white" : "bg-adm-ink text-adm-surface"}`}>
          {done ? <IconCheck className="w-3 h-3" /> : n}
        </span>
        <span className="flex-1">{title}</span>
        {done && <span className="text-[12px] text-st-approved">Sent</span>}
      </p>
      {children}
    </div>
  );
}

const westernDigits = (raw) => String(raw ?? "").replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace(/[۰-۹]/g, (c) => "۰۱۲۳۴۵۶۷۸۹".indexOf(c));
// An Iraqi mobile number written any way: 0750 123 4567, +964 750 123 4567,
// 00964…, 964750…, with or without spaces and dashes.
const PHONE = /(?:\+|00)?(?:964[\s-]*|0)7\d{2}[\s-]*\d{3}[\s-]*\d{4}/g;

// The buyer's number in pasted text, as 07XXXXXXXXX. WhatsApp puts it in front
// of the message when the buyer isn't a saved contact ("+964 750 …: Hi").
export function findPhone(raw) {
  // The "My WhatsApp: …" line the site adds to the buyer's message wins; it
  // may be a foreign number.
  const own = westernDigits(raw).match(/(?:My WhatsApp|ژمارەی واتساپم|رقم واتسابي)\s*:\s*[\u200e\u200f]*(\+?[\d\s-]{8,20})/);
  if (own?.[1].trim().startsWith("+") && !own[1].includes("+964")) return own[1].replace(/[^\d+]/g, "");
  const m = westernDigits(raw).match(PHONE);
  if (!m) return "";
  return `0${m[0].replace(/\D/g, "").replace(/^(00)?964/, "").replace(/^0/, "")}`;
}

// The code the buyer sent, in any form ("0096", "#26-0096", "26 0096"), turned
// into a product code like "26-0096". A bare number gets this year's prefix.
// A whole pasted message works too: "Product Code: 26-0096" or "#26-0096" in it
// wins, then any other 26-0096, then the first short number ("I want 96").
// Phone numbers and WhatsApp's "[20/12/2026, 10:30]" header are skipped.
export function normalizeCode(raw) {
  const text = westernDigits(raw).replace(PHONE, " ").replace(/\d{1,2}[/.]\d{1,2}[/.]\d{2,4}/g, " ").replace(/\d{1,2}:\d{2}/g, " ");
  const tagged = text.match(/(?:code\s*:?\s*#?|#)\s*(\d{2})\s*-\s*(\d{4})(?!\d)/i);
  if (tagged) return `${tagged[1]}-${tagged[2]}`;
  const full = text.match(/(?<!\d)(\d{2})\s*[-/ ]\s*(\d{4})(?!\d)/);
  if (full) return `${full[1]}-${full[2]}`;
  const d = (text.match(/(?<!\d)\d{1,6}(?!\d)/) ?? [""])[0];
  if (!d) return "";
  if (d.length > 4) return `${d.slice(0, -4)}-${d.slice(-4)}`;
  return `${String(new Date().getFullYear()).slice(2)}-${d.padStart(4, "0")}`;
}

// What's typed survives switching to WhatsApp and back, even if the phone
// reloads the page meanwhile. Kept for 2 hours; Next buyer clears it.
const DRAFT = "dasty2-connect-buyer";
const loadDraft = () => {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null");
    return d && Date.now() - d.at < 2 * 3600000 ? d : null;
  } catch { return null; }
};
const saveDraft = (d) => { try { d ? sessionStorage.setItem(DRAFT, JSON.stringify({ ...d, at: Date.now() })) : sessionStorage.removeItem(DRAFT); } catch { /* private mode */ } };

// A buyer asked about an item: find it by its code, then send the buyer the
// seller's number and tell the seller a buyer is coming. The first message
// sent records the connection, so the product comes back for a follow-up.
export default function ConnectBuyer({ products, initial, onClose, onOpenProduct }) {
  const connect = useMutation(api.leads.connectBuyer);
  const toast = useToast();
  const [codeText, setCodeText] = useState(initial?.seq ?? "");
  const [buyer, setBuyer] = useState("");
  // The buyer number came from the pasted message (not typed by hand).
  const [buyerFromPaste, setBuyerFromPaste] = useState(false);
  useEffect(() => {
    if (initial) return;
    const d = loadDraft();
    if (d) { setCodeText(d.code ?? ""); setBuyer(d.buyer ?? ""); setBuyerFromPaste(!!d.fromPaste); }
  }, [initial]);
  useEffect(() => { if (!initial) saveDraft(codeText || buyer ? { code: codeText, buyer, fromPaste: buyerFromPaste } : null); }, [initial, codeText, buyer, buyerFromPaste]);
  const [sent, setSent] = useState({ buyer: false, seller: false });
  const recorded = useRef(null);
  const codeRef = useRef(null);
  const sellers = useQuery(api.users.getAll);

  const wanted = normalizeCode(codeText);
  const product = useMemo(() => {
    if (!wanted) return null;
    if (initial?.seq === wanted) return initial;
    return (products ?? []).find((p) => p.seq === wanted) ?? null;
  }, [products, wanted, initial]);
  const live = product?.status === "approved";
  // Words instead of a code: match titles, live items first.
  const words = /\p{L}{2,}/u.test(codeText) && !product ? codeText.trim().toLowerCase() : "";
  const matches = useMemo(() => {
    if (!words) return [];
    return (products ?? [])
      .filter((p) => ["approved", "pending", "sold"].includes(p.status) && [p.title, p.brand, p.sellerName, p.storeName].some((v) => (v ?? "").toLowerCase().includes(words)))
      .sort((a, b) => (a.status === "approved" ? 0 : 1) - (b.status === "approved" ? 0 : 1))
      .slice(0, 6);
  }, [products, words]);
  const seller = product ? sellers?.find((u) => u._id === product.sellerId) : null;
  const noWa = !!seller?.noWhatsapp;
  // A username can't open a chat by link, so "Send to buyer" opens the chat picker.
  const username = waUsername(buyer);
  const buyerNumber = username ? "" : buyer.trim();
  const buyerDigits = buyerNumber.replace(/\D/g, "");
  const buyerOk = !buyerNumber || buyerDigits.length >= 10;
  // The same buyer already connected for this item before.
  const leads = useQuery(api.leads.listForProduct, product ? { id: product._id } : "skip");
  const repeat = buyerNumber && buyerOk ? leads?.find((l) => l.buyerPhone && waNumber(l.buyerPhone) === waNumber(buyerNumber)) : null;

  // The message box: the code and, when it is in there, the buyer's number.
  function takeMessage(text) {
    setCodeText(text); recorded.current = null; setSent({ buyer: false, seller: false });
    const phone = findPhone(text);
    // A number typed by hand is never overwritten; one from an earlier paste is
    // replaced (or cleared) by the new message.
    if (phone && (!buyer || buyerFromPaste)) { setBuyer(phone); setBuyerFromPaste(true); }
    else if (!phone && buyerFromPaste) { setBuyer(""); setBuyerFromPaste(false); }
  }
  async function pasteClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) takeMessage(text.trim()); else toast("Nothing copied yet", "error");
    } catch {
      toast("Long-press the box and choose Paste", "error");
      codeRef.current?.focus();
    }
  }
  const pick = (p) => { setCodeText(p.seq); recorded.current = null; setSent({ buyer: false, seller: false }); };
  function nextBuyer() {
    setCodeText(""); setBuyer(""); setBuyerFromPaste(false); saveDraft(null); setSent({ buyer: false, seller: false }); recorded.current = null;
    codeRef.current?.focus();
  }

  async function record() {
    if (!product || recorded.current === product._id) return;
    recorded.current = product._id;
    try {
      await connect({ id: product._id, buyerPhone: username ?? (buyerNumber || undefined) });
      toast("Buyer connection recorded");
    } catch (err) {
      recorded.current = null;
      toast(errorMessage(err, "Could not record the connection"), "error");
    }
  }

  const days = product ? daysAgo(product.approvedAt ?? product.dateAdded) : null;
  // What was typed stays: only the ✕ or a swipe on the handle closes it.
  return (
    <Panel open onClose={onClose} title="Connect buyer" short closeOnBackdrop={false}>
      <div className="space-y-3">
        <div>
          <div className="flex items-end gap-2 mb-1">
            <label className={`${labelCls} !mb-0 flex-1`} htmlFor="cb-code">Buyer's message, item code or name</label>
            <button type="button" onClick={pasteClipboard} className={`${btn("outline", "sm")} shrink-0`}>Paste</button>
          </div>
          <textarea id="cb-code" ref={codeRef} value={codeText} onChange={(e) => takeMessage(e.target.value)} rows={codeText.includes("\n") ? Math.min(5, codeText.split("\n").length + 1) : 1}
            dir="auto" placeholder="Paste the buyer's message, or type 0096" autoFocus={!initial} className={`${inputCls} !h-auto py-2.5 resize-none`} />
          <p className="text-[11.5px] text-adm-fade mt-1">The item code and the buyer's number are picked out of the message.</p>
        </div>
        <div>
          <label className={labelCls} htmlFor="cb-buyer">Buyer's WhatsApp number or @username (optional)</label>
          <input id="cb-buyer" value={buyer} onChange={(e) => { setBuyer(e.target.value); setBuyerFromPaste(false); }} dir="ltr" autoCapitalize="none" autoCorrect="off"
            placeholder="0750 123 4567 or @ahmed" className={`${inputCls} ${buyerOk ? "" : "!border-st-rejected"}`} />
          <p className={`text-[11.5px] mt-1 ${buyerOk ? "text-adm-fade" : "text-st-rejected font-semibold"}`}>
            {!buyerOk ? "That number looks too short. Check it, or leave it empty."
              : buyerNumber ? <>{buyerFromPaste ? "Taken from the message: " : "Buyer: "}<span dir="ltr" className="font-semibold text-adm-ink tabular-nums">{fmtPhone(buyerNumber)}</span>. Opens their chat directly.</>
              : username
              ? "The seller gets the username to find the buyer. Send to buyer opens WhatsApp's chat list: pick the buyer's chat."
              : "Fills in the buyer's number in the message to the seller, and opens the buyer's chat directly."}
          </p>
        </div>

        {words ? (
          matches.length ? (
            <div className="rounded-2xl border border-adm-line bg-adm-surface divide-y divide-adm-line overflow-hidden">
              {matches.map((p) => (
                <button key={p._id} type="button" onClick={() => pick(p)} className="w-full flex items-center gap-2.5 p-2 text-start hover:bg-adm-sunk">
                  <Thumb src={p.photos?.[p.mainPhotoIndex ?? 0]} size={40} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-semibold truncate" dir="auto">{p.title}</span>
                    <span className="flex items-center gap-1.5 text-[11.5px] text-adm-soft"><Code>{p.seq}</Code><span dir="ltr">{fmtIQD(p.price)}</span></span>
                  </span>
                  <StatusChip status={p.status} />
                </button>
              ))}
            </div>
          ) : <p className="rounded-xl bg-adm-sunk px-3 py-2.5 text-[13px] text-adm-soft">No item matches “<bdi>{codeText.trim()}</bdi>”.</p>
        ) : wanted && !product && (
          <p className="rounded-xl bg-adm-sunk px-3 py-2.5 text-[13px] text-adm-soft">No product with code <b dir="ltr">#{wanted}</b>. Try the item's name instead.</p>
        )}

        {product && (
          <>
            <button type="button" onClick={() => onOpenProduct?.(product)}
              className="w-full flex gap-3 items-center text-start rounded-2xl border border-adm-line bg-adm-surface p-2.5">
              <Thumb src={product.photos?.[product.mainPhotoIndex ?? 0]} size={64} />
              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="flex items-center gap-2"><StatusChip status={product.status} /><Code>{product.seq}</Code></div>
                <p className="text-[14px] font-bold truncate" dir="auto">{product.title}</p>
                <p className="text-[12px] text-adm-soft">
                  <b className="text-adm-ink" dir="ltr">{fmtIQD(product.price)} IQD</b>
                  {product.city ? ` · ${getCityLabel(product.city, "en")}` : ""}
                  {days != null ? ` · posted ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}` : ""}
                </p>
              </div>
            </button>

            <div className="rounded-xl bg-adm-sunk px-3 py-2.5 text-[12.5px] space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-adm-fade shrink-0">Seller</span>
                <bdi className="font-semibold truncate">{product.sellerName}{product.storeName ? ` · ${product.storeName}` : ""}</bdi>
                <span dir="ltr" className="ms-auto tabular-nums shrink-0">{fmtPhone(product.sellerPhone)}</span>
              </div>
              {noWa && (
                <p className="rounded-lg bg-st-delete-bg text-st-delete px-2.5 py-1.5 font-semibold">This seller has no WhatsApp. The buyer gets the number to call; call the seller yourself.</p>
              )}
              {product.leadCount ? (
                <details className="group">
                  <summary dir="ltr" className="cursor-pointer list-none text-adm-soft text-end">
                    {product.leadCount} buyer{product.leadCount === 1 ? "" : "s"} connected before <span className="text-adm-accent font-semibold group-open:hidden">· Show</span>
                  </summary>
                  <BuyerLeads productId={product._id} total={product.leadCount} />
                </details>
              ) : null}
            </div>

            {repeat && (
              <p className="rounded-xl bg-st-pending-bg text-st-pending px-3 py-2.5 text-[12.5px] font-semibold">
                This buyer was already connected for this item on {new Date(repeat.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}. Sending again records a second connection.
              </p>
            )}

            {!live && (
              <p className="rounded-xl bg-st-pending-bg text-st-pending px-3 py-2.5 text-[12.5px] font-semibold">
                This item is not live ({product.status}). Check before connecting a buyer.
              </p>
            )}

            <div className="space-y-2">
              <Step n={1} done={sent.buyer} title="Send the buyer the seller's number">
                <a href={waLink(buyerNumber, buyerIntroMessage(product, product.sellerPhone))} target="_blank" rel="noopener noreferrer"
                  onClick={() => { record(); setSent((x) => ({ ...x, buyer: true })); }} className={`${btn(sent.buyer ? "outline" : "wa")} w-full`}>
                  <IconWhatsApp className="w-4 h-4" /> {sent.buyer ? "Send again" : buyerNumber ? "Send to buyer" : "Send to buyer (pick their chat)"}
                </a>
              </Step>
              <Step n={2} done={sent.seller} title={noWa ? "Call the seller: a buyer is coming" : "Tell the seller a buyer is coming"}>
                {noWa ? (
                  <a href={`tel:${product.sellerPhone}`} onClick={() => { record(); setSent((x) => ({ ...x, seller: true })); }} className={`${btn(sent.seller ? "outline" : "dark")} w-full`}>
                    Call <span dir="ltr" className="tabular-nums">{fmtPhone(product.sellerPhone)}</span>
                  </a>
                ) : (
                  <a href={waLink(product.sellerPhone, sellerHeadsUpMessage(product, buyer))} target="_blank" rel="noopener noreferrer"
                    onClick={() => { record(); setSent((x) => ({ ...x, seller: true })); }} className={`${btn(sent.seller ? "outline" : "wa")} w-full`}>
                    <IconWhatsApp className="w-4 h-4" /> {sent.seller ? "Send again" : "Send to seller"}
                  </a>
                )}
              </Step>
            </div>
            {(sent.buyer || sent.seller) ? (
              <button type="button" onClick={nextBuyer} className={`${btn("dark")} w-full`}>Next buyer</button>
            ) : (
              <p className="text-[11.5px] text-adm-fade">The first message records the connection; the item comes back in To do after 3 days to ask the seller whether it sold.</p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
