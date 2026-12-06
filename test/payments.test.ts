import test from 'node:test'; import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { splitAmount, rupeesToPaise, formatINR } from '../src/payments/money.ts';
import { verifyCheckoutSignature, verifyWebhookSignature } from '../src/payments/signature.ts';
import { derivePaymentStatus, balanceDueNow, canDispatch, outstanding } from '../src/payments/state.ts';
test('spec example: ₹2000 @30% => ₹600 + ₹1400', () => {
  const s = splitAmount(rupeesToPaise(2000), 30); assert.deepEqual(s, { advance: 60000, balance: 140000 }); assert.equal(formatINR(s.advance), '₹600');
});
test('advance+balance always equals total; integers only', () => {
  for (const t of [1, 199, 33333, 12345678]) for (const p of [1, 30, 33, 99, 100]) { const s = splitAmount(t, p); assert.equal(s.advance + s.balance, t); assert.ok(Number.isInteger(s.advance)); }
  assert.equal(rupeesToPaise(19.99), 1999);
});
test('rejects bad inputs', () => { assert.throws(() => splitAmount(0, 30)); assert.throws(() => splitAmount(1000, 0)); assert.throws(() => splitAmount(1000, 30.5)); assert.throws(() => splitAmount(1000, 101)); });
test('checkout signature: valid, tampered id, tampered sig, wrong secret, empty', () => {
  const sec = 'test_secret', sig = createHmac('sha256', sec).update('order_1|pay_1').digest('hex');
  assert.ok(verifyCheckoutSignature('order_1', 'pay_1', sig, sec));
  assert.ok(!verifyCheckoutSignature('order_1', 'pay_2', sig, sec));
  assert.ok(!verifyCheckoutSignature('order_1', 'pay_1', sig.replace(/.$/, 'x'), sec));
  assert.ok(!verifyCheckoutSignature('order_1', 'pay_1', sig, 'other'));
  assert.ok(!verifyCheckoutSignature('order_1', 'pay_1', '', sec));
});
test('webhook signature uses raw body', () => {
  const body = '{"event":"payment.captured"}', sig = createHmac('sha256', 'wh').update(body).digest('hex');
  assert.ok(verifyWebhookSignature(body, sig, 'wh')); assert.ok(!verifyWebhookSignature(body + ' ', sig, 'wh'));
});
const base = { totalAmount: 200000, advanceAmount: 60000, advancePaid: 0, balancePaid: 0 };
test('status lifecycle incl. failure and refunds', () => {
  assert.equal(derivePaymentStatus(base), 'UNPAID');
  assert.equal(derivePaymentStatus(base, { advanceRequested: true }), 'ADVANCE_PENDING');
  assert.equal(derivePaymentStatus(base, { lastFailed: true }), 'PAYMENT_FAILED');
  const a = { ...base, advancePaid: 60000 };
  assert.equal(derivePaymentStatus(a), 'PARTIALLY_PAID'); assert.equal(derivePaymentStatus(a, { balanceRequested: true }), 'BALANCE_PENDING');
  assert.equal(derivePaymentStatus({ ...a, balancePaid: 140000 }), 'FULLY_PAID');
  assert.equal(derivePaymentStatus({ ...a, refunded: 20000 }), 'PARTIALLY_REFUNDED');
  assert.equal(derivePaymentStatus({ ...a, balancePaid: 140000, refunded: 200000 }), 'REFUNDED');
});
test('not fully paid until everything captured', () => {
  const o = { ...base, advancePaid: 60000, balancePaid: 100000 }; assert.equal(outstanding(o), 40000); assert.notEqual(derivePaymentStatus(o), 'FULLY_PAID');
});
test('balance milestone & dispatch gate', () => {
  assert.ok(!balanceDueNow('PREPARING')); assert.ok(balanceDueNow('READY_FOR_DISPATCH'));
  assert.ok(balanceDueNow('PREPARING', 'BEFORE_PREPARATION')); assert.ok(!balanceDueNow('READY_FOR_DISPATCH', 'ON_DELIVERY'));
  assert.ok(!canDispatch({ ...base, advancePaid: 60000 })); assert.ok(canDispatch({ ...base, advancePaid: 60000, balancePaid: 140000 }));
  assert.ok(canDispatch({ ...base, advancePaid: 60000 }, 'ON_DELIVERY'));
});
