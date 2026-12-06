import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';
export class HttpError extends Error { constructor(public status: number, m: string) { super(m); } }
/** Async wrapper: HttpError/Zod -> clean JSON; anything else -> generic 500 (no internals leaked). */
export const h = (fn: (req: any, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) =>
  fn(req, res).catch((e: any) => {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    if (e instanceof ZodError) return res.status(400).json({ error: 'Invalid input', details: e.flatten().fieldErrors });
    if (e?.code === 'P2002') return res.status(409).json({ error: 'Already exists' });
    if (e?.code === 'P2025') return res.status(404).json({ error: 'Not found' });
    console.error(e); res.status(500).json({ error: 'Server error' });
  });
export const parse = <T extends ZodTypeAny>(s: T, v: unknown): z.infer<T> => s.parse(v);
export const notFound = (_q: Request, r: Response, _n: NextFunction) => r.status(404).json({ error: 'Not found' });
