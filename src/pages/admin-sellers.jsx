import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useSearch } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import * as m from "@/paraglide/messages";
import SellerPanel, { feeDeal } from "@/components/admin/SellerPanel";
import ProductPanel from "@/components/admin/ProductPanel";
import { RowList } from "@/components/admin/ProductRow";
import CustomSelect from "@/components/ui/CustomSelect";
import { whatsappState } from "@/components/admin/whatsappCheck";
import { errorMessage } from "@/lib/errors";
import { ago } from "@/components/admin/followUps";
import { PageHeader, SearchBox, FilterChips, Avatar, StoreTag, NoWhatsappTag, Empty, Skeleton, fmtPhone, waLink, btn, useToast, IconWhatsApp, IconCheck, IconX } from "@/components/admin/ui";

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "live", label: "Most live" },
  { value: "sold", label: "Most sold" },
];
const joined = (iso) => {
  if (!iso) return "";
  const d = ago(iso);
  return d < 1 ? "joined today" : `joined ${d}d`;
};

// "0750 123", "750123" and "+964 750 123" all find +964750123…
const phoneNeedle = (text) => (/^[\d\s+()-]+$/.test(text) ? text.replace(/\D/g, "").replace(/^(00964|964|0)/, "") : "");
const oldPhoneMatch = (s, digits) => (digits.length >= 4 && !s.phone?.includes(digits) ? s.previousPhones?.find((x) => x.phone.includes(digits)) : null);

// Active sellers whose number we don't know about yet.
const unchecked = (s) => s.isActive && !!s.phone && whatsappState(s) === "unknown";

export default function AdminSellersPage() {
  const search = useSearch({ strict: false }) ?? {};
  const sellers = useQuery(api.users.getAll);
  const products = useQuery(api.products.getAll);
  const stores = useQuery(api.stores.listAll);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [openId, setOpenId] = useState(search.seller ?? null);
  const [productId, setProductId] = useState(null);
  const setNoWhatsapp = useMutation(api.users.adminSetNoWhatsapp);
  const toast = useToast();
  const [marking, setMarking] = useState(null); // seller being saved
  const [lastMark, setLastMark] = useState(null); // { id, name, value } for Undo
  async function mark(s, value) {
    setMarking(s._id);
    try {
      await setNoWhatsapp({ id: s._id, value });
      setLastMark(value === null ? null : { _id: s._id, name: s.name || fmtPhone(s.phone), value });
    } catch (err) { toast(errorMessage(err, "Something went wrong"), "error"); }
    finally { setMarking(null); }
  }

  const rows = useMemo(() => {
    if (!sellers || !products || !stores) return [];
    const storeOwners = new Set(stores.flatMap((st) => [st.sellerId, st.linkedUserId].filter(Boolean).map(String)));
    const stats = new Map();
    for (const p of products) {
      const s = stats.get(p.sellerId) ?? { live: 0, waiting: 0, sold: 0, owes: 0, total: 0 };
      s.total++;
      if (p.status === "approved") s.live++;
      if (p.status === "pending") s.waiting++;
      if (p.status === "sold" || p.status === "paid") s.sold++;
      if (p.status === "sold") s.owes += p.profit ?? 0;
      stats.set(p.sellerId, s);
    }
    return sellers
      .map((s) => ({ ...s, ...(stats.get(s._id) ?? { live: 0, waiting: 0, sold: 0, owes: 0, total: 0 }), hasStore: storeOwners.has(String(s._id)) }))
      .sort((a, b) => (b.registeredAt ?? "").localeCompare(a.registeredAt ?? ""));
  }, [sellers, products, stores]);

  const counts = useMemo(() => ({
    all: rows.length,
    owes: rows.filter((s) => s.owes > 0).length,
    empty: rows.filter((s) => s.total === 0).length,
    stores: rows.filter((s) => s.hasStore).length,
    custom: rows.filter((s) => s.feeMode && s.feeMode !== "default").length,
    off: rows.filter((s) => !s.isActive).length,
    noWa: rows.filter((s) => s.noWhatsapp).length,
    checkWa: rows.filter(unchecked).length,
  }), [rows]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = phoneNeedle(needle);
    return rows.filter((s) =>
      (filter === "all" || (filter === "owes" && s.owes > 0) || (filter === "empty" && s.total === 0) || (filter === "stores" && s.hasStore) ||
        (filter === "custom" && s.feeMode && s.feeMode !== "default") || (filter === "off" && !s.isActive) || (filter === "noWa" && s.noWhatsapp) || (filter === "checkWa" && unchecked(s))) &&
      (!needle || [s.name, s.phone, s.email, s.city].some((v) => (v ?? "").toLowerCase().includes(needle)) ||
        (digits && s.phone?.includes(digits)) || oldPhoneMatch(s, digits)))
      // rows come newest first; a stable sort keeps that order among ties
      .sort((a, b) => (sort === "live" ? b.live - a.live : sort === "sold" ? b.sold - a.sold
        // To check: the sellers you need to reach come first.
        : filter === "checkWa" ? (b.live > 0 || b.owes > 0) - (a.live > 0 || a.owes > 0) : 0));
  }, [rows, q, filter, sort]);

  if (!sellers || !products || !stores) return <Skeleton rows={6} />;
  const digits = phoneNeedle(q.trim());
  const open = rows.find((s) => s._id === openId) ?? null;
  const product = products.find((p) => p._id === productId) ?? null;

  return (
    <div>
      <PageHeader title={m.adminSellers()} sub={`${rows.length} sellers · ${rows.length - counts.off} active`} />
      <div className="space-y-2.5 mb-3">
        <div className="grid grid-cols-[minmax(0,1fr)_132px] lg:grid-cols-[minmax(0,1fr)_180px] gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, phone or city" />
          <CustomSelect value={sort} onChange={setSort} options={SORTS} />
        </div>
        <FilterChips value={filter} onChange={setFilter} options={[
          { value: "all", label: m.adminAllStatus(), count: counts.all },
          { value: "owes", label: "Owes fees", count: counts.owes },
          // Signed up but never posted — copy their number to offer help.
          { value: "empty", label: "No products", count: counts.empty },
          { value: "stores", label: m.storesFilter(), count: counts.stores },
          { value: "custom", label: "Custom fee", count: counts.custom },
          { value: "noWa", label: "No WhatsApp", count: counts.noWa },
          { value: "checkWa", label: "Check WhatsApp", count: counts.checkWa },
          { value: "off", label: m.adminInactive(), count: counts.off },
        ]} />
      </div>

      {filter === "checkWa" && (
        <div className="mb-3 space-y-2">
          <p className="text-[12.5px] text-adm-soft">Open the chat. If the number has no WhatsApp, WhatsApp says so. You don't need to send anything. Then mark what you saw.</p>
          {lastMark && (
            <div className="flex items-center gap-3 rounded-xl bg-adm-sunk px-3 py-2">
              <p className="flex-1 min-w-0 text-[12.5px] font-semibold truncate"><bdi>{lastMark.name}</bdi>: {lastMark.value ? "No WhatsApp" : "Has WhatsApp"}</p>
              <button type="button" disabled={!!marking} onClick={() => mark(lastMark, null)} className="shrink-0 text-[12.5px] font-semibold text-adm-accent">Undo</button>
            </div>
          )}
        </div>
      )}

      <RowList>
        {list.length === 0 && <Empty>{m.adminNoSellers()}</Empty>}
        {list.map((s) => (
          <div key={s._id}>
          <div role="button" tabIndex={0} onClick={() => setOpenId(s._id)} onKeyDown={(e) => e.key === "Enter" && setOpenId(s._id)}
            className={`flex items-center gap-3 px-3 lg:px-4 py-3 min-h-[76px] cursor-pointer hover:bg-adm-sunk ${s.isActive ? "" : "opacity-55"}`}>
            <Avatar name={s.name} size={44} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[14.5px] font-semibold truncate">{s.name || "Unnamed"}</span>
                {s.hasStore && <StoreTag />}
                {s.feeMode && s.feeMode !== "default" && <span className="h-[18px] px-1.5 rounded-[5px] text-[10px] font-bold bg-st-pending-bg text-st-pending inline-flex items-center">{feeDeal(s)}</span>}
                {s.noWhatsapp && <NoWhatsappTag />}
                {!s.isActive && <span className="h-[18px] px-1.5 rounded-[5px] text-[10px] font-bold bg-st-rejected-bg text-st-rejected inline-flex items-center">{m.adminInactive()}</span>}
              </div>
              <p className="text-[12px] text-adm-fade mt-0.5 truncate"><span dir="ltr" className="tabular-nums">{fmtPhone(s.phone)}</span>{s.city ? ` · ${s.city}` : ""}</p>
              {oldPhoneMatch(s, digits) && <p className="text-[12px] text-adm-soft mt-0.5">Old number <span dir="ltr" className="tabular-nums">{fmtPhone(oldPhoneMatch(s, digits).phone)}</span></p>}
              <p className="text-[11.5px] text-adm-soft mt-1 flex gap-3 whitespace-nowrap">
                <span><b className="text-adm-ink tabular-nums">{s.live}</b> live</span>
                <span><b className="text-adm-ink tabular-nums">{s.waiting}</b> waiting</span>
                <span><b className="text-adm-ink tabular-nums">{s.sold}</b> sold</span>
                {s.registeredAt && <span className="text-adm-fade">{joined(s.registeredAt)}</span>}
              </p>
            </div>
            {filter !== "checkWa" && s.phone && (s.noWhatsapp ? (
              <a href={`tel:${s.phone}`} onClick={(e) => e.stopPropagation()} aria-label={`Call ${s.name}`}
                className="shrink-0 inline-flex items-center h-9 px-3.5 rounded-full border border-adm-line bg-adm-surface text-[12.5px] font-semibold text-adm-ink active:bg-adm-sunk">
                Call
              </a>
            ) : (
              <a href={waLink(s.phone)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} aria-label={`WhatsApp ${s.name}`}
                className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-adm-line bg-adm-surface text-[12.5px] font-semibold text-adm-ink active:bg-adm-sunk">
                <IconWhatsApp className="w-4 h-4 text-[#25D366]" /> Chat
              </a>
            ))}
          </div>
          {filter === "checkWa" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 px-3 lg:px-4 pb-3">
              <a href={waLink(s.phone)} target="_blank" rel="noopener noreferrer" className={`${btn("outline")} max-sm:col-span-2`}><IconWhatsApp className="w-4 h-4 text-[#25D366]" /> Open chat</a>
              <button type="button" disabled={marking === s._id} onClick={() => mark(s, false)} className={btn("outline")}><IconCheck className="w-4 h-4 text-st-approved" /> Has WhatsApp</button>
              <button type="button" disabled={marking === s._id} onClick={() => mark(s, true)} className={btn("outline")}><IconX className="w-4 h-4 text-st-delete" /> No WhatsApp</button>
            </div>
          )}
          </div>
        ))}
      </RowList>

      {open && <SellerPanel seller={open} products={products} sellers={sellers} stores={stores} onClose={() => setOpenId(null)} onOpenProduct={setProductId} />}
      {product && <ProductPanel product={product} onClose={() => setProductId(null)} onOpenSeller={(id) => { setOpenId(id); setProductId(null); }} />}
    </div>
  );
}
