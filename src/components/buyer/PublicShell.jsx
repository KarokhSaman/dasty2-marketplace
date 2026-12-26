import { Link, useLocation } from "@tanstack/react-router";
import * as m from "@/paraglide/messages";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import NotificationPanel from "@/components/ui/NotificationPanel";
import { Button } from "@/components/ui";
import { useState, useRef, useCallback, useEffect } from "react";

function usePathname() { return useLocation({ select: (l) => l.pathname }); }

// The add and edit product pages have their own floating submit button, so
// the frame drops the bottom bar and the header's Sell now there.
function isProductFormPath(pathname) {
  return pathname === "/seller/add" || /^\/seller\/products\/[^/]+\/edit\/?$/.test(pathname);
}

// Finishing sign-up: no Sell now, bell, seller links or bottom bar, since each
// of them would only lead back to this page until the profile is saved.
function isSignupPath(pathname) {
  return /^\/seller\/complete-profile\/?$/.test(pathname);
}

import { useQuery, useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useGlobalSellerSession } from "@/lib/SellerSessionContext";

// ── Logo Animation Styles ─────────────────────────────────
export const logoAnimationStyles = `
  @keyframes cartSlideIn {
    0% {
      opacity: 0;
      transform: translate3d(-15px, 0, 0);
    }
    100% {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }

  .logo-image-animate {
    will-change: transform, opacity;
    animation: cartSlideIn 3.5s cubic-bezier(0.25, 0.46, 0.45, 0.94);
    animation-fill-mode: forwards;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    transform: translateZ(0);
    -webkit-transform: translateZ(0);
    contain: layout style paint;
    isolation: isolate;
  }
`;

// ── Wordmark ──────────────────────────────────────────────
// The cart slides in when the site first opens and again every 7 seconds.
// Moving between pages that use a different header (home ↔ seller dashboard)
// must not replay the slide-in, or the switch feels like a reload — so only the
// very first header of this visit starts with it. Shared by every header.
// The start time lives on window (not in this module) so it holds even when the
// page code is loaded in separate chunks.
export function useLogoAnimation() {
  const [shouldAnimate, setShouldAnimate] = useState(() => {
    if (typeof window === "undefined") return true;
    // Every logo drawn while the intro is still running joins it (a page can
    // show two logos), so the browser matches the server-rendered page.
    const now = Date.now();
    window.__mndallanLogoIntroAt ??= now;
    return now - window.__mndallanLogoIntroAt < 3600;
  });

  useEffect(() => {
    const interval = setInterval(() => {
      setShouldAnimate(true);
      setTimeout(() => setShouldAnimate(false), 3600);
    }, 7000);

    return () => clearInterval(interval);
  }, []);

  return shouldAnimate;
}

// Always a link home — on the login pages too, so someone who opened them by
// mistake (e.g. tapped Sell now) has a way back besides the browser.
function Wordmark() {
  const shouldAnimate = useLogoAnimation();

  const content = (
    <>
      <img
        src="/logo-mndallan.svg"
        alt=""
        className={`w-10 h-10 ${shouldAnimate ? 'logo-image-animate' : ''}`}
        style={{ color: 'var(--color-ink)' }}
      />
      <div className="flex flex-col gap-0 h-10 justify-center">
        <span className="text-base font-bold text-[var(--color-ember-600)] tracking-tight leading-none">Mndallan</span>
        <span className="text-[10px] text-[var(--color-ink-soft)] font-medium leading-none">Baby Marketplace</span>
      </div>
    </>
  );

  return (
    <>
      <style>{logoAnimationStyles}</style>
      <Link
        to="/"
        dir="ltr"
        aria-label="Mndallan — home"
        className="group inline-flex items-center gap-1 shrink-0 select-none"
      >
        {content}
      </Link>
    </>
  );
}

// ── Left nav: logo + seller links when logged in ──────────
function SellerDesktopNav() {
  const { sellerId } = useGlobalSellerSession();
  const pathname = usePathname();
  const isAuthPage = /\/(?:seller|admin)\/login\/?$/.test(pathname);

  const isHome    = pathname === "/";
  const isDash    = pathname === "/seller";
  const isAccount = pathname === "/seller/account";

  const linkBase = "hidden sm:flex items-center gap-1.5 text-sm font-medium px-3.5 py-2 rounded-full transition-all duration-200";

  return (
    <div className="flex items-center gap-2">
      <Wordmark />

      {!isAuthPage && !isSignupPath(pathname) && (
        <div className="hidden xl:flex items-center gap-1 ms-2 ps-2 border-s border-[var(--color-hairline)]">
        <Link to="/" className={`${linkBase} ${isHome ? "bg-[var(--color-ember-50)] text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)] hover:text-[var(--color-ink)] hover:bg-white/60"}`}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
          </svg>
          {m.navHome()}
        </Link>
        {sellerId && (
          <Link to="/seller" className={`${linkBase} ${isDash ? "bg-[var(--color-ember-50)] text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)] hover:text-[var(--color-ink)] hover:bg-white/60"}`}>
            {m.sellerDashboard()}
          </Link>
        )}
        <Link to={sellerId ? "/seller/account" : "/account"} className={`${linkBase} ${isAccount ? "bg-[var(--color-ember-50)] text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)] hover:text-[var(--color-ink)] hover:bg-white/60"}`}>
          {m.navAccount()}
        </Link>
        </div>
      )}
    </div>
  );
}

// ── Header actions — session-aware ────────────────────────
function PlusIcon({ className = "w-3.5 h-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
    </svg>
  );
}

function HeaderActions() {
  const pathname                      = usePathname();
  const { sellerId, ready }         = useGlobalSellerSession();
  const { isAuthenticated }         = useConvexAuth();
  const [showNotifs, setShowNotifs] = useState(false);
  const bellRef = useRef();
  const isAuthPage = /\/(?:seller|admin)\/login\/?$/.test(pathname);

  const notifications = useQuery(
    api.notifications.getBySeller,
    ready && isAuthenticated && sellerId ? { sellerId } : "skip",
  );
  const unread = (notifications ?? []).filter(n => !n.read).length;
  // Photos and codes for the bell's list, loaded only while it is open.
  const myProducts = useQuery(api.products.getBySeller, showNotifs && sellerId ? {} : "skip");

  if (!ready || isSignupPath(pathname)) {
    return (
      <div className="flex items-center gap-2">
        <LocaleSwitcher />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <LocaleSwitcher />

      {isAuthPage ? null : sellerId ? (
        <>
          {/* Notification bell */}
          <div ref={bellRef} className="relative">
            <button
              onClick={() => setShowNotifs(v => !v)}
              aria-label="Notifications"
              aria-expanded={showNotifs}
              className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-white border border-[var(--color-hairline)] text-[var(--color-ink-soft)] hover:text-[var(--color-ember-600)] hover:border-[var(--color-ember-300)] transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/>
              </svg>
              {unread > 0 && (
                <span className="absolute -top-0.5 -end-0.5 min-w-[1rem] h-4 px-1 text-[9.5px] font-bold bg-[var(--color-ember-500)] text-white rounded-full flex items-center justify-center ring-2 ring-[var(--color-cream)]">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </button>
            {showNotifs && sellerId && (
              <NotificationPanel
                notifications={notifications ?? []}
                sellerId={sellerId}
                label={m.sellerNotifications()}
                onClose={() => setShowNotifs(false)}
                bellRef={bellRef}
                products={myProducts}
              />
            )}
          </div>

          {/* Sell Now — all screen sizes */}
          {!isProductFormPath(pathname) && <a
            href="/seller/add"
            className="inline-flex items-center justify-center h-7 sm:h-8 ps-2 sm:ps-2.5 pe-2.5 sm:pe-3 text-[10px] sm:text-[11.5px] font-bold tracking-wide gap-0.5 sm:gap-1 rounded-full bg-[#ed0040] hover:bg-[#c80037] text-white transition-all active:scale-[0.98] whitespace-nowrap"
          >
            <PlusIcon className="w-2.5 sm:w-3 h-2.5 sm:h-3" />
            {m.sellNow()}
          </a>}
        </>
      ) : (
        <>
        {/* On phones Log in is in the bottom bar */}
        <a href="/seller/login" className="hidden lg:inline-flex items-center h-8 px-3 text-[12.5px] font-semibold rounded-full border border-[var(--color-hairline)] bg-white text-[var(--color-ink)] hover:border-[var(--color-ember-300)] transition-colors whitespace-nowrap">
          {m.navLogin()}
        </a>
        <a
          // After login (and profile) this seller is taken to the add form.
          href="/seller/login?next=add"
          className="inline-flex items-center justify-center h-8 ps-2.5 pe-3 text-[11.5px] font-bold tracking-wide gap-1 rounded-full bg-[#ed0040] hover:bg-[#c80037] text-white transition-all active:scale-[0.98]"
        >
          <PlusIcon className="w-3 h-3" />
          {m.sellNow()}
        </a>
        </>
      )}
    </div>
  );
}

// ── Floating bottom nav ───────────────────────────────────
function SmartBottomNav() {
  const pathname = usePathname();
  const { sellerId, ready } = useGlobalSellerSession();
  const lastHomeTap = useRef(0);

  const handleHomeTap = useCallback((e) => {
    if (pathname === "/") {
      e.preventDefault();
      const now = Date.now();
      if (now - lastHomeTap.current < 400) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      lastHomeTap.current = now;
    }
  }, [pathname]);

  if (!ready) return null;

  if (/\/(?:seller|admin)\/login\/?$/.test(pathname)) return null;
  if (isProductFormPath(pathname) || isSignupPath(pathname)) return null;

  // Product detail page renders its own sticky bottom CTA (WhatsApp).
  // Hide the global nav there so the two don't stack.
  if (pathname.startsWith("/products/")) return null;

  const isHome    = pathname === "/";
  const isAccount = pathname === "/account" || pathname === "/seller/account";
  const isDash    = pathname === "/seller";

  const tab = (active) =>
    `flex flex-col items-center justify-center gap-0.5 px-4 py-2 rounded-2xl transition-all duration-200 active:scale-95 ${
      active
        ? "text-[var(--color-ember-600)] bg-[var(--color-ember-50)]"
        : "text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
    }`;

  // Logged-in sellers: Home / Dashboard / FAB(Sell) / Account
  if (sellerId) {
    return (
      <>
        <div className="xl:hidden h-20 sm:h-24" aria-hidden />
        <nav className="xl:hidden fixed inset-x-0 z-30 bg-white border-t border-[var(--color-hairline)]" style={{ bottom: 0 }}>
          <div className="flex items-center w-full py-1.5 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <Link to="/" onClick={handleHomeTap} className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition-all`}>
              <svg className={`w-6 h-6 transition-all ${isHome ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`} fill={isHome ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
              </svg>
              <span className={`text-[9px] font-bold transition-all ${isHome ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`}>{m.navHome()}</span>
            </Link>

            <Link to="/seller" className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition-all`}>
              <svg className={`w-6 h-6 transition-all ${isDash ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`} fill={isDash ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"/>
              </svg>
              <span className={`text-[9px] font-bold transition-all ${isDash ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`}>{m.sellerDashboard()}</span>
            </Link>

            <Link to="/seller/account" className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition-all`}>
              <svg className={`w-6 h-6 transition-all ${isAccount ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`} fill={isAccount ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
              </svg>
              <span className={`text-[9px] font-bold transition-all ${isAccount ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`}>{m.navAccount()}</span>
            </Link>
          </div>
        </nav>
      </>
    );
  }

  // Anonymous buyer — Home / Account
  return (
    <>
      <div className="lg:hidden h-20 sm:h-24" aria-hidden />
      <nav className="lg:hidden fixed inset-x-0 z-30 bg-white border-t border-[var(--color-hairline)]" style={{ bottom: 0 }}>
        <div className="flex items-center w-full py-1.5 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <Link to="/" onClick={handleHomeTap} className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition-all`}>
            <svg className={`w-6 h-6 transition-all ${isHome ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`} fill={isHome ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
            </svg>
            <span className={`text-[9px] font-bold transition-all ${isHome ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`}>{m.navHome()}</span>
          </Link>

          <Link to="/account" className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition-all`}>
            <svg className={`w-6 h-6 transition-all ${isAccount ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`} fill={isAccount ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
            </svg>
            <span className={`text-[9px] font-bold transition-all ${isAccount ? "text-[var(--color-ember-600)]" : "text-[var(--color-ink-soft)]"}`}>{m.navAccount()}</span>
          </Link>

          <a href="/seller/login" className="flex flex-1 flex-col items-center gap-0.5 py-1 transition-all">
            <svg className="w-6 h-6 text-[var(--color-ink-soft)] rtl:-scale-x-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M11 16l4-4m0 0l-4-4m4 4H3m8-8h6a3 3 0 013 3v10a3 3 0 01-3 3h-6"/>
            </svg>
            <span className="text-[9px] font-bold text-[var(--color-ink-soft)]">{m.navLogin()}</span>
          </a>
        </div>
      </nav>
    </>
  );
}

function HomeScrollRestorer() { return null; }

// ── Shell ─────────────────────────────────────────────────
export default function PublicShell({ children }) {
  const pathname = usePathname();
  const isAuthPage = /\/(?:seller|admin)\/login\/?$/.test(pathname);

  return (
    <div className="min-h-screen-dvh flex flex-col">
      {/* Atmospheric backdrop — sits behind everything */}
      <div
        aria-hidden
        className="fixed inset-x-0 top-0 h-[320px] pointer-events-none -z-10"
        style={{
          background:
            "radial-gradient(120% 80% at 0% 0%, rgba(237,0,64,0.06) 0%, rgba(244,245,247,0) 58%)," +
            "radial-gradient(90% 70% at 100% 0%, rgba(11,12,15,0.04) 0%, rgba(244,245,247,0) 55%)",
        }}
      />

      <header dir="ltr" className="sticky top-0 z-[70] bg-[var(--color-cream)] border-b border-[var(--color-hairline)] shadow-[0_1px_0_rgba(11,12,15,0.03)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <SellerDesktopNav />
          <HeaderActions />
        </div>
      </header>

      <main className={isAuthPage
        ? "flex-1 min-h-0 w-full"
        : "flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 md:px-7 xl:px-6 pt-3 pb-10 sm:pb-10"
      }>
        {children}
      </main>

      <HomeScrollRestorer />
      <SmartBottomNav />

      {!isAuthPage && !pathname.startsWith("/seller") && (
        <footer className="hidden sm:block border-t border-[var(--color-hairline)] bg-white/40 mt-12 py-8">
          <p className="text-center text-sm text-[var(--color-ink-fade)]">
            © {new Date().getFullYear()} <span className="font-display font-semibold text-[var(--color-ink)]">Mndallan</span> — {m.footerText()}
          </p>
        </footer>
      )}
    </div>
  );
}
