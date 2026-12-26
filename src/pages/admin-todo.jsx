import { useMemo, useState } from "react";
import { useMutation, useQueries, useQuery } from "convex/react";
import { Link } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import * as m from "@/paraglide/messages";
import ProductRow, { RowList } from "@/components/admin/ProductRow";
import ProductPanel from "@/components/admin/ProductPanel";
import ReviewMode from "@/components/admin/ReviewMode";
import ConnectBuyer from "@/components/admin/ConnectBuyer";
import { soldFollowUpMessage, firstPostMessage, thankBuyerMessage } from "@/components/admin/buyerMessages";
import { FollowRow, SellerBlock, groupBySeller, ago, DAY, isUnchecked, UNCHECKED_DAYS } from "@/components/admin/followUps";
import { useProductActions } from "@/components/admin/useProductActions";
import { PageHeader, Skeleton, btn, fmtIQD, fmtPhone, useToast, waLink, IconCheck, IconChevron, IconWhatsApp, IconX, tip } from "@/components/admin/ui";

// Sellers who signed up but never posted, shown a few at a time, once they
// have had this many days to post on their own.
const NUDGE_PAGE = 10;
const NUDGE_AFTER_DAYS = 7;

// Buyers of recent sales nobody has thanked yet. Older sales are left out: a
// thank-you weeks later is odd. useQueries hands back an error instead of
// throwing it, so the page works even when this list can't be read.
const THANK_DAYS = 14;
const THANK_BUYERS_SHOWN = 3;
function useBuyersToThank() {
  const [queries] = useState(() => ({
    rows: { query: api.leads.buyersToThank, args: { since: new Date(Date.now() - THANK_DAYS * DAY).toISOString() } },
  }));
  const { rows } = useQueries(queries);
  return Array.isArray(rows) ? rows : [];
}

// `hint` explains the group; it stays folded behind a small ⓘ until tapped.
function Group({ id, title, count, action, hint, children }) {
  const [help, setHelp] = useState(false);
  return (
    <section id={id} className="mb-6 scroll-mt-20">
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-[14px] font-bold">{title}</h2>
        <span className="text-[12px] text-adm-fade tabular-nums">{count}</span>
        {hint && (
          <button type="button" onClick={() => setHelp((v) => !v)} aria-expanded={help} aria-label="What is this?"
            className={`w-5 h-5 rounded-full border text-[11px] font-bold leading-none grid place-items-center ${help ? "bg-adm-ink text-adm-surface border-adm-ink" : "border-adm-line text-adm-fade"}`}>i</button>
        )}
        {action && <div className="ms-auto">{action}</div>}
      </div>
      {hint && help && <p className="text-[12.5px] text-adm-fade -mt-1 mb-2">{hint}</p>}
      {children}
    </section>
  );
}

// Admin start page: only what needs someone today, most urgent first: new
// products to review, delete requests, buyer follow-ups, sold items whose fee
// hasn't been collected. Old posts to check are under Products → Not checked.
export default function AdminTodoPage() {
  const products = useQuery(api.products.getAll);
  const sellers = useQuery(api.users.getAll);
  const [openId, setOpenId] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const closeFollowUp = useMutation(api.leads.closeFollowUp);
  const markNudged = useMutation(api.users.markFirstPostNudged);
  const thanks = useBuyersToThank();
  const markThanked = useMutation(api.leads.markThanked);
  const [nudgeShown, setNudgeShown] = useState(NUDGE_PAGE);
  const actions = useProductActions();
  const toast = useToast();

  const data = useMemo(() => {
    const all = products ?? [];
    const by = (s) => all.filter((p) => p.status === s);
    const sold = by("sold").sort((a, b) => (b.dateSold ?? "").localeCompare(a.dateSold ?? ""));
    return {
      pending: by("pending").sort((a, b) => a.dateAdded.localeCompare(b.dateAdded)),
      deletes: by("deletion_requested"),
      sold,
      owed: sold.reduce((s, p) => s + (p.profit ?? 0), 0),
      owing: new Set(sold.map((p) => p.sellerId)).size,
      earned: by("paid").reduce((s, p) => s + (p.profit ?? 0), 0),
      live: by("approved").length,
      unchecked: all.filter(isUnchecked).length,
      // Buyer connected a few days ago and it is still live: did it sell?
      followUps: all.filter((p) => p.status === "approved" && p.followUpAt && p.followUpAt <= new Date().toISOString())
        .sort((a, b) => a.followUpAt.localeCompare(b.followUpAt)),
    };
  }, [products]);

  // Signed up, not a single post, and not sent the "how to post" message yet.
  // A new seller gets a week to post on their own before showing here.
  const noPost = useMemo(() => {
    if (!products || !sellers) return [];
    const posted = new Set(products.map((p) => p.sellerId));
    return sellers
      .filter((s) => s.isActive && !s.firstPostNudgedAt && !posted.has(s._id) && ago(s.registeredAt) >= NUDGE_AFTER_DAYS)
      .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
  }, [products, sellers]);

  if (!products) return <Skeleton rows={6} />;
  const open = products.find((p) => p._id === openId) ?? null;
  const nothing = !data.pending.length && !data.deletes.length && !data.sold.length && !data.followUps.length && !thanks.length && !noPost.length;
  const run = async (fn, done) => { try { await fn(); toast(done); } catch { toast("Could not save", "error"); } };
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  // A tile with nothing in it is greyed out and does nothing.
  const tile = (n) => `rounded-2xl border border-adm-line px-3.5 py-3 text-start flex flex-col items-start gap-0.5 transition-colors min-w-0 ${
    n ? "bg-adm-surface hover:border-adm-fade" : "bg-adm-sunk opacity-55 pointer-events-none"}`;
  return (
    <div>
      <PageHeader title="To do" sub={today}
        actions={data.pending.length > 0 && (
          <button type="button" onClick={() => setReviewing(true)} className={`${btn("primary")} max-lg:hidden`}>Review {data.pending.length} new</button>
        )} />

      <button type="button" onClick={() => setConnecting(true)} className={`${btn("outline")} w-full mb-3`}>
        Connect buyer
      </button>

      <div className="grid grid-cols-3 gap-2 mb-2">
        <button type="button" disabled={!data.pending.length} onClick={() => setReviewing(true)} className={tile(data.pending.length)}>
          <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-adm-fade max-w-full truncate">To review</span>
          <span className="text-[22px] font-bold text-st-pending tabular-nums">{data.pending.length}</span>
        </button>
        <a href="#deletes" aria-disabled={!data.deletes.length} className={tile(data.deletes.length)}>
          <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-adm-fade max-w-full truncate">To delete</span>
          <span className="text-[22px] font-bold text-st-delete tabular-nums">{data.deletes.length}</span>
        </a>
        <Link to="/admin/fees" aria-disabled={!data.owed} className={tile(data.owed)}>
          <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-adm-fade max-w-full truncate">Fees owed</span>
          <span className="text-[22px] font-bold text-st-sold tabular-nums max-w-full truncate" dir="ltr">{fmtIQD(data.owed)}</span>
          <span className="text-[11.5px] text-adm-soft max-sm:hidden">IQD from {data.owing} seller{data.owing === 1 ? "" : "s"}</span>
        </Link>
      </div>
      <p className="text-[12px] text-adm-fade mb-5 flex flex-wrap gap-x-3 gap-y-1">
        <span>{m.adminTotalEarned()}: <b className="text-adm-ink tabular-nums">{fmtIQD(data.earned)} IQD</b></span>
        <span>{m.statusApproved()}: <b className="text-adm-ink tabular-nums">{data.live}</b></span>
        <span>{m.adminSellers()}: <b className="text-adm-ink tabular-nums">{sellers?.length ?? "…"}</b></span>
      </p>

      {nothing && (
        <div className="rounded-2xl border border-adm-line bg-adm-surface py-12 px-6 text-center space-y-2 mb-6">
          <div className="mx-auto w-14 h-14 rounded-full bg-st-approved-bg text-st-approved grid place-items-center"><IconCheck className="w-7 h-7" /></div>
          <p className="text-[17px] font-bold">All done</p>
        </div>
      )}

      {data.pending.length > 0 && (
        <Group title="To review" count={data.pending.length}
          action={<button type="button" onClick={() => setReviewing(true)} className={btn("outline", "sm")}>One by one</button>}>
          <RowList>{data.pending.map((p) => <ProductRow key={p._id} product={p} onOpen={(x) => setOpenId(x._id)} />)}</RowList>
        </Group>
      )}

      {data.deletes.length > 0 && (
        <Group id="deletes" title={m.adminDeleteRequests()} count={data.deletes.length}>
          <RowList>{data.deletes.map((p) => <ProductRow key={p._id} product={p} onOpen={(x) => setOpenId(x._id)} />)}</RowList>
        </Group>
      )}
      {!data.deletes.length && <span id="deletes" />}

      {data.followUps.length > 0 && (
        <Group title="Ask seller: sold?" count={data.followUps.length}
          hint="A buyer was connected 3+ days ago and it is still live. Sold opens it to set the sale price (one unit at a time for stocked items); Not yet closes it until you connect the next buyer. A seller's items are messaged together.">
          {groupBySeller(data.followUps).map((group) => (
            <SellerBlock key={group[0].sellerId} group={group} message={soldFollowUpMessage}>
              {(many) => group.map((p) => (
                <FollowRow key={p._id} product={p} onOpen={(x) => setOpenId(x._id)}
                  note={`· ${p.leadCount ?? 1} buyer${(p.leadCount ?? 1) === 1 ? "" : "s"} · last ${ago(p.lastLeadAt ?? p.followUpAt)}d ago`}>
                  {!many && <a href={waLink(p.sellerPhone, soldFollowUpMessage(p))} target="_blank" rel="noopener noreferrer" className={btn("wa", "sm")} {...tip("Ask seller")}><IconWhatsApp className="w-4 h-4" /></a>}
                  <button type="button" onClick={() => setOpenId(p._id)} className={btn("primary", "sm")}>Sold</button>
                  <button type="button" onClick={() => run(() => closeFollowUp({ id: p._id }), "Closed. The next buyer starts a new follow-up")} className={btn("outline", "sm")}>Not yet</button>
                  <button type="button" onClick={() => run(() => actions.markSoldElsewhere(p), "Sold elsewhere, seller notified")} className={btn("outline", "sm")}>Sold elsewhere</button>
                </FollowRow>
              ))}
            </SellerBlock>
          ))}
        </Group>
      )}

      {thanks.length > 0 && (
        <Group title="Thank the buyer" count={thanks.length}>
          <div className="rounded-2xl border border-adm-line bg-adm-surface divide-y divide-adm-line">
            {thanks.map((t) => {
              const done = () => run(() => markThanked({ ids: [t.productId], who: "buyer" }), "Done");
              return (
                <div key={t.productId} className="px-3 py-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setOpenId(t.productId)} className="flex-1 min-w-0 text-start">
                      <span className="block text-[13.5px] font-semibold truncate"><bdi>{t.title}</bdi></span>
                      <span className="block text-[11.5px] text-adm-soft"><span dir="ltr">#{t.seq}</span> · sold {ago(t.dateSold) ? `${ago(t.dateSold)}d ago` : "today"}</span>
                    </button>
                    <button type="button" onClick={done} className={`${btn("ghost", "sm")} shrink-0`} {...tip("Remove from list")}><IconX className="w-4 h-4" /></button>
                  </div>
                  {t.buyers.slice(0, THANK_BUYERS_SHOWN).map((b) => (
                    <div key={b.phone} className="flex items-center gap-2">
                      <span className="flex-1 text-[13px]"><span dir="ltr" className="tabular-nums">{fmtPhone(b.phone)}</span></span>
                      <a href={waLink(b.phone, thankBuyerMessage(t))} target="_blank" rel="noopener noreferrer" onClick={done}
                        className={`${btn("wa", "sm")} shrink-0`} {...tip("Send thank-you")}><IconWhatsApp className="w-4 h-4" /></a>
                    </div>
                  ))}
                  {t.buyers.length > THANK_BUYERS_SHOWN && (
                    <button type="button" onClick={() => setOpenId(t.productId)} className="text-[12px] font-semibold text-adm-accent">{t.buyers.length - THANK_BUYERS_SHOWN} more</button>
                  )}
                </div>
              );
            })}
          </div>
        </Group>
      )}

      {data.sold.length > 0 && (
        <Link to="/admin/fees" className="flex items-center gap-3 rounded-2xl border border-adm-line bg-adm-surface px-3.5 py-3 mb-3 hover:border-adm-fade">
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold">Sold, fee not collected</span>
            <span className="block text-[12.5px] text-adm-soft">
              {data.sold.length} sale{data.sold.length === 1 ? "" : "s"} · <b className="text-st-sold tabular-nums" dir="ltr">{fmtIQD(data.owed)} IQD</b> from {data.owing} seller{data.owing === 1 ? "" : "s"}
            </span>
          </span>
          <span className="text-[12.5px] font-semibold text-adm-accent shrink-0">Collect</span>
          <IconChevron className="w-4 h-4 text-adm-fade shrink-0 rtl:rotate-180" />
        </Link>
      )}
      {data.unchecked > 0 && (
        <Link to="/admin/products" search={{ tab: "unchecked" }} className="flex items-center gap-3 rounded-2xl border border-adm-line bg-adm-surface px-3.5 py-3 mb-6 hover:border-adm-fade">
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold">Not checked</span>
            <span className="block text-[12.5px] text-adm-soft">{data.unchecked} post{data.unchecked === 1 ? "" : "s"} live {UNCHECKED_DAYS}+ days without asking the seller</span>
          </span>
          <span className="text-[12.5px] font-semibold text-adm-accent shrink-0">Check</span>
          <IconChevron className="w-4 h-4 text-adm-fade shrink-0 rtl:rotate-180" />
        </Link>
      )}
      {data.sold.length > 0 && !data.unchecked && <div className="mb-6" />}

      {noPost.length > 0 && (
        <Group title="New sellers: no post yet" count={noPost.length}
          hint={`Signed up ${NUDGE_AFTER_DAYS}+ days ago and never posted. Send sends them how to post their first item; after that they leave this list for good.`}>
          <div className="rounded-2xl border border-adm-line bg-adm-surface divide-y divide-adm-line mb-2">
            {noPost.slice(0, nudgeShown).map((s) => (
              <div key={s._id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <bdi className="block text-[13.5px] font-semibold truncate">{s.name || "No name"}</bdi>
                  <span className="block text-[11.5px] text-adm-soft truncate">
                    <span dir="ltr">{fmtPhone(s.phone)}</span>{s.city ? ` · ${s.city}` : ""} · joined {ago(s.registeredAt)}d ago
                  </span>
                </span>
                <a href={waLink(s.phone, firstPostMessage())} target="_blank" rel="noopener noreferrer"
                  onClick={() => run(() => markNudged({ id: s._id }), "Sent. They won't show here again")}
                  className={`${btn("wa", "sm")} shrink-0`} {...tip("Send on WhatsApp")}>
                  <IconWhatsApp className="w-4 h-4" />
                </a>
              </div>
            ))}
          </div>
          {noPost.length > nudgeShown && (
            <button type="button" onClick={() => setNudgeShown((n) => n + NUDGE_PAGE)} className={`${btn("outline", "sm")} w-full`}>
              Show more ({noPost.length - nudgeShown} left)
            </button>
          )}
        </Group>
      )}

      {data.pending.length > 0 && (
        <div className="lg:hidden sticky z-20" style={{ bottom: "calc(72px + env(safe-area-inset-bottom, 0px))" }}>
          <button type="button" onClick={() => setReviewing(true)} className={`${btn("primary", "lg")} w-full shadow-[var(--a-shadow)]`}>
            Review {data.pending.length} new product{data.pending.length === 1 ? "" : "s"}
          </button>
        </div>
      )}

      {open && <ProductPanel product={open} onClose={() => setOpenId(null)} />}
      {reviewing && <ReviewMode queue={data.pending} onClose={() => setReviewing(false)} />}
      {connecting && <ConnectBuyer products={products} onClose={() => setConnecting(false)} onOpenProduct={(x) => { setConnecting(false); setOpenId(x._id); }} />}
    </div>
  );
}
