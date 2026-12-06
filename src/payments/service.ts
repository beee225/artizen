import { prisma } from '../db.js';
import { HttpError } from '../http.js';
import { derivePaymentStatus, balanceDueNow, outstanding, moneyOf } from './state.js';
import { verifyCheckoutSignature } from './signature.js';
import { createRzOrder, fetchRzPayment, fetchOrderPayments, refundRzPayment, publicKeyId } from './razorpay.js';
import { env } from '../env.js';
import { recordStatus } from '../history.js';
type PType = 'ADVANCE' | 'BALANCE';

export async function createPaymentOrder(code: string, userId: string, type: PType) {
  const o = await prisma.order.findFirst({ where: { code, userId } });          // ownership enforced in the query
  if (!o) throw new HttpError(404, 'Order not found');
  if (!o.quotationApprovedAt || o.totalAmount <= 0) throw new HttpError(409, 'Quotation not approved');
  if (o.orderStatus === 'CANCELLED') throw new HttpError(409, 'Order cancelled');
  let amount: number;
  if (type === 'ADVANCE') { amount = o.advanceAmount - o.advancePaid; if (amount <= 0) throw new HttpError(409, 'Advance already paid'); }
  else {
    if (o.advancePaid < o.advanceAmount) throw new HttpError(409, 'Pay the advance first');
    if (!balanceDueNow(o.orderStatus, o.balanceMilestone)) throw new HttpError(409, 'Balance is not due yet');
    amount = outstanding(moneyOf(o)); if (amount <= 0) throw new HttpError(409, 'Nothing outstanding');
  }
  // Retries/idempotency: reuse an open attempt for the same amount; a FAILED attempt is never reused.
  const open = await prisma.payment.findFirst({ where: { orderId: o.id, paymentType: type, paymentStatus: 'CREATED', amount } });
  if (open) return checkout(open.razorpayOrderId, amount, o.code);
  const rz = await createRzOrder(amount, `${o.code}-${type}-${Date.now()}`.slice(0, 40), { order: o.code, type });
  await prisma.payment.create({ data: { orderId: o.id, razorpayOrderId: rz.id, amount, paymentType: type } });
  await prisma.order.update({ where: { id: o.id }, data: { paymentStatus: derivePaymentStatus(moneyOf(o), { advanceRequested: true, balanceRequested: type === 'BALANCE' }) } });
  return checkout(rz.id, amount, o.code);
}
const checkout = (razorpayOrderId: string, amount: number, order: string) => ({ keyId: publicKeyId, razorpayOrderId, amount, currency: 'INR', order });

class Overpay extends HttpError { constructor() { super(409, 'Overpayment blocked'); } }
/** The ONE idempotent capture routine, used by verify, webhook and reconciliation. */
export async function applyCapture(razorpayOrderId: string, razorpayPaymentId: string) {
  const p = await prisma.payment.findUnique({ where: { razorpayOrderId } });
  if (!p) throw new HttpError(404, 'Unknown payment');
  if (p.paymentStatus === 'CAPTURED') return p;
  const rz = await fetchRzPayment(razorpayPaymentId);                           // trust Razorpay, never the browser
  if (rz.order_id !== razorpayOrderId || rz.status !== 'captured') throw new HttpError(402, 'Payment not captured');
  if (rz.amount !== p.amount || rz.currency !== 'INR') throw new HttpError(400, 'Amount mismatch');
  try {
    return await prisma.$transaction(async tx => {
      const claimed = await tx.payment.updateMany({ where: { id: p.id, paymentStatus: { in: ['CREATED', 'FAILED', 'REVIEW'] } }, data: { paymentStatus: 'CAPTURED', razorpayPaymentId, paymentMethod: rz.method, paidAt: new Date(), failureReason: null } });
      if (!claimed.count) return p;                                             // lost a race: already applied
      const o = await tx.order.findUniqueOrThrow({ where: { id: p.orderId } });
      const next = p.paymentType === 'ADVANCE' ? { advancePaid: o.advancePaid + p.amount } : { balancePaid: o.balancePaid + p.amount };
      const m = { ...o, ...next };
      if (m.advancePaid + m.balancePaid > o.totalAmount) throw new Overpay();   // rolls back everything above
      await tx.order.update({ where: { id: o.id }, data: { ...next, paymentStatus: derivePaymentStatus(moneyOf(m)) } });
      await recordStatus(tx, o.id, o.orderStatus, o.orderStatus, 'SYSTEM', undefined, `${p.paymentType} payment of ${p.amount} paise verified`);
      return p;
    }, { isolationLevel: 'Serializable' });
  } catch (e) {
    if (e instanceof Overpay) await prisma.payment.update({ where: { id: p.id }, data: { paymentStatus: 'REVIEW', razorpayPaymentId, failureReason: 'Overpayment: money captured but not applied; refund required' } });
    throw e;
  }
}
export async function verifyPayment(userId: string, b: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const p = await prisma.payment.findUnique({ where: { razorpayOrderId: b.razorpay_order_id }, include: { order: true } });
  if (!p || p.order.userId !== userId) throw new HttpError(404, 'Payment not found');
  if (!verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature, env.rzKeySecret)) throw new HttpError(400, 'Invalid signature');
  await applyCapture(b.razorpay_order_id, b.razorpay_payment_id);
  return prisma.order.findUniqueOrThrow({ where: { id: p.orderId }, include: { payments: { orderBy: { createdAt: 'asc' } } } });
}
export async function handleWebhookEvent(eventId: string, event: any) {
  try { await prisma.paymentEvent.create({ data: { razorpayEventId: eventId, eventType: String(event.event) } }); }
  catch { return 'duplicate'; }
  try {
    const pay = event.payload?.payment?.entity;
    if (event.event === 'payment.captured' && pay) await applyCapture(pay.order_id, pay.id);
    if (event.event === 'payment.failed' && pay) {
      const p = await prisma.payment.findUnique({ where: { razorpayOrderId: pay.order_id } });
      if (p && p.paymentStatus === 'CREATED') {                                 // never downgrade a captured payment
        await prisma.payment.update({ where: { id: p.id }, data: { paymentStatus: 'FAILED', failureReason: pay.error_description ?? null } });
        const o = await prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
        await prisma.order.update({ where: { id: o.id }, data: { paymentStatus: derivePaymentStatus(moneyOf(o), { lastFailed: true }) } });
      }
    }
    if (event.event === 'refund.processed') {
      const r = event.payload?.refund?.entity;
      const p = r && await prisma.payment.findUnique({ where: { razorpayPaymentId: r.payment_id } });
      if (p) await prisma.$transaction(async tx => {
        const np = await tx.payment.update({ where: { id: p.id }, data: { refundedAmount: { increment: r.amount } } });
        if (np.refundedAmount >= np.amount) await tx.payment.update({ where: { id: p.id }, data: { paymentStatus: 'REFUNDED' } });
        const o = await tx.order.update({ where: { id: p.orderId }, data: { refundedAmount: { increment: r.amount } } });
        await tx.order.update({ where: { id: o.id }, data: { paymentStatus: derivePaymentStatus(moneyOf(o)) } });
      });
    }
    return 'ok';
  } catch (e) {
    await prisma.paymentEvent.delete({ where: { razorpayEventId: eventId } }).catch(() => {}); // let Razorpay retry
    throw e;
  }
}
/** Admin-initiated refund. Final state is set by the refund.processed webhook. */
export async function requestRefund(paymentId: string, amount?: number) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.paymentStatus !== 'CAPTURED' || !p.razorpayPaymentId) throw new HttpError(409, 'Only captured payments can be refunded');
  const amt = amount ?? p.amount - p.refundedAmount;
  if (!Number.isInteger(amt) || amt <= 0 || amt > p.amount - p.refundedAmount) throw new HttpError(400, 'Invalid refund amount');
  await refundRzPayment(p.razorpayPaymentId, amt);
  await prisma.order.update({ where: { id: p.orderId }, data: { paymentStatus: 'REFUND_PENDING' } });
  return { requested: amt };
}
/** Reconciliation: settle attempts that Razorpay captured but our DB never learned about. */
export async function reconcile(olderThanMin = 15) {
  const stale = await prisma.payment.findMany({ where: { paymentStatus: { in: ['CREATED', 'FAILED'] }, createdAt: { lt: new Date(Date.now() - olderThanMin * 60_000) } }, take: 100 });
  let fixed = 0;
  for (const p of stale) {
    const list = await fetchOrderPayments(p.razorpayOrderId);
    const cap = list.items?.find((x: any) => x.status === 'captured');
    if (cap) { try { await applyCapture(p.razorpayOrderId, cap.id); fixed++; } catch { /* left for manual review */ } }
  }
  return { checked: stale.length, fixed };
}
