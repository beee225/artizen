export type PaymentStatus = 'UNPAID'|'ADVANCE_PENDING'|'PARTIALLY_PAID'|'BALANCE_PENDING'|'FULLY_PAID'|'PAYMENT_FAILED'|'REFUND_PENDING'|'PARTIALLY_REFUNDED'|'REFUNDED';
export interface Money { totalAmount: number; advanceAmount: number; advancePaid: number; balancePaid: number; refunded?: number }
export const paidTotal = (o: Money) => o.advancePaid + o.balancePaid;
export const outstanding = (o: Money) => Math.max(0, o.totalAmount - paidTotal(o));
/** Derive payment status ONLY from captured amounts stored by the backend. */
export function derivePaymentStatus(o: Money, opts: { advanceRequested?: boolean; balanceRequested?: boolean; lastFailed?: boolean } = {}): PaymentStatus {
  if ((o.refunded ?? 0) > 0) return paidTotal(o) - (o.refunded ?? 0) <= 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  if (paidTotal(o) >= o.totalAmount && o.totalAmount > 0) return 'FULLY_PAID';
  if (o.advancePaid >= o.advanceAmount && o.advancePaid > 0) return opts.balanceRequested ? 'BALANCE_PENDING' : 'PARTIALLY_PAID';
  if (opts.lastFailed) return 'PAYMENT_FAILED';
  return opts.advanceRequested ? 'ADVANCE_PENDING' : 'UNPAID';
}
export type Milestone = 'BEFORE_DISPATCH' | 'BEFORE_PREPARATION' | 'ON_DELIVERY';
const ORDER = ['CONFIRMED','PREPARING','READY_FOR_DISPATCH','DISPATCHED','DELIVERED'];
/** Default rule: balance due before dispatch. Admin may change per order. */
export function balanceDueNow(orderStatus: string, milestone: Milestone = 'BEFORE_DISPATCH') {
  const i = ORDER.indexOf(orderStatus);
  if (i < 0) return false;
  return i >= ORDER.indexOf(milestone === 'BEFORE_PREPARATION' ? 'CONFIRMED' : milestone === 'ON_DELIVERY' ? 'DISPATCHED' : 'READY_FOR_DISPATCH');
}
/** Admin may not dispatch until required payments are captured. */
export const canDispatch = (o: Money, milestone: Milestone = 'BEFORE_DISPATCH') => milestone === 'ON_DELIVERY' ? o.advancePaid >= o.advanceAmount : outstanding(o) === 0;
/** Adapter: Prisma Order row -> Money (maps refundedAmount -> refunded). */
export const moneyOf = (o: { totalAmount: number; advanceAmount: number; advancePaid: number; balancePaid: number; refundedAmount?: number }): Money =>
  ({ totalAmount: o.totalAmount, advanceAmount: o.advanceAmount, advancePaid: o.advancePaid, balancePaid: o.balancePaid, refunded: o.refundedAmount ?? 0 });
