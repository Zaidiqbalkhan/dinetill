import type { CartLine, CatalogItem } from './types';

/** Deduct sold quantities from stock (never below zero). Returns a new catalogue. */
export function deductStock(items: CatalogItem[], lines: CartLine[]): CatalogItem[] {
  const sold = new Map<string, number>();
  for (const l of lines) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
  return items.map((item) =>
    sold.has(item.id) ? { ...item, stock: Math.max(0, item.stock - (sold.get(item.id) ?? 0)) } : item,
  );
}

/** Put quantities back — used when a completed sale is voided/refunded. */
export function restoreStock(items: CatalogItem[], lines: CartLine[]): CatalogItem[] {
  const back = new Map<string, number>();
  for (const l of lines) back.set(l.itemId, (back.get(l.itemId) ?? 0) + l.qty);
  return items.map((item) =>
    back.has(item.id) ? { ...item, stock: item.stock + (back.get(item.id) ?? 0) } : item,
  );
}

export function restock(items: CatalogItem[], itemId: string, qty: number): CatalogItem[] {
  return items.map((item) => (item.id === itemId ? { ...item, stock: item.stock + Math.max(0, qty) } : item));
}

export const isSoldOut = (item: CatalogItem): boolean => item.stock <= 0;
export const isLowStock = (item: CatalogItem): boolean => item.stock > 0 && item.stock <= item.lowAt;
