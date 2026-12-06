import { Router } from 'express';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { prisma, getSetting } from '../db.js';
import { h, parse, HttpError } from '../http.js';
import { splitAmount } from '../payments/money.js';
import { canDispatch, moneyOf, outstanding, derivePaymentStatus } from '../payments/state.js';
import { KINDS, message, waUrl } from '../notify.js';
import { env } from '../env.js';
import { recordStatus } from '../history.js';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O/1/I/L
const newCode = () => 'ART-' + Array.from({ length: 6 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
const PHOTO = /^https:\/\/res\.cloudinary\.com\//;  // customers may only attach images uploaded through our own endpoint

const orderInclude = {
  items: { include: { customization: true, product: { select: { slug: true, images: { take: 1, select: { url: true } } } } } },
  quotations: { orderBy: { version: 'desc' as const } },
  statusEvents: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const }, select: { id: true, paymentType: true, amount: true, paymentStatus: true, paymentMethod: true, paidAt: true, razorpayPaymentId: true, createdAt: true } },
  address: true,
};

/* ---------------- CUSTOMER (mounted behind requireCustomer, scoped by userId in EVERY query) ---------------- */
export const customerOrders = Router();
const Item = z.object({ hamperId: z.string().optional(), productId: z.string().optional(), name: z.string().trim().min(2).max(120).optional(), quantity: z.number().int().min(1).max(50).default(1), variant: z.string().max(60).optional(),
  customization: z.object({ message: z.string().max(500).optional(), notes: z.string().max(1000).optional(), photoUrls: z.array(z.string().url().regex(PHOTO)).max(8).default([]), options: z.record(z.string(), z.any()).optional() }).optional() }).refine(i => i.productId || i.name || i.hamperId, 'Item needs a productId, hamperId or a name');
customerOrders.post('/', h(async (q, s) => {
  const d = parse(z.object({ items: z.array(Item).min(1).max(30), addressId: z.string().optional(), fulfilment: z.enum(['DELIVERY', 'PICKUP']).default('DELIVERY'), requiredDate: z.coerce.date().optional(), notes: z.string().max(1000).optional() }), q.body);
  if (d.fulfilment === 'DELIVERY' && !d.addressId) throw new HttpError(400, 'Delivery address required');
  if (d.addressId && !await prisma.address.findFirst({ where: { id: d.addressId, userId: q.auth.id } })) throw new HttpError(400, 'Invalid address');
  const products = await prisma.product.findMany({ where: { id: { in: d.items.flatMap(i => i.productId ? [i.productId] : []) }, isActive: true } });
  const byId = new Map(products.map(p => [p.id, p]));
  const hampers = await prisma.hamper.findMany({ where: { id: { in: d.items.flatMap(i => i.hamperId ? [i.hamperId] : []) }, userId: q.auth.id }, include: { items: { include: { product: { select: { name: true } } } } } });
  const hById = new Map(hampers.map(x => [x.id, x]));
  let estimated = 0;
  const items = d.items.map(i => {
    if (i.hamperId) {   // saved custom hamper: configuration travels with the order; price is only an estimate
      const hp = hById.get(i.hamperId); if (!hp) throw new HttpError(400, 'Hamper not found');
      estimated += hp.estimatedAmount;
      const note = [`Box: ${hp.boxName ?? '—'}`, `Wrapping: ${hp.wrapping ?? '—'}`, `Contents: ${hp.items.map(x => `${x.product.name} ×${x.quantity}`).join(', ')}`, hp.cardText && `Card: ${hp.cardText}`, hp.message && `Message: ${hp.message}`].filter(Boolean).join(' | ');
      return { hamperId: hp.id, nameSnapshot: `Custom hamper: ${hp.name}`, unitPriceSnapshot: hp.estimatedAmount, quantity: 1, customization: { create: { notes: note.slice(0, 1000), message: hp.message ?? undefined } } };
    }
    // Storefront items that are not in the DB catalogue yet: priced ONLY by the admin quotation (client prices are never trusted).
    if (!i.productId) return { nameSnapshot: i.name!, unitPriceSnapshot: 0, quantity: i.quantity, variant: i.variant, customization: i.customization && { create: i.customization } };
    const p = byId.get(i.productId); if (!p) throw new HttpError(400, 'A product is no longer available');
    let unit = p.priceMode === 'QUOTE' ? 0 : p.price ?? 0;           // price ALWAYS comes from our DB, never the client
    if (i.variant) { const v = (p.variants as any[] | null)?.find(v => v.label === i.variant); if (!v) throw new HttpError(400, 'Invalid variant'); unit = v.price; }
    if (i.customization?.photoUrls.length && !p.allowPhotoUpload) throw new HttpError(400, `${p.name} does not accept photos`);
    estimated += unit * i.quantity;
    return { productId: p.id, nameSnapshot: p.name, unitPriceSnapshot: unit, quantity: i.quantity, variant: i.variant, customization: i.customization && { create: i.customization } };
  });
  for (let n = 0; n < 5; n++) {
    try { // unique code; retry on the (rare) collision
      const o = await prisma.order.create({ data: { code: newCode(), userId: q.auth.id, addressId: d.addressId, fulfilment: d.fulfilment, requiredDate: d.requiredDate, notes: d.notes, estimatedAmount: estimated, advancePercentage: Number(await getSetting('defaultAdvancePercent', String(env.defaultAdvance))), items: { create: items }, statusEvents: { create: { toStatus: 'SUBMITTED', actorType: 'CUSTOMER', actorId: q.auth.id } } }, include: orderInclude });
      return s.status(201).json(o);
    } catch (e: any) { if (e.code !== 'P2002') throw e; }
  }
  throw new HttpError(500, 'Could not allocate an order id');
}));
customerOrders.get('/', h(async (q, s) => s.json(await prisma.order.findMany({ where: { userId: q.auth.id }, orderBy: { createdAt: 'desc' }, include: { items: { select: { nameSnapshot: true, quantity: true } } } }))));
// Polling endpoint: cheap "what changed since T" for the customer panel (see ?since=ISO timestamp)
customerOrders.get('/changes', h(async (q, s) => {
  const since = parse(z.coerce.date(), q.query.since ?? 0);
  s.json({ now: new Date(), orders: await prisma.order.findMany({ where: { userId: q.auth.id, updatedAt: { gt: since } }, select: { code: true, orderStatus: true, paymentStatus: true, updatedAt: true, currentQuotationId: true } }) });
}));
customerOrders.get('/:code', h(async (q, s) => {
  const o = await prisma.order.findFirst({ where: { code: q.params.code, userId: q.auth.id }, include: orderInclude });
  if (!o) throw new HttpError(404, 'Order not found'); s.json(o);        // 404, not 403: don't reveal other customers' order ids
}));
customerOrders.post('/:code/quotation', h(async (q, s) => {
  const d = parse(z.object({ quotationId: z.string(), decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().max(500).optional() }), q.body);
  await prisma.$transaction(async tx => {
    const o = await tx.order.findFirst({ where: { code: q.params.code, userId: q.auth.id } });
    if (!o) throw new HttpError(404, 'Order not found');
    const qn = await tx.quotation.findFirst({ where: { id: d.quotationId, orderId: o.id } });
    if (!qn || o.currentQuotationId !== qn.id) throw new HttpError(409, 'This quotation is no longer current');
    const c = await tx.quotation.updateMany({ where: { id: qn.id, status: 'SENT' }, data: { status: d.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', respondedAt: new Date(), rejectReason: d.reason } });
    if (!c.count) throw new HttpError(409, 'Quotation already answered');
    if (d.decision === 'REJECT') { await tx.order.update({ where: { id: o.id }, data: { orderStatus: 'QUOTE_REJECTED' } }); await recordStatus(tx, o.id, o.orderStatus, 'QUOTE_REJECTED', 'CUSTOMER', q.auth.id, d.reason); return; }
    const sp = splitAmount(qn.totalAmount, qn.advancePercentage);        // amounts derived from OUR stored quotation
    await tx.order.update({ where: { id: o.id }, data: { totalAmount: qn.totalAmount, advancePercentage: qn.advancePercentage, advanceAmount: sp.advance, balanceAmount: sp.balance, balanceMilestone: qn.balanceMilestone, balanceDueDate: qn.balanceDueDate, quotationApprovedAt: new Date(), orderStatus: 'CONFIRMED', paymentStatus: 'UNPAID' } });
    await recordStatus(tx, o.id, o.orderStatus, 'CONFIRMED', 'CUSTOMER', q.auth.id, `Quotation v${qn.version} approved`);
  });
  s.json(await prisma.order.findFirstOrThrow({ where: { code: q.params.code, userId: q.auth.id }, include: orderInclude }));
}));

/* ---------------- ADMIN (mounted behind requireAdmin) ---------------- */
export const adminOrders = Router();
adminOrders.get('/', h(async (q, s) => {
  const f = parse(z.object({ status: z.string().optional(), paymentStatus: z.string().optional(), q: z.string().max(60).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), page: z.coerce.number().int().min(1).default(1) }), q.query);
  const where: any = { ...(f.status && { orderStatus: f.status }), ...(f.paymentStatus && { paymentStatus: f.paymentStatus }), ...((f.from || f.to) && { createdAt: { ...(f.from && { gte: f.from }), ...(f.to && { lte: f.to }) } }),
    ...(f.q && { OR: [{ code: { contains: f.q.toUpperCase() } }, { user: { name: { contains: f.q, mode: 'insensitive' } } }, { user: { email: { contains: f.q, mode: 'insensitive' } } }] }) };
  const [rows, total] = await Promise.all([prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (f.page - 1) * 50, take: 50, include: { user: { select: { name: true, email: true, phone: true } }, items: { select: { nameSnapshot: true, quantity: true } } } }), prisma.order.count({ where })]);
  s.json({ rows, total });
}));
adminOrders.get('/changes', h(async (q, s) => {
  const since = parse(z.coerce.date(), q.query.since ?? 0);
  s.json({ now: new Date(), orders: await prisma.order.findMany({ where: { updatedAt: { gt: since } }, select: { code: true, orderStatus: true, paymentStatus: true, updatedAt: true } }) });
}));
adminOrders.get('/:code', h(async (q, s) => {
  const o = await prisma.order.findUnique({ where: { code: q.params.code }, include: { ...orderInclude, user: { select: { id: true, name: true, email: true, phone: true } }, payments: { orderBy: { createdAt: 'asc' } } } });
  if (!o) throw new HttpError(404, 'Order not found'); s.json(o);
}));
adminOrders.post('/:code/quotation', h(async (q, s) => {
  const d = parse(z.object({ totalAmount: z.number().int().positive().max(100_000_000), advancePercentage: z.number().int().min(1).max(100).optional(), balanceMilestone: z.enum(['BEFORE_DISPATCH', 'BEFORE_PREPARATION', 'ON_DELIVERY']).default('BEFORE_DISPATCH'), balanceDueDate: z.coerce.date().optional(), note: z.string().max(1000).optional() }), q.body);
  const pct = d.advancePercentage ?? Number(await getSetting('defaultAdvancePercent', String(env.defaultAdvance)));
  splitAmount(d.totalAmount, pct);                                          // validates; throws on bad input
  const created = await prisma.$transaction(async tx => {
    const o = await tx.order.findUnique({ where: { code: q.params.code } });
    if (!o) throw new HttpError(404, 'Order not found');
    if (!['SUBMITTED', 'QUOTED', 'QUOTE_REJECTED'].includes(o.orderStatus)) throw new HttpError(409, 'Quotation can no longer be changed for this order');
    if (o.advancePaid + o.balancePaid > 0) throw new HttpError(409, 'Payment already captured');
    await tx.quotation.updateMany({ where: { orderId: o.id, status: 'SENT' }, data: { status: 'SUPERSEDED' } });
    const last = await tx.quotation.aggregate({ where: { orderId: o.id }, _max: { version: true } });
    const qn = await tx.quotation.create({ data: { orderId: o.id, version: (last._max.version ?? 0) + 1, totalAmount: d.totalAmount, advancePercentage: pct, balanceMilestone: d.balanceMilestone, balanceDueDate: d.balanceDueDate, note: d.note } });
    await tx.order.update({ where: { id: o.id }, data: { currentQuotationId: qn.id, orderStatus: 'QUOTED', quotationApprovedAt: null, totalAmount: 0, advanceAmount: 0, balanceAmount: 0 } });
    await recordStatus(tx, o.id, o.orderStatus, 'QUOTED', 'ADMIN', q.auth.id, `Quotation v${qn.version} sent`);
    return qn;
  });
  s.status(201).json(created);                                               // customer sees it on next poll
}));
const NEXT: Record<string, string[]> = { CONFIRMED: ['PREPARING', 'CANCELLED'], PREPARING: ['READY_FOR_DISPATCH'], READY_FOR_DISPATCH: ['DISPATCHED'], DISPATCHED: ['DELIVERED'], SUBMITTED: ['CANCELLED'], QUOTED: ['CANCELLED'], QUOTE_REJECTED: ['CANCELLED'] };
adminOrders.patch('/:code/status', h(async (q, s) => {
  const { status } = parse(z.object({ status: z.enum(['PREPARING', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED', 'CANCELLED']) }), q.body);
  const o = await prisma.order.findUnique({ where: { code: q.params.code } });
  if (!o) throw new HttpError(404, 'Order not found');
  if (!NEXT[o.orderStatus]?.includes(status)) throw new HttpError(409, `Cannot move from ${o.orderStatus} to ${status}`);
  const m = moneyOf(o);
  if (status === 'PREPARING' && o.advancePaid < o.advanceAmount) throw new HttpError(409, 'Advance not yet paid');
  if (status === 'PREPARING' && o.balanceMilestone === 'BEFORE_PREPARATION' && outstanding(m) > 0) throw new HttpError(409, 'Full payment required before preparation');
  if (status === 'DISPATCHED' && !canDispatch(m, o.balanceMilestone)) throw new HttpError(409, 'Required payment not captured yet');
  if (status === 'CANCELLED' && o.advancePaid + o.balancePaid > 0) throw new HttpError(409, 'Payments exist: refund them first');
  const data: any = { orderStatus: status };
  if (status === 'READY_FOR_DISPATCH' && o.advancePaid >= o.advanceAmount && outstanding(m) > 0) data.paymentStatus = derivePaymentStatus(m, { balanceRequested: true });
  s.json(await prisma.$transaction(async tx => { const u = await tx.order.update({ where: { id: o.id }, data }); await recordStatus(tx, o.id, o.orderStatus, status, 'ADMIN', q.auth.id); return u; }));
}));
adminOrders.get('/:code/whatsapp', h(async (q, s) => {
  const kind = parse(z.enum(KINDS), q.query.kind);
  const o = await prisma.order.findUnique({ where: { code: q.params.code }, include: { user: { select: { name: true, phone: true } } } });
  if (!o) throw new HttpError(404, 'Order not found');
  const text = message(kind, o); s.json({ text, url: waUrl(o.user.phone, text) });
}));
