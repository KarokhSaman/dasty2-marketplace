import { Link } from "@tanstack/react-router";
import * as m from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";
import { getCategoryShortLabel } from "@/lib/categories";
import { getCityLabel } from "@/lib/cities";
import { setProductCache } from "@/lib/productCache";
import { Chip, PriceTag } from "@/components/ui";
import { cardPhotoProps } from "@/lib/images";
import { priceInfo } from "@/convex/discount";
import StoreIcon from "@/components/ui/StoreIcon";


function ImagePlaceholder() {
  return (
    <div className="w-full h-full flex items-center justify-center">
      <svg className="w-10 h-10 text-[var(--color-ink-fade)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    </div>
  );
}

function PinIcon() {
  return (
    <svg className="w-3 h-3 text-[var(--color-ink-fade)] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l2.39 6.96H22l-6.18 4.49L18.18 22 12 17.27 5.82 22l2.36-8.55L2 8.96h7.61L12 2z" />
    </svg>
  );
}

// `priority`: one of the first cards on screen, so its photo loads right away
// instead of waiting for the lazy loader.
export default function ProductCard({ product, onSave, priority = false }) {
  const locale = getLocale();
  const photoIndex = product.mainPhotoIndex ?? 0;
  const photo = product.photos?.[photoIndex];
  const cityLabel = product.city ? (getCityLabel(product.city, locale) ?? product.city) : null;
  const categoryLabel = getCategoryShortLabel(product.category, locale);
  const price = priceInfo(product);
  setProductCache(product);

  const handleClick = () => {
    onSave?.();
  };

  return (
    <Link to={`/products/${product._id}`} className="group block h-full" onClick={handleClick}>
      <article className="h-full flex flex-col bg-paper rounded-2xl border border-[var(--color-hairline)] transition-all duration-300 hover:border-[var(--color-ember-200)] hover:shadow-[0_18px_36px_-22px_rgba(11,12,15,0.22)] hover:-translate-y-0.5 active:scale-[0.98]">
        {/* Image */}
        <div className="relative">
          <div className="aspect-[4/5] md:aspect-square relative overflow-hidden rounded-t-[15px] bg-[var(--color-sand)]">
          {photo ? (
            <img
              {...cardPhotoProps(photo)}
              alt={product.title}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : undefined}
              decoding="async"
              className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-[500ms] ease-out"
            />
          ) : <ImagePlaceholder />}

          {/* Chips: sponsored + condition status (stacked vertically) */}
          <div className="absolute top-2.5 start-2.5 flex flex-col gap-1">
            {product.featured && (
              <Chip tone="brand" leadingIcon={<StarIcon />} className="backdrop-blur-md shadow-sm">
                {m.badgeSponsored()}
              </Chip>
            )}
            <Chip
              tone={product.condition === "new" ? "success" : product.condition === "likenew" ? "neutral" : "warning"}
              dot
              className="backdrop-blur-md shadow-sm w-fit"
            >
              {product.condition === "new" ? m.badgeNew() : product.condition === "likenew" ? m.conditionLikeNew() : m.badgeUsed()}
            </Chip>
          </div>

          {/* Store discount, on the opposite corner from the other tags */}
          {price.percent !== null && (
            <div className="absolute top-2.5 end-2.5 flex flex-col gap-1">
              <Chip tone="brand" className="backdrop-blur-md shadow-sm font-bold" dir="ltr">
                -{price.percent}%
              </Chip>
            </div>
          )}
        </div>
          {product.isStore && (
            <span className="absolute bottom-3 -start-1.5 z-10">
              <span className="relative inline-flex items-center gap-1.5 min-w-[84px] ps-3 pe-3.5 py-1 text-[10.5px] font-bold tracking-[0.04em] leading-none whitespace-nowrap text-white bg-[var(--color-ink)] rounded-e-[5px] shadow-[0_6px_12px_-6px_rgba(11,12,15,0.5)]">
                <StoreIcon className="w-3 h-3 shrink-0" />
                {m.storeFlag()}
                {/* the fold where the ribbon wraps behind the card edge */}
                <span aria-hidden="true" className="absolute top-full start-0 w-1.5 h-[5px] bg-black [clip-path:polygon(0_0,100%_0,100%_100%)] rtl:[clip-path:polygon(0_0,100%_0,0_100%)]" />
              </span>
            </span>
          )}
        </div>

        {/* Info */}
        {/* The title takes the lines it needs (at most 2); the category, city
            and price sit at the bottom, so cards in a row line up even when
            one title wraps to two lines. */}
        <div className="flex-1 flex flex-col px-3 pt-2.5 pb-3 md:px-2 md:pt-2 md:pb-2">
          <h3 className="text-[13.5px] md:text-[12px] font-semibold text-[var(--color-ink)] line-clamp-2 leading-snug mb-1.5 md:mb-1">
            {product.title}
          </h3>

          <div className="mt-auto flex items-center gap-1.5 text-[11px] md:text-[10px] text-[var(--color-ink-fade)] mb-2 md:mb-1.5 min-w-0">
            <span className="truncate">{categoryLabel}</span>
            {cityLabel && (
              <>
                <span className="text-[var(--color-ink-fade)]/60">·</span>
                {/* the city is never cut: only the category shortens with "…" */}
                <PinIcon />
                <span className="shrink-0 whitespace-nowrap">{cityLabel}</span>
              </>
            )}
          </div>

          <PriceTag amount={price.price} original={price.original} size="md" />
        </div>
      </article>
    </Link>
  );
}
