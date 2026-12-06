import { formatINR } from './payments/money.js';
type O = { code: string; totalAmount: number; advanceAmount: number; advancePercentage: number; advancePaid: number; balancePaid: number; user: { name: string; phone: string | null } };
const out = (o: O) => Math.max(0, o.totalAmount - o.advancePaid - o.balancePaid);
export const KINDS = ['quote', 'advreq', 'advok', 'prep', 'balreq', 'full', 'disp'] as const;
export type Kind = typeof KINDS[number];
export const message = (k: Kind, o: O) => ({
  quote: `Hello ${o.user.name}, your Artizen quotation for order ${o.code} is ready. Please review and approve it in your account.`,
  advreq: `Hello ${o.user.name}, to start preparing order ${o.code}, please pay the advance of ${formatINR(o.advanceAmount)} (${o.advancePercentage}%) from your account. Payment is confirmed only after our system verifies it.`,
  advok: `Thank you ${o.user.name}! We have verified your advance of ${formatINR(o.advancePaid)} for ${o.code}. Remaining balance: ${formatINR(out(o))}.`,
  prep: `Update on ${o.code}: your gift is being handcrafted. We’ll message you when it is ready.`,
  balreq: `Hello ${o.user.name}, your gift ${o.code} is ready! Please pay the remaining balance of ${formatINR(out(o))} from your account so we can dispatch it.`,
  full: `Payment completed for ${o.code}. Total received ${formatINR(o.advancePaid + o.balancePaid)}. Thank you, ${o.user.name}!`,
  disp: `Great news ${o.user.name}! Order ${o.code} has been dispatched.`,
})[k];
export const waUrl = (phone: string | null, text: string) => {
  const d = (phone || '').replace(/\D/g, ''), n = d.length === 10 ? '91' + d : d;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;   // WhatsApp only informs; payment truth comes from the verified backend
};
