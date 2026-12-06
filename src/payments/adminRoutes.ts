import { Router } from 'express';
import { z } from 'zod';
import { h, parse } from '../http.js';
import { prisma } from '../db.js';
import { requestRefund, reconcile } from './service.js';
export const adminPayments = Router();   // mounted behind requireAdmin
adminPayments.get('/', h(async (q, s) => {
  const f = parse(z.object({ status: z.enum(['CREATED', 'CAPTURED', 'FAILED', 'REVIEW', 'REFUNDED']).optional(), order: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), page: z.coerce.number().int().min(1).default(1) }), q.query);
  const where = { ...(f.status && { paymentStatus: f.status }), ...(f.order && { order: { code: { contains: f.order.toUpperCase() } } }), ...((f.from || f.to) && { createdAt: { ...(f.from && { gte: f.from }), ...(f.to && { lte: f.to }) } }) };
  const [rows, total] = await Promise.all([prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (f.page - 1) * 50, take: 50, include: { order: { select: { code: true, user: { select: { name: true, email: true, phone: true } } } } } }), prisma.payment.count({ where })]);
  s.json({ rows, total });
}));
adminPayments.get('/summary', h(async (_q, s) => {
  const live = { orderStatus: { not: 'CANCELLED' as const }, quotationApprovedAt: { not: null } };
  const [a, failed, review, outs] = await Promise.all([
    prisma.order.aggregate({ where: live, _sum: { totalAmount: true, advancePaid: true, balancePaid: true, refundedAmount: true } }),
    prisma.payment.count({ where: { paymentStatus: 'FAILED' } }), prisma.payment.count({ where: { paymentStatus: 'REVIEW' } }),
    prisma.order.findMany({ where: live, select: { totalAmount: true, advancePaid: true, balancePaid: true } })]);
  const outstanding = outs.reduce((n, o) => n + Math.max(0, o.totalAmount - o.advancePaid - o.balancePaid), 0);
  s.json({ totalQuoted: a._sum.totalAmount ?? 0, advanceCollected: a._sum.advancePaid ?? 0, balanceCollected: a._sum.balancePaid ?? 0, refunded: a._sum.refundedAmount ?? 0, outstanding, failedPayments: failed, needsReview: review });
}));
adminPayments.post('/:id/refund', h(async (q, s) => s.json(await requestRefund(q.params.id, parse(z.object({ amount: z.number().int().positive().optional() }), q.body).amount))));
adminPayments.post('/reconcile', h(async (_q, s) => s.json(await reconcile())));
