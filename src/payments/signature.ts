import { createHmac, timingSafeEqual } from 'node:crypto';
const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
/** Checkout callback: HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, key_secret) */
export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: string, secret: string) =>
  safeEq(createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex'), String(signature || ''));
/** Webhook: HMAC_SHA256(RAW request body, webhook_secret). Must receive the unparsed body. */
export const verifyWebhookSignature = (rawBody: string | Buffer, signature: string, secret: string) =>
  safeEq(createHmac('sha256', secret).update(rawBody).digest('hex'), String(signature || ''));
