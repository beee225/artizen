import { env } from '../env.js';
// Minimal Razorpay REST client (no SDK). Secrets come from env only and never reach the frontend.
const auth = 'Basic ' + Buffer.from(`${env.rzKeyId}:${env.rzKeySecret}`).toString('base64');
async function rz(path: string, init: RequestInit = {}) {
  const r = await fetch('https://api.razorpay.com/v1' + path, { ...init, headers: { Authorization: auth, 'Content-Type': 'application/json' } });
  const j: any = await r.json(); if (!r.ok) throw new Error(j?.error?.description || 'Razorpay error'); return j;
}
export const createRzOrder = (amount: number, receipt: string, notes: Record<string, string>) =>
  rz('/orders', { method: 'POST', body: JSON.stringify({ amount, currency: 'INR', receipt, notes, payment_capture: 1 }) });
export const fetchRzPayment = (id: string) => rz('/payments/' + id);
export const fetchOrderPayments = (rzOrderId: string) => rz(`/orders/${rzOrderId}/payments`);
export const refundRzPayment = (id: string, amount: number) => rz(`/payments/${id}/refund`, { method: 'POST', body: JSON.stringify({ amount }) });
export const publicKeyId = env.rzKeyId; // key id is public by design; the secret is never exported
