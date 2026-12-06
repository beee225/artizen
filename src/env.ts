try { process.loadEnvFile('.env'); } catch { /* no .env file: platform env vars are used */ }
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`Missing env ${k}`); return v; };
export const env = {
  port: Number(process.env.PORT || 4000),
  prod: process.env.NODE_ENV === 'production',
  appUrl: process.env.APP_URL || 'http://localhost:4000',
  jwtSecret: need('JWT_SECRET'),
  adminJwtSecret: need('ADMIN_JWT_SECRET'),
  rzKeyId: need('RAZORPAY_KEY_ID'),
  rzKeySecret: need('RAZORPAY_KEY_SECRET'),
  rzWebhookSecret: need('RAZORPAY_WEBHOOK_SECRET'),
  defaultAdvance: Number(process.env.DEFAULT_ADVANCE_PERCENT || 30),
};
if (env.jwtSecret === env.adminJwtSecret) throw new Error('JWT_SECRET and ADMIN_JWT_SECRET must differ');
if (env.prod && env.rzKeyId.startsWith('rzp_test_')) console.warn('WARNING: production with Razorpay TEST keys');
