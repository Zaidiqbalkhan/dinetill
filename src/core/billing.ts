import type { BillSettings, BillTotals, CartLine } from './types';

/** Round to cents, avoiding binary floating-point drift in totals. */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const money = (n: number): string =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function lineTotal(line: CartLine): number {
  return round2(line.unitPrice * line.qty);
}

/**
 * Bill maths shared by every POS category:
 * subtotal → discount (percent or fixed, capped at the subtotal)
 * → service charge and tax, each applied to the discounted amount.
 */
export function calculateBill(lines: CartLine[], settings: BillSettings): BillTotals {
  const subtotal = round2(lines.reduce((sum, l) => sum + lineTotal(l), 0));
  const rawDiscount =
    settings.discountType === 'percent'
      ? (subtotal * clamp(settings.discountValue, 0, 100)) / 100
      : Math.max(0, settings.discountValue);
  const discount = round2(Math.min(rawDiscount, subtotal));
  const taxable = round2(subtotal - discount);
  const service = round2((taxable * clamp(settings.serviceRate, 0, 100)) / 100);
  const tax = round2((taxable * clamp(settings.taxRate, 0, 100)) / 100);
  return { subtotal, discount, service, tax, total: round2(taxable + service + tax) };
}

/** Equal split: per-person amount for `parts` people (minimum 1). */
export function splitPerPerson(total: number, parts: number): number {
  const p = Math.max(1, Math.floor(parts) || 1);
  return round2(total / p);
}

/** Change due for a cash tender, or null when the tender is short. */
export function cashChange(total: number, tendered: number): number | null {
  if (!Number.isFinite(tendered) || tendered < total) return null;
  return round2(tendered - total);
}

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
