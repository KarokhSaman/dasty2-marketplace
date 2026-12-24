export type FeeMode = "default" | "flat" | "percentage" | "none" | "own";

export type FeeArrangement = {
  feeMode?: FeeMode;
  feeValue?: number;
};

export type FeeOffer = {
  type: "free" | "flat_fee";
  flatFeeAmount?: number;
  maxPrice?: number;
} | null;

// An offer can be limited to products priced below a set amount.
export function offerAppliesTo(offer: FeeOffer | undefined, price: number): boolean {
  return !!offer && (!offer.maxPrice || price < offer.maxPrice);
}

// The fee table shown to sellers. Each step runs right up to the next one, so a
// price like 199,500 pays the 100,000 – 199,000 fee.
export function tableProfit(price: number): number {
  if (!(price >= 5000)) return 0;
  if (price < 10000) return 2000;
  if (price < 30000) return 3000;
  if (price < 50000) return 4000;
  if (price < 100000) return 5000;
  if (price < 200000) return 10000;
  if (price < 300000) return 15000;
  if (price < 400000) return 20000;
  if (price < 500000) return 25000;
  if (price <= 1000000) return 30000;
  return 35000;
}

// A seller with a negotiated arrangement (flat / percentage / none) always uses
// it, even during a platform-wide offer. Sellers on "default" get the active
// offer if there is one, otherwise the price table.
export function resolveProfit(
  price: number,
  seller: FeeArrangement | null | undefined,
  activeOffer: FeeOffer,
): number {
  switch (seller?.feeMode) {
    case "none":
    // Our own stock: no service fee. The profit is entered when it sells.
    case "own":
      return 0;
    case "flat":
      return Math.max(0, Math.round(seller.feeValue ?? 0));
    case "percentage":
      return Math.max(0, Math.round((price * (seller.feeValue ?? 0)) / 100));
    default:
      if (offerAppliesTo(activeOffer, price)) {
        return activeOffer!.type === "free" ? 0 : (activeOffer!.flatFeeAmount ?? 0);
      }
      return tableProfit(price);
  }
}
