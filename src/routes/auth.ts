import { Router } from 'express';
import bcrypt from 'bcrypt';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, parse, HttpError } from '../http.js';
import { signAdmin, signCustomer, requireCustomer } from '../middleware/auth.js';
import { verifyGoogle } from '../google.js';
import { randomBytes } from 'node:crypto';
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
const DUMMY = bcrypt.hashSync('not-a-real-password', 12);   // equalises timing when the email is unknown
const Email = z.string().trim().toLowerCase().email().max(120);
const Pwd = z.string().min(8).max(72);                       // bcrypt ignores bytes after 72
const Phone = z.string().regex(/^[+\d][\d\s-]{7,14}$/).optional();

export const customerAuth = Router();
customerAuth.post('/register', limiter, h(async (q, s) => {
  const d = parse(z.object({ name: z.string().trim().min(2).max(80), email: Email, phone: Phone, password: Pwd }), q.body);
  const u = await prisma.user.create({ data: { name: d.name, email: d.email, phone: d.phone, passwordHash: await bcrypt.hash(d.password, 12) }, select: { id: true, name: true, email: true } });
  s.status(201).json({ token: signCustomer(u.id), user: u });
}));
customerAuth.post('/login', limiter, h(async (q, s) => {
  const d = parse(z.object({ email: Email, password: z.string().max(72) }), q.body);
  const u = await prisma.user.findUnique({ where: { email: d.email } });
  const ok = await bcrypt.compare(d.password, u?.passwordHash ?? await DUMMY);
  if (!u || !ok || !u.isActive) throw new HttpError(401, 'Invalid email or password');
  s.json({ token: signCustomer(u.id), user: { id: u.id, name: u.name, email: u.email } });
}));
const Cred = z.object({ credential: z.string().min(20).max(4000) });
customerAuth.post('/google', limiter, h(async (q, s) => {
  const g = await verifyGoogle(parse(Cred, q.body).credential);
  let u = await prisma.user.findFirst({ where: { OR: [{ googleSub: g.sub }, { email: g.email }] } });
  if (u && u.googleSub && u.googleSub !== g.sub) throw new HttpError(401, 'Google account mismatch');
  if (u && !u.isActive) throw new HttpError(401, 'Account disabled');
  if (!u) u = await prisma.user.create({ data: { name: g.name, email: g.email, googleSub: g.sub, passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12) } });
  else if (!u.googleSub) u = await prisma.user.update({ where: { id: u.id }, data: { googleSub: g.sub } });
  s.json({ token: signCustomer(u.id), user: { id: u.id, name: u.name, email: u.email } });
}));
export const me = Router();
me.use(requireCustomer);
me.get('/', h(async (q, s) => s.json(await prisma.user.findUniqueOrThrow({ where: { id: q.auth.id }, select: { id: true, name: true, email: true, phone: true, addresses: true } }))));
me.patch('/', h(async (q, s) => {
  const d = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), phone: Phone }), q.body);
  s.json(await prisma.user.update({ where: { id: q.auth.id }, data: d, select: { id: true, name: true, email: true, phone: true } }));
}));
me.post('/addresses', h(async (q, s) => {
  const d = parse(z.object({ label: z.string().max(40).optional(), line1: z.string().min(3).max(150), line2: z.string().max(150).optional(), city: z.string().min(2).max(60), state: z.string().min(2).max(60), pincode: z.string().regex(/^\d{6}$/), phone: Phone, isDefault: z.boolean().optional() }), q.body);
  s.status(201).json(await prisma.address.create({ data: { ...d, userId: q.auth.id } }));
}));
me.delete('/addresses/:id', h(async (q, s) => { const r = await prisma.address.deleteMany({ where: { id: q.params.id, userId: q.auth.id } }); if (!r.count) throw new HttpError(404, 'Not found'); s.json({ ok: true }); }));

export const adminAuth = Router();   // login only. There is NO admin registration route anywhere.
adminAuth.post('/login', limiter, h(async (q, s) => {
  const d = parse(z.object({ email: Email, password: z.string().max(72) }), q.body);
  const a = await prisma.admin.findUnique({ where: { email: d.email } });
  const ok = await bcrypt.compare(d.password, a?.passwordHash ?? await DUMMY);
  if (!a || !ok) throw new HttpError(401, 'Invalid email or password');
  s.json({ token: signAdmin(a.id), admin: { id: a.id, name: a.name, email: a.email } });
}));
// Admin Google sign-in NEVER creates accounts: the Google email must already be an Admin row (created by `npm run seed`).
adminAuth.post('/google', limiter, h(async (q, s) => {
  const g = await verifyGoogle(parse(Cred, q.body).credential);
  const a = await prisma.admin.findUnique({ where: { email: g.email } });
  if (!a) throw new HttpError(403, 'This Google account is not authorised for admin access');
  if (a.googleSub && a.googleSub !== g.sub) throw new HttpError(403, 'Google account mismatch');
  if (!a.googleSub) await prisma.admin.update({ where: { id: a.id }, data: { googleSub: g.sub } });   // bind to the stable Google id on first use
  s.json({ token: signAdmin(a.id), admin: { id: a.id, name: a.name, email: a.email } });
}));
