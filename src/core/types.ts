/**
 * DineTill POS core — shared types.
 *
 * This `src/core/` layer is deliberately category-neutral: cart lines,
 * billing maths, inventory movements and sales reporting know nothing
 * about restaurants. The restaurant demo (tables, kitchen tickets, menu)
 * sits on top of it in `src/data/` and `src/App.tsx`, so a retail/mart or
 * pharmacy/café variant can reuse this core and only replace the
 * category layer (catalogue, fulfilment queue, labels).
 */

export type ID = string;

export interface CatalogItem {
  id: ID;
  name: string;
  category: string;
  price: number;
  stock: number;
  /** At or below this level the item is flagged as low stock. */
  lowAt: number;
  detail?: string;
  /** Barcode/SKU — keyboard-wedge scanners type this + Enter. */
  sku?: string;
}

export interface CartLine {
  lineId: ID;
  itemId: ID;
  name: string;
  unitPrice: number;
  qty: number;
  /** Category modifier, e.g. spice level for food, size for retail. */
  modifier: string;
  note: string;
  /** True once the line has been sent to the fulfilment queue (kitchen). */
  sent: boolean;
}

export type DiscountType = 'percent' | 'fixed';

export interface BillSettings {
  discountType: DiscountType;
  discountValue: number;
  taxRate: number; // percent
  serviceRate: number; // percent
}

export interface BillTotals {
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  total: number;
}

export type PaymentMethod = 'cash' | 'card';

export interface CompletedSale {
  id: ID;
  reference: string;
  /** Where the sale happened, e.g. "Table 4" — category layer decides. */
  contextLabel: string;
  guests: number;
  lines: CartLine[];
  settings: BillSettings;
  totals: BillTotals;
  payment: PaymentMethod;
  tendered: number | null;
  change: number | null;
  splitParts: number;
  completedAt: number;
  voided: boolean;
  voidReason?: string;
}
