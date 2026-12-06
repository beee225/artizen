import { Router } from 'express';
import { z } from 'zod';
import { prisma, getSetting } from '../db.js';
import { h, parse, HttpError } from '../http.js';
import { requireCustomer } from '../middleware/auth.js';
import { couponDiscount, hamperEstimate, rankGifts } from '../logic.js';
export const extras = Router();   // mounted at /api

/* ---- public ---- */
extras.get('/banners', h(async (_q, s) => s.json(await prisma.banner.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }))));
extras.get('/site', h(async (_q, s) => s.json({ storeName: await getSetting('storeName', 'Artizen'), whatsappNumber: await getSetting('whatsappNumber', '918304095645'), announcement: await getSetting('announcement', ''), contactPhone: await getSetting('contactPhone', '') })));
extras.get('/gift-finder', h(async (q, s) => {
  const f = parse(z.object({ occasion: z.string().max(30).optional(), recipient: z.string().max(30).optional(), budget: z.coerce.number().int().positive().optional() }), q.query);
  const rows = await prisma.product.findMany({ where: { isActive: true }, take: 200, include: { category: { select: { name: true } }, images: { take: 1, orderBy: { sortOrder: 'asc' } } } });
  const ranked = rankGifts(rows.map(p => ({ id: p.id, name: p.name, description: p.description, category: p.category.name, priceMode: p.priceMode, price: p.price, isFeatured: p.isFeatured })), { occasion: f.occasion, recipient: f.recipient, maxBudget: f.budget ? f.budget * 100 : undefined });
  const by = new Map(rows.map(p => [p.id, p])); s.json(ranked.map(r => by.get(r.id)));   // budget is entered in rupees
}));

/* ---- customer ---- */
extras.get('/wishlist', requireCustomer, h(async (q, s) => s.json(await prisma.wishlistItem.findMany({ where: { userId: q.auth.id }, include: { product: { include: { images: { take: 1 } } } } }))));
extras.post('/wishlist', requireCustomer, h(async (q, s) => {
  const { productId } = parse(z.object({ productId: z.string() }), q.body);
  if (!await prisma.product.findFirst({ where: { id: productId, isActive: true } })) throw new HttpError(404, 'Product not found');
  await prisma.wishlistItem.upsert({ where: { userId_productId: { userId: q.auth.id, productId } }, create: { userId: q.auth.id, productId }, update: {} }); s.status(201).json({ ok: true });
}));
extras.delete('/wishlist/:productId', requireCustomer, h(async (q, s) => { await prisma.wishlistItem.deleteMany({ where: { userId: q.auth.id, productId: q.params.productId } }); s.json({ ok: true }); }));

const Hamper = z.object({ name: z.string().trim().min(2).max(80), boxName: z.string().max(80).optional(), wrapping: z.string().max(80).optional(), cardText: z.string().max(300).optional(), message: z.string().max(500).optional(), theme: z.string().max(60).optional(),
  items: z.array(z.object({ productId: z.string(), quantity: z.number().int().min(1).max(20) })).min(1).max(25) });
extras.post('/hampers', requireCustomer, h(async (q, s) => {
  const d = parse(Hamper, q.body);
  const ps = await prisma.product.findMany({ where: { id: { in: d.items.map(i => i.productId) }, isActive: true } });
  const by = new Map(ps.map(p => [p.id, p])); if (by.size !== new Set(d.items.map(i => i.productId)).size) throw new HttpError(400, 'A selected product is unavailable');
  const est = hamperEstimate(d.items.map(i => ({ price: by.get(i.productId)!.priceMode === 'QUOTE' ? null : by.get(i.productId)!.price, quantity: i.quantity })));   // prices from DB only
  const { items, ...rest } = d;
  const hp = await prisma.hamper.create({ data: { ...rest, userId: q.auth.id, estimatedAmount: est.amount, items: { create: items } }, include: { items: true } });
  s.status(201).json({ hamper: hp, estimatedAmount: est.amount, partial: est.partial });
}));
extras.get('/hampers', requireCustomer, h(async (q, s) => s.json(await prisma.hamper.findMany({ where: { userId: q.auth.id }, orderBy: { createdAt: 'desc' }, include: { items: { include: { product: { select: { name: true } } } } } }))));

extras.post('/coupons/validate', requireCustomer, h(async (q, s) => {
  const d = parse(z.object({ code: z.string().trim().toUpperCase().max(40), amount: z.number().int().positive() }), q.body);
  const c = await prisma.coupon.findUnique({ where: { code: d.code } }); if (!c) throw new HttpError(404, 'Invalid coupon');
  try { s.json({ discount: couponDiscount(c, d.amount) }); } catch (e: any) { throw new HttpError(409, e.message); }
}));
extras.post('/reviews', requireCustomer, h(async (q, s) => {
  const d = parse(z.object({ productId: z.string(), rating: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() }), q.body);
  const bought = await prisma.orderItem.findFirst({ where: { productId: d.productId, order: { userId: q.auth.id, orderStatus: 'DELIVERED' } }, select: { orderId: true } });
  if (!bought) throw new HttpError(403, 'You can review products from delivered orders');
  s.status(201).json(await prisma.review.create({ data: { ...d, userId: q.auth.id, orderId: bought.orderId } }));   // PENDING until admin approves
}));
