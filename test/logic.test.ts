import test from 'node:test'; import assert from 'node:assert/strict';
import { couponDiscount, hamperEstimate, rankGifts } from '../src/logic.ts';
const c = { type: 'PERCENT' as const, value: 10, minOrder: 50000, maxUses: 2, usedCount: 0, expiresAt: null, isActive: true };
test('percent coupon, integer paise', () => assert.equal(couponDiscount(c, 123456), 12345));
test('flat coupon never exceeds amount', () => assert.equal(couponDiscount({ ...c, type: 'FLAT', value: 99999999, minOrder: 0 }, 70000), 70000));
test('coupon guards', () => {
  assert.throws(() => couponDiscount({ ...c, isActive: false }, 100000), /not active/);
  assert.throws(() => couponDiscount({ ...c, expiresAt: new Date('2020-01-01') }, 100000), /expired/);
  assert.throws(() => couponDiscount({ ...c, usedCount: 2 }, 100000), /limit/);
  assert.throws(() => couponDiscount(c, 1000), /minimum/);
});
test('hamper estimate flags Price-on-Request lines', () => {
  assert.deepEqual(hamperEstimate([{ price: 25000, quantity: 2 }, { price: null, quantity: 1 }], [5000]), { amount: 55000, partial: true });
  assert.deepEqual(hamperEstimate([{ price: 10000, quantity: 1 }]), { amount: 10000, partial: false });
});
const P = (n: string, price: number | null, mode: 'FIXED' | 'QUOTE' = 'FIXED', f = false) => ({ id: n, name: n, description: null, category: 'gifts', priceMode: mode, price, isFeatured: f });
test('gift finder respects budget and keeps quote items eligible', () => {
  const r = rankGifts([P('Birthday cake box', 150000), P('Cheap frame', 30000), P('Custom cartoon', null, 'QUOTE')], { occasion: 'birthday', maxBudget: 100000 });
  assert.equal(r[0].id, 'Cheap frame');   // keyword 'frame'/'birthday' match, within budget
  assert.ok(!r.some(x => x.id === 'Birthday cake box'));
  assert.ok(r.some(x => x.id === 'Custom cartoon'));
});
