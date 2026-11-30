import { formatMoney } from './payroll';

// "15-16 ← 1500 ج.م" / "20+ ← 2000 ج.م + 500" for a tier of a plan (display only; the API does the math)
export function tierLabel(tier, tiers) {
  const next = [...tiers].sort((a, b) => a.min - b.min).find((t) => t.min > tier.min);
  const range = next ? (next.min - 1 > tier.min ? `${tier.min}-${next.min - 1}` : `${tier.min}`) : `${tier.min}+`;
  return `${range} ← ${formatMoney(tier.amount)}${tier.extra > 0 ? ` + ${formatMoney(tier.extra)}` : ''}`;
}
