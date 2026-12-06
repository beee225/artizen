// All money is INTEGER PAISE. Never use floats for amounts.
export const rupeesToPaise = (r: number): number => {
  const p = Math.round(r * 100);
  if (!Number.isSafeInteger(p) || p < 0) throw new Error('Invalid amount');
  return p;
};
export function splitAmount(totalPaise: number, advancePct: number) {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0) throw new Error('Invalid total');
  if (!Number.isInteger(advancePct) || advancePct < 1 || advancePct > 100) throw new Error('Advance % must be an integer 1-100');
  const advance = Math.floor((totalPaise * advancePct + 50) / 100); // integer rounding
  return { advance, balance: totalPaise - advance };
}
export const formatINR = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 });
