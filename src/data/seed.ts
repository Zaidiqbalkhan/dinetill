import { calculateBill } from '../core/billing';
import type { BillSettings, CartLine, CatalogItem, CompletedSale } from '../core/types';

/**
 * Restaurant category layer: tables, kitchen tickets and the demo menu.
 * Everything here is fictional sample data for one invented restaurant,
 * "The Copper Pan". No real business, people or contact details.
 */

export type TableStatus = 'free' | 'occupied' | 'bill';

export interface DiningTable {
  id: string;
  label: string;
  seats: number;
  zone: string;
  status: TableStatus;
  guests: number;
  openedAt: number | null;
}

export interface OpenOrder {
  id: string;
  tableId: string;
  lines: CartLine[];
  settings: BillSettings;
  createdAt: number;
}

export type KitchenStatus = 'new' | 'preparing' | 'ready' | 'served';

export interface KitchenTicket {
  id: string;
  tableLabel: string;
  lines: { name: string; qty: number; modifier: string; note: string }[];
  status: KitchenStatus;
  createdAt: number;
}

export interface PosState {
  tables: DiningTable[];
  items: CatalogItem[];
  orders: OpenOrder[];
  tickets: KitchenTicket[];
  sales: CompletedSale[];
  nextSaleNumber: number;
}

export const RESTAURANT_NAME = 'The Copper Pan';
export const MODIFIERS = ['As served', 'Mild', 'Medium spice', 'Hot', 'No spice'];
export const DEFAULT_SETTINGS: BillSettings = {
  discountType: 'percent',
  discountValue: 0,
  taxRate: 8,
  serviceRate: 5,
};

const MENU: [string, string, number, number, string][] = [
  // name, category, price, stock, detail
  ['Tomato Basil Soup', 'Starters', 7.5, 24, 'Roasted tomato, basil oil'],
  ['Crispy Calamari', 'Starters', 11, 16, 'Lemon aioli'],
  ['Garden Salad', 'Starters', 8, 30, 'House dressing'],
  ['Garlic Flatbread', 'Starters', 6.5, 4, 'Wood-fired, herb butter'],
  ['Grilled Chicken Plate', 'Mains', 17.5, 22, 'Herb rice, grilled vegetables'],
  ['Beef Burger', 'Mains', 15, 26, 'Cheddar, house sauce, fries'],
  ['Margherita Pizza', 'Mains', 13.5, 20, 'Tomato, mozzarella, basil'],
  ['Chicken Alfredo Pasta', 'Mains', 16, 18, 'Cream sauce, parmesan'],
  ['Vegetable Stir Fry', 'Mains', 13, 15, 'Ginger soy glaze, jasmine rice'],
  ['Salmon Fillet', 'Mains', 21, 3, 'Lemon butter, seasonal greens'],
  ['Lamb Chops', 'Grill', 24, 12, 'Mint chimichurri'],
  ['BBQ Chicken Wings', 'Grill', 12.5, 28, 'Smoky glaze, 8 pieces'],
  ['Mixed Grill Platter', 'Grill', 29, 9, 'For two, assorted skewers'],
  ['Ribeye Steak', 'Grill', 27, 0, 'Peppercorn sauce'],
  ['French Fries', 'Sides', 5, 60, 'Sea salt'],
  ['Onion Rings', 'Sides', 5.5, 34, 'Smoked paprika'],
  ['Coleslaw', 'Sides', 4, 26, 'Creamy house slaw'],
  ['Mint Lemonade', 'Drinks', 5, 48, 'Fresh mint'],
  ['Iced Tea', 'Drinks', 4, 52, 'Peach or lemon'],
  ['Cold Coffee', 'Drinks', 6, 31, 'Blended, lightly sweet'],
  ['Orange Juice', 'Drinks', 5.5, 27, 'Freshly squeezed'],
  ['Chocolate Brownie', 'Desserts', 7, 19, 'Warm, vanilla scoop'],
  ['Cheesecake Slice', 'Desserts', 7.5, 14, 'Berry compote'],
  ['Fruit Sorbet', 'Desserts', 6, 2, 'Seasonal fruit'],
];

export const CATEGORIES = ['All', ...Array.from(new Set(MENU.map((m) => m[1])))];

const line = (
  item: CatalogItem,
  qty: number,
  modifier = 'As served',
  note = '',
  sent = true,
): CartLine => ({
  lineId: `seed-${item.id}-${qty}-${modifier}`,
  itemId: item.id,
  name: item.name,
  unitPrice: item.price,
  qty,
  modifier,
  note,
  sent,
});

export function buildSeedState(now = Date.now()): PosState {
  const items: CatalogItem[] = MENU.map(([name, category, price, stock, detail], i) => ({
    id: `item-${i + 1}`,
    name,
    category,
    price,
    stock,
    lowAt: 5,
    detail,
    sku: `DT-${String(i + 1).padStart(3, '0')}`,
  }));
  const byName = (name: string): CatalogItem => items.find((i) => i.name === name) as CatalogItem;

  const tables: DiningTable[] = [
    { id: 't1', label: 'Table 1', seats: 2, zone: 'Window', status: 'occupied', guests: 2, openedAt: now - 38 * 60000 },
    { id: 't2', label: 'Table 2', seats: 4, zone: 'Window', status: 'free', guests: 0, openedAt: null },
    { id: 't3', label: 'Table 3', seats: 4, zone: 'Main hall', status: 'occupied', guests: 3, openedAt: now - 22 * 60000 },
    { id: 't4', label: 'Table 4', seats: 6, zone: 'Main hall', status: 'free', guests: 0, openedAt: null },
    { id: 't5', label: 'Table 5', seats: 4, zone: 'Main hall', status: 'bill', guests: 4, openedAt: now - 74 * 60000 },
    { id: 't6', label: 'Table 6', seats: 2, zone: 'Terrace', status: 'free', guests: 0, openedAt: null },
    { id: 't7', label: 'Table 7', seats: 8, zone: 'Terrace', status: 'free', guests: 0, openedAt: null },
    { id: 't8', label: 'Table 8', seats: 4, zone: 'Terrace', status: 'free', guests: 0, openedAt: null },
    { id: 't9', label: 'Table 9', seats: 6, zone: 'Main hall', status: 'free', guests: 0, openedAt: null },
    { id: 't10', label: 'Table 10', seats: 2, zone: 'Window', status: 'free', guests: 0, openedAt: null },
    { id: 't11', label: 'Table 11', seats: 4, zone: 'Main hall', status: 'free', guests: 0, openedAt: null },
    { id: 't12', label: 'Table 12', seats: 10, zone: 'Private', status: 'free', guests: 0, openedAt: null },
  ];

  const orders: OpenOrder[] = [
    {
      id: 'order-t1',
      tableId: 't1',
      createdAt: now - 38 * 60000,
      settings: { ...DEFAULT_SETTINGS },
      lines: [line(byName('Margherita Pizza'), 1), line(byName('Mint Lemonade'), 2)],
    },
    {
      id: 'order-t3',
      tableId: 't3',
      createdAt: now - 22 * 60000,
      settings: { ...DEFAULT_SETTINGS },
      lines: [
        line(byName('Beef Burger'), 2, 'Medium spice'),
        line(byName('French Fries'), 1),
        line(byName('Iced Tea'), 3),
      ],
    },
    {
      id: 'order-t5',
      tableId: 't5',
      createdAt: now - 74 * 60000,
      settings: { ...DEFAULT_SETTINGS },
      lines: [
        line(byName('Grilled Chicken Plate'), 2),
        line(byName('Chicken Alfredo Pasta'), 2, 'Mild'),
        line(byName('Cold Coffee'), 4),
        line(byName('Chocolate Brownie'), 2),
      ],
    },
  ];

  const tickets: KitchenTicket[] = [
    {
      id: 'ticket-1',
      tableLabel: 'Table 3',
      status: 'preparing',
      createdAt: now - 9 * 60000,
      lines: [
        { name: 'Beef Burger', qty: 2, modifier: 'Medium spice', note: '' },
        { name: 'French Fries', qty: 1, modifier: 'As served', note: 'Extra crispy' },
      ],
    },
    {
      id: 'ticket-2',
      tableLabel: 'Table 1',
      status: 'new',
      createdAt: now - 3 * 60000,
      lines: [{ name: 'Margherita Pizza', qty: 1, modifier: 'As served', note: '' }],
    },
  ];

  const seedSale = (
    n: number,
    tableLabel: string,
    guests: number,
    lines: CartLine[],
    payment: 'cash' | 'card',
    minutesAgo: number,
  ): CompletedSale => {
    const settings = { ...DEFAULT_SETTINGS };
    const totals = calculateBill(lines, settings);
    const tendered = payment === 'cash' ? Math.ceil(totals.total / 10) * 10 : null;
    return {
      id: `sale-seed-${n}`,
      reference: `DT-${1000 + n}`,
      contextLabel: tableLabel,
      guests,
      lines,
      settings,
      totals,
      payment,
      tendered,
      change: tendered === null ? null : Math.round((tendered - totals.total) * 100) / 100,
      splitParts: 1,
      completedAt: now - minutesAgo * 60000,
      voided: false,
    };
  };

  const sales: CompletedSale[] = [
    seedSale(1, 'Table 2', 2, [line(byName('Tomato Basil Soup'), 2), line(byName('Garlic Flatbread'), 1)], 'card', 185),
    seedSale(2, 'Table 6', 4, [line(byName('BBQ Chicken Wings'), 2, 'Hot'), line(byName('Mint Lemonade'), 4)], 'cash', 150),
    seedSale(3, 'Table 8', 3, [line(byName('Chicken Alfredo Pasta'), 3), line(byName('Cheesecake Slice'), 2)], 'card', 118),
    seedSale(4, 'Table 4', 5, [line(byName('Mixed Grill Platter'), 1), line(byName('Garden Salad'), 2), line(byName('Orange Juice'), 5)], 'cash', 84),
    seedSale(5, 'Table 10', 2, [line(byName('Beef Burger'), 2), line(byName('Cold Coffee'), 2)], 'card', 47),
    seedSale(6, 'Table 7', 6, [line(byName('Margherita Pizza'), 3), line(byName('French Fries'), 2), line(byName('Iced Tea'), 6)], 'cash', 19),
  ];

  return { tables, items, orders, tickets, sales, nextSaleNumber: 1007 };
}
