import { PrismaClient } from '@prisma/client';
export const prisma = new PrismaClient();
export const getSetting = async (key: string, fallback: string) => (await prisma.siteSetting.findUnique({ where: { key } }))?.value ?? fallback;
