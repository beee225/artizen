import express, { Router } from 'express';
import { z } from 'zod';
import { h, parse, HttpError } from '../http.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { requireCustomer } from '../middleware/auth.js';
import { createPaymentOrder, verifyPayment, handleWebhookEvent } from './service.js';
import { verifyWebhookSignature } from './signature.js';
import { formatINR } from './money.js';
export const payments = Router();
// Webhook FIRST, with the RAW body (signature is computed over the exact bytes).
payments.post('/webhook', express.raw({ type: 'application/json' }), h(async (req, res) => {
  const sig = req.get('x-razorpay-signature') || '', id = req.get('x-razorpay-event-id') || '';
  if (!id || !verifyWebhookSignature(req.body, sig, env.rzWebhookSecret)) throw new HttpError(400, 'Bad signature');
  res.json({ status: await handleWebhookEvent(id, JSON.parse(req.body.toString('utf8'))) });
}));
payments.use(express.json());
// Clients send ONLY an order code. Amounts are never read from the request.
const Code = z.object({ order: z.string().min(4).max(20) });
payments.post('/create-advance-order', requireCustomer, h(async (q, s) => s.json(await createPaymentOrder(parse(Code, q.body).order, q.auth.id, 'ADVANCE'))));
payments.post('/create-balance-order', requireCustomer, h(async (q, s) => s.json(await createPaymentOrder(parse(Code, q.body).order, q.auth.id, 'BALANCE'))));
const Verify = z.object({ razorpay_order_id: z.string(), razorpay_payment_id: z.string(), razorpay_signature: z.string() });
payments.post('/verify-advance-payment', requireCustomer, h(async (q, s) => s.json(await verifyPayment(q.auth.id, parse(Verify, q.body)))));
payments.post('/verify-balance-payment', requireCustomer, h(async (q, s) => s.json(await verifyPayment(q.auth.id, parse(Verify, q.body)))));
const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// Printable receipt (browser "Save as PDF"). Ownership enforced in the query.
payments.get('/:id/receipt', requireCustomer, h(async (q, s) => {
  const p = await prisma.payment.findFirst({ where: { id: q.params.id, paymentStatus: 'CAPTURED', order: { userId: q.auth.id } }, include: { order: { include: { user: true } } } });
  if (!p) throw new HttpError(404, 'Receipt not found');
  const o = p.order;
  s.type('html').send(`<!doctype html><meta charset=utf-8><title>Receipt ${esc(o.code)}</title><body style="font-family:Georgia,serif;max-width:560px;margin:40px auto"><h2>ART i ZEN — Payment receipt</h2><p>Order <b>${esc(o.code)}</b> · ${esc(o.user.name)}</p><table cellpadding=6 border=0><tr><td>Type</td><td>${p.paymentType}</td></tr><tr><td>Amount</td><td>${formatINR(p.amount)}</td></tr><tr><td>Method</td><td>${esc(p.paymentMethod)}</td></tr><tr><td>Razorpay payment ID</td><td>${esc(p.razorpayPaymentId)}</td></tr><tr><td>Razorpay order ID</td><td>${esc(p.razorpayOrderId)}</td></tr><tr><td>Paid on</td><td>${p.paidAt?.toISOString()}</td></tr><tr><td>Order total / paid / balance</td><td>${formatINR(o.totalAmount)} / ${formatINR(o.advancePaid + o.balancePaid)} / ${formatINR(Math.max(0, o.totalAmount - o.advancePaid - o.balancePaid))}</td></tr></table></body>`);
}));
