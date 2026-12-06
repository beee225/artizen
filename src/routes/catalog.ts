import { Router } from 'express';
import { z } from 'zod';
import { v2 as cloudinary } from 'cloudinary';
import { prisma } from '../db.js';
import { h, parse, HttpError } from '../http.js';
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
export const publicCatalog = Router();
publicCatalog.get('/categories', h(async (_q, s) => s.json(await prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }))));
publicCatalog.get('/products', h(async (q, s) => {
  const f = parse(z.object({ category: z.string().optional(), q: z.string().max(80).optional(), featured: z.coerce.boolean().optional(), page: z.coerce.number().int().min(1).default(1) }), q.query);
  const where = { isActive: true, ...(f.category && { category: { slug: f.category } }), ...(f.featured && { isFeatured: true }), ...(f.q && { name: { contains: f.q, mode: 'insensitive' as const } }) };
  const [rows, total] = await Promise.all([prisma.product.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }], skip: (f.page - 1) * 24, take: 24, include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 }, category: { select: { slug: true, name: true } } } }), prisma.product.count({ where })]);
  s.json({ rows, total });
}));
publicCatalog.get('/products/:slug', h(async (q, s) => {
  const p = await prisma.product.findFirst({ where: { slug: q.params.slug, isActive: true }, include: { images: { orderBy: { sortOrder: 'asc' } }, category: true, inventory: { select: { trackStock: true, quantity: true } }, reviews: { where: { status: 'APPROVED' }, take: 20, orderBy: { createdAt: 'desc' }, select: { rating: true, comment: true, createdAt: true, user: { select: { name: true } } } } } });
  if (!p) throw new HttpError(404, 'Product not found'); s.json(p);
}));

export const adminCatalog = Router();   // mounted behind requireAdmin
const Cat = z.object({ name: z.string().min(2).max(80), description: z.string().max(500).optional(), imageUrl: z.string().url().optional(), sortOrder: z.number().int().default(0), isActive: z.boolean().default(true) });
adminCatalog.get('/categories', h(async (_q, s) => s.json(await prisma.category.findMany({ orderBy: { sortOrder: 'asc' }, include: { _count: { select: { products: true } } } }))));
adminCatalog.post('/categories', h(async (q, s) => { const d = parse(Cat, q.body); s.status(201).json(await prisma.category.create({ data: { ...d, slug: slug(d.name) } })); }));
adminCatalog.patch('/categories/:id', h(async (q, s) => s.json(await prisma.category.update({ where: { id: q.params.id }, data: parse(Cat.partial(), q.body) }))));
adminCatalog.delete('/categories/:id', h(async (q, s) => { if (await prisma.product.count({ where: { categoryId: q.params.id } })) throw new HttpError(409, 'Category still has products'); await prisma.category.delete({ where: { id: q.params.id } }); s.json({ ok: true }); }));
const Prod = z.object({ categoryId: z.string(), name: z.string().min(2).max(120), description: z.string().max(4000).optional(), priceMode: z.enum(['FIXED', 'FROM', 'QUOTE']).default('FIXED'), price: z.number().int().min(0).nullable().optional(), variants: z.array(z.object({ label: z.string(), price: z.number().int().min(0) })).optional(), allowMessage: z.boolean().default(true), allowPhotoUpload: z.boolean().default(false), isActive: z.boolean().default(true), isFeatured: z.boolean().default(false), sortOrder: z.number().int().default(0) });
adminCatalog.get('/products', h(async (_q, s) => s.json(await prisma.product.findMany({ orderBy: { createdAt: 'desc' }, include: { images: true, inventory: true, category: { select: { name: true } } } }))));
adminCatalog.post('/products', h(async (q, s) => { const d = parse(Prod, q.body); s.status(201).json(await prisma.product.create({ data: { ...d, price: d.price ?? null, slug: `${slug(d.name)}-${Math.random().toString(36).slice(2, 6)}`, inventory: { create: {} } } })); }));
adminCatalog.patch('/products/:id', h(async (q, s) => s.json(await prisma.product.update({ where: { id: q.params.id }, data: parse(Prod.partial(), q.body) }))));
adminCatalog.delete('/products/:id', h(async (q, s) => { await prisma.product.update({ where: { id: q.params.id }, data: { isActive: false } }); s.json({ ok: true }); })); // soft delete keeps order history intact
adminCatalog.post('/products/:id/images', h(async (q, s) => { const d = parse(z.object({ url: z.string().url(), publicId: z.string().optional(), sortOrder: z.number().int().default(0) }), q.body); s.status(201).json(await prisma.productImage.create({ data: { ...d, productId: q.params.id } })); }));
adminCatalog.delete('/images/:id', h(async (q, s) => { const i = await prisma.productImage.delete({ where: { id: q.params.id } }); if (i.publicId) await cloudinary.uploader.destroy(i.publicId).catch(() => {}); s.json({ ok: true }); }));
adminCatalog.put('/products/:id/inventory', h(async (q, s) => { const d = parse(z.object({ trackStock: z.boolean(), quantity: z.number().int().min(0), lowStockAt: z.number().int().min(0).default(3) }), q.body); s.json(await prisma.inventory.upsert({ where: { productId: q.params.id }, create: { ...d, productId: q.params.id }, update: d })); }));
