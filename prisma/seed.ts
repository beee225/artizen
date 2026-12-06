try { process.loadEnvFile('.env'); } catch {}
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const email = process.env.ADMIN_EMAIL?.toLowerCase(), pw = process.env.ADMIN_PASSWORD;
if (!email || !pw || pw.length < 12) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 12+ characters');
await prisma.admin.upsert({ where: { email }, create: { name: 'Artizen Admin', email, passwordHash: await bcrypt.hash(pw, 12) }, update: {} });
await prisma.siteSetting.upsert({ where: { key: 'defaultAdvancePercent' }, create: { key: 'defaultAdvancePercent', value: process.env.DEFAULT_ADVANCE_PERCENT || '30' }, update: {} });
console.log('Seeded admin', email);
