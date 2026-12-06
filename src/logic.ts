// Pure business rules (no DB, no network) so they can be unit-tested.
export type CouponLike = { type: 'PERCENT' | 'FLAT'; value: number; minOrder: number; maxUses: number | null; usedCount: number; expiresAt: Date | null; isActive: boolean };
/** Returns discount in paise, or throws a user-readable Error. Integer maths only. */
export function couponDiscount(c: CouponLike, amountPaise: number, now = new Date()): number {
  if (!c.isActive) throw new Error('Coupon is not active');
  if (c.expiresAt && c.expiresAt < now) throw new Error('Coupon has expired');
  if (c.maxUses !== null && c.usedCount >= c.maxUses) throw new Error('Coupon usage limit reached');
  if (amountPaise < c.minOrder) throw new Error('Order amount is below the coupon minimum');
  const d = c.type === 'PERCENT' ? Math.floor((amountPaise * c.value) / 100) : c.value;
  return Math.min(Math.max(0, d), amountPaise);
}
export type HamperLine = { price: number | null; quantity: number };
/** Estimated hamper price = sum of fixed/“from” prices; Price-on-Request lines count as 0 and flag the estimate as partial. */
export function hamperEstimate(lines: HamperLine[], extras: number[] = []) {
  const items = lines.reduce((n, l) => n + (l.price ?? 0) * l.quantity, 0);
  return { amount: items + extras.reduce((a, b) => a + b, 0), partial: lines.some(l => l.price == null) };
}
const OCC: Record<string, string[]> = { birthday: ['birthday', 'cake', 'balloon', 'polaroid', 'frame'], wedding: ['wedding', 'bride', 'groom', 'couple', 'bouquet'], anniversary: ['anniversary', 'couple', 'love', 'frame', 'rose'], valentine: ['love', 'rose', 'heart', 'couple', 'chocolate'], baby: ['baby', 'kids', 'cartoon', 'newborn'], housewarming: ['home', 'frame', 'decor', 'lamp'] };
const REC: Record<string, string[]> = { partner: ['love', 'couple', 'heart', 'rose'], parent: ['family', 'frame', 'memory'], friend: ['friend', 'polaroid', 'cartoon', 'hamper'], child: ['kids', 'cartoon', 'chocolate', 'baby'], colleague: ['hamper', 'frame', 'desk'], sibling: ['cartoon', 'polaroid', 'friend', 'hamper'] };
export type GiftProduct = { id: string; name: string; description: string | null; category: string; priceMode: 'FIXED' | 'FROM' | 'QUOTE'; price: number | null; isFeatured: boolean };
/** Rank DB products for the gift finder. Budget is in paise; Price-on-Request items stay eligible but rank lower. */
export function rankGifts(products: GiftProduct[], q: { occasion?: string; recipient?: string; maxBudget?: number }, limit = 12) {
  const words = [...(OCC[q.occasion ?? ''] ?? []), ...(REC[q.recipient ?? ''] ?? [])];
  return products
    .filter(p => q.maxBudget == null || p.priceMode === 'QUOTE' || (p.price ?? 0) <= q.maxBudget)
    .map(p => { const hay = `${p.name} ${p.description ?? ''} ${p.category}`.toLowerCase(); return { p, score: words.reduce((n, w) => n + (hay.includes(w) ? 2 : 0), 0) + (p.isFeatured ? 1 : 0) - (p.priceMode === 'QUOTE' ? 1 : 0) }; })
    .sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.p);
}
