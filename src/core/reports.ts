import { round2 } from './billing';
import type { CompletedSale } from './types';

const sameDay = (ts: number, ref: Date): boolean => {
  const d = new Date(ts);
  return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
};

/** Sales that count toward reports: today's, excluding voided/refunded. */
export function todaysSales(sales: CompletedSale[], now = new Date()): CompletedSale[] {
  return sales.filter((s) => !s.voided && sameDay(s.completedAt, now));
}

export interface DayReport {
  revenue: number;
  orders: number;
  averageTicket: number;
  cashTotal: number;
  cashCount: number;
  cardTotal: number;
  cardCount: number;
  taxCollected: number;
  discountsGiven: number;
  topItems: { name: string; qty: number; revenue: number }[];
}

export function buildDayReport(sales: CompletedSale[], now = new Date()): DayReport {
  const today = todaysSales(sales, now);
  const revenue = round2(today.reduce((sum, s) => sum + s.totals.total, 0));
  const cash = today.filter((s) => s.payment === 'cash');
  const card = today.filter((s) => s.payment === 'card');

  const byItem = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const sale of today) {
    for (const line of sale.lines) {
      const row = byItem.get(line.itemId) ?? { name: line.name, qty: 0, revenue: 0 };
      row.qty += line.qty;
      row.revenue = round2(row.revenue + line.unitPrice * line.qty);
      byItem.set(line.itemId, row);
    }
  }

  return {
    revenue,
    orders: today.length,
    averageTicket: today.length ? round2(revenue / today.length) : 0,
    cashTotal: round2(cash.reduce((sum, s) => sum + s.totals.total, 0)),
    cashCount: cash.length,
    cardTotal: round2(card.reduce((sum, s) => sum + s.totals.total, 0)),
    cardCount: card.length,
    taxCollected: round2(today.reduce((sum, s) => sum + s.totals.tax, 0)),
    discountsGiven: round2(today.reduce((sum, s) => sum + s.totals.discount, 0)),
    topItems: [...byItem.values()].sort((a, b) => b.qty - a.qty).slice(0, 6),
  };
}

export interface HourBucket { hour: number; label: string; revenue: number; orders: number }

/** Today's revenue bucketed by hour — feeds the hourly sales bar chart. */
export function hourlySales(sales: CompletedSale[], now = new Date()): HourBucket[] {
  const buckets = new Map<number, HourBucket>();
  for (const sale of todaysSales(sales, now)) {
    const hour = new Date(sale.completedAt).getHours();
    const bucket = buckets.get(hour) ?? {
      hour,
      label: new Date(sale.completedAt).toLocaleTimeString('en-US', { hour: 'numeric' }),
      revenue: 0,
      orders: 0,
    };
    bucket.revenue = round2(bucket.revenue + sale.totals.total);
    bucket.orders += 1;
    buckets.set(hour, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.hour - b.hour);
}
