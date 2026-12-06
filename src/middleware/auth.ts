import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../env.js';
import { prisma } from '../db.js';
// Customer and admin tokens use DIFFERENT secrets AND audiences: neither can be replayed against the other side.
export const signCustomer = (id: string) => jwt.sign({}, env.jwtSecret, { subject: id, audience: 'artizen-customer', expiresIn: '7d' });
export const signAdmin = (id: string) => jwt.sign({}, env.adminJwtSecret, { subject: id, audience: 'artizen-admin', expiresIn: '8h' });
const bearer = (q: Request) => (q.get('authorization') || '').replace(/^Bearer /, '');
const deny = (r: Response, c = 401) => r.status(c).json({ error: c === 401 ? 'Authentication required' : 'Forbidden' });
export async function requireCustomer(q: any, r: Response, n: NextFunction) {
  try {
    const p: any = jwt.verify(bearer(q), env.jwtSecret, { audience: 'artizen-customer' });
    const u = await prisma.user.findUnique({ where: { id: p.sub }, select: { id: true, isActive: true } });
    if (!u || !u.isActive) return deny(r);
    q.auth = { id: u.id, role: 'CUSTOMER' }; n();
  } catch { deny(r); }
}
export async function requireAdmin(q: any, r: Response, n: NextFunction) {
  try {
    const p: any = jwt.verify(bearer(q), env.adminJwtSecret, { audience: 'artizen-admin' });
    const a = await prisma.admin.findUnique({ where: { id: p.sub }, select: { id: true } });
    if (!a) return deny(r);
    q.auth = { id: a.id, role: 'ADMIN' }; n();
  } catch { deny(r); }
}
