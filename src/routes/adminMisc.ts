import { Router } from 'express';
import { z } from 'zod';
import { prisma, getSetting } from '../db.js';
import { h, parse, HttpError } from '../http.js';
import { env } from '../env.js';
export const adminMisc = Router();   // mounted behind requireAdmin
adminMisc.get('/dashboard', h(async (_q, s) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [byStatus, newToday, awaitingQuote, customers] = await Promise.all([
    prisma.order.groupBy({ by: ['orderStatus'], _count: true }),
    prisma.order.count({ where: { createdAt: { gte: today } } }),
    prisma.order.count({ where: { orderStatus: { in: ['SUBMITTED', 'QUOTE_REJECTED'] } } }),
    prisma.user.count()]);
  s.json({ byStatus: Object.fromEntries(byStatus.map(r => [r.orderStatus, r._count])), newToday, awaitingQuote, customers });
}));
adminMisc.get('/customers', h(async (_q, s) => s.json(await prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true, _count: { select: { orders: true } } } }))));
adminMisc.patch('/customers/:id', h(async (q, s) => s.json(await prisma.user.update({ where: { id: q.params.id }, data: parse(z.object({ isActive: z.boolean() }), q.body), select: { id: true, isActive: true } }))));
const SETTINGS = { defaultAdvancePercent: String(env.defaultAdvance), balanceDeadlineDays: '7', storeName: 'Artizen', whatsappNumber: '918304095645', announcement: '', contactPhone: '' } as Record<string, string>;
adminMisc.get('/settings', h(async (_q, s) => {
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: Object.keys(SETTINGS) } } });
  const m = { ...SETTINGS, ...Object.fromEntries(rows.map(r => [r.key, r.value])) };
  s.json({ ...m, defaultAdvancePercent: Number(m.defaultAdvancePercent), balanceDeadlineDays: Number(m.balanceDeadlineDays) });
}));
adminMisc.put('/settings', h(async (q, s) => {
  const d = parse(z.object({ defaultAdvancePercent: z.number().int().min(1).max(100), balanceDeadlineDays: z.number().int().min(1).max(90), storeName: z.string().max(60), whatsappNumber: z.string().regex(/^\d{10,15}$/), announcement: z.string().max(200), contactPhone: z.string().max(20) }).partial(), q.body);
  for (const [k, v] of Object.entries(d)) await prisma.siteSetting.upsert({ where: { key: k }, create: { key: k, value: String(v) }, update: { value: String(v) } });
  s.json(d);
}));
const Coupon = z.object({ code: z.string().trim().toUpperCase().min(3).max(30), type: z.enum(['PERCENT', 'FLAT']), value: z.number().int().positive(), minOrder: z.number().int().min(0).default(0), maxUses: z.number().int().positive().nullable().optional(), expiresAt: z.coerce.date().nullable().optional(), isActive: z.boolean().default(true) });
adminMisc.get('/coupons', h(async (_q, s) => s.json(await prisma.coupon.findMany({ orderBy: { code: 'asc' } }))));
adminMisc.post('/coupons', h(async (q, s) => { const d = parse(Coupon, q.body); if (d.type === 'PERCENT' && d.value > 100) throw new HttpError(400, 'Percent must be 1-100'); s.status(201).json(await prisma.coupon.create({ data: d })); }));
adminMisc.patch('/coupons/:id', h(async (q, s) => s.json(await prisma.coupon.update({ where: { id: q.params.id }, data: parse(Coupon.partial(), q.body) }))));
adminMisc.delete('/coupons/:id', h(async (q, s) => { await prisma.coupon.update({ where: { id: q.params.id }, data: { isActive: false } }); s.json({ ok: true }); }));
adminMisc.get('/reviews', h(async (q, s) => s.json(await prisma.review.findMany({ where: q.query.status ? { status: String(q.query.status) as any } : {}, orderBy: { createdAt: 'desc' }, take: 200, include: { user: { select: { name: true } }, product: { select: { name: true } } } }))));
adminMisc.patch('/reviews/:id', h(async (q, s) => s.json(await prisma.review.update({ where: { id: q.params.id }, data: parse(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']) }), q.body) }))));
const Banner = z.object({ title: z.string().min(1).max(100), imageUrl: z.string().url(), link: z.string().max(300).optional(), sortOrder: z.number().int().default(0), isActive: z.boolean().default(true) });
adminMisc.get('/banners', h(async (_q, s) => s.json(await prisma.banner.findMany({ orderBy: { sortOrder: 'asc' } }))));
adminMisc.post('/banners', h(async (q, s) => s.status(201).json(await prisma.banner.create({ data: parse(Banner, q.body) }))));
adminMisc.patch('/banners/:id', h(async (q, s) => s.json(await prisma.banner.update({ where: { id: q.params.id }, data: parse(Banner.partial(), q.body) }))));
adminMisc.delete('/banners/:id', h(async (q, s) => { await prisma.banner.delete({ where: { id: q.params.id } }); s.json({ ok: true }); }));
adminMisc.get('/hampers', h(async (_q, s) => s.json(await prisma.hamper.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { user: { select: { name: true } }, items: { include: { product: { select: { name: true } } } } } }))));
adminMisc.get('/wishlists', h(async (_q, s) => {   // what customers are saving: demand signal per product
  const g = await prisma.wishlistItem.groupBy({ by: ['productId'], _count: true, orderBy: { _count: { productId: 'desc' } }, take: 20 });
  const ps = await prisma.product.findMany({ where: { id: { in: g.map(x => x.productId) } }, select: { id: true, name: true } }); const nm = new Map(ps.map(p => [p.id, p.name]));
  s.json(g.map(x => ({ productId: x.productId, name: nm.get(x.productId), saves: x._count })));
}));
adminMisc.get('/analytics', h(async (_q, s) => {   // all figures come from captured payments / real order rows
  const from = new Date(Date.now() - 90 * 864e5);
  const [pays, top] = await Promise.all([prisma.payment.findMany({ where: { paymentStatus: 'CAPTURED', paidAt: { gte: from } }, select: { amount: true, paidAt: true, paymentType: true } }),
    prisma.orderItem.groupBy({ by: ['nameSnapshot'], _sum: { quantity: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 10 })]);
  const daily: Record<string, number> = {}; for (const p of pays) { const k = p.paidAt!.toISOString().slice(0, 10); daily[k] = (daily[k] ?? 0) + p.amount; }
  s.json({ revenueByDay: Object.entries(daily).sort().map(([date, amount]) => ({ date, amount })), topItems: top.map(t => ({ name: t.nameSnapshot, quantity: t._sum.quantity ?? 0 })), collected90d: pays.reduce((n, p) => n + p.amount, 0) });
}));
