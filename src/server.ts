import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { env } from './env.js';
import { prisma } from './db.js';
import { notFound } from './http.js';
import { requireAdmin, requireCustomer } from './middleware/auth.js';
import { customerAuth, adminAuth, me } from './routes/auth.js';
import { publicCatalog, adminCatalog } from './routes/catalog.js';
import { customerOrders, adminOrders } from './routes/orders.js';
import { uploads } from './routes/uploads.js';
import { payments } from './payments/routes.js';
import { googleClientId } from './google.js';
import { adminPayments } from './payments/adminRoutes.js';
import { adminMisc } from './routes/adminMisc.js';
import { extras } from './routes/customerExtras.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));          // storefront uses inline styles/scripts; tighten once it is split into files
app.use(cors({ origin: env.appUrl }));
app.use('/api/payments', payments);                          // BEFORE express.json(): the webhook needs the raw body
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));
app.get('/api/health', async (_q, s) => { await prisma.$queryRaw`SELECT 1`; s.json({ ok: true }); });

app.get('/api/config', (_q, s) => s.json({ googleClientId }));   // public client id only
// ---- one API, two audiences ----
app.use('/api/auth', customerAuth);
app.use('/api/me', me);
app.use('/api', publicCatalog);
app.use('/api', extras);
app.use('/api/uploads', requireCustomer, uploads('artizen/customer-photos'));
app.use('/api/orders', requireCustomer, customerOrders);
app.use('/api/admin/auth', adminAuth);                       // login only
app.use('/api/admin/uploads', requireAdmin, uploads('artizen/products'));
app.use('/api/admin/orders', requireAdmin, adminOrders);
app.use('/api/admin/payments', requireAdmin, adminPayments);
app.use('/api/admin', requireAdmin, adminMisc);
app.use('/api/admin', requireAdmin, adminCatalog);
app.use('/api', notFound);

// ---- frontends: / = customer storefront, /admin = admin app (static files, but ALL data access is gated by the API) ----
const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
app.use('/admin', express.static(path.join(pub, 'admin')));
app.get(/^\/admin(\/.*)?$/, (_q, s) => { const f = path.join(pub, 'admin', 'index.html'); existsSync(f) ? s.sendFile(f) : s.status(404).send('Admin app not built yet'); });
app.use(express.static(pub));
app.get('*', (_q, s) => s.sendFile(path.join(pub, 'index.html')));
app.listen(env.port, () => console.log(`Artizen API on :${env.port}`));
