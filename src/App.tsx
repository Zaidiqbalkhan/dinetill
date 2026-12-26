import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  Check,
  ChefHat,
  Clock,
  CreditCard,
  LayoutGrid,
  Minus,
  Package,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { calculateBill, cashChange, clamp, lineTotal, money, splitPerPerson } from './core/billing';
import { deductStock, isLowStock, isSoldOut, restoreStock, restock } from './core/inventory';
import { buildDayReport, hourlySales } from './core/reports';
import type { CatalogItem, CompletedSale, PaymentMethod } from './core/types';
import {
  buildSeedState,
  CATEGORIES,
  DEFAULT_SETTINGS,
  MODIFIERS,
  RESTAURANT_NAME,
  type DiningTable,
  type KitchenStatus,
  type OpenOrder,
  type PosState,
} from './data/seed';

const STORAGE_KEY = 'dinetill-state-v1';
type View = 'pos' | 'kitchen' | 'inventory' | 'reports';
type SplitMode = 'none' | 'guests' | 'parts';

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error';
}

function loadState(): PosState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PosState;
      if (parsed && Array.isArray(parsed.tables) && Array.isArray(parsed.items) && Array.isArray(parsed.sales)) {
        return parsed;
      }
    }
  } catch {
    /* fall through to seed */
  }
  return buildSeedState();
}

const uid = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const elapsedLabel = (from: number, now: number): string => {
  const mins = Math.max(0, Math.floor((now - from) / 60000));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

const timeLabel = (ts: number): string =>
  new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

const KITCHEN_FLOW: { status: KitchenStatus; title: string; action: string }[] = [
  { status: 'new', title: 'New', action: 'Start preparing' },
  { status: 'preparing', title: 'Preparing', action: 'Mark ready' },
  { status: 'ready', title: 'Ready', action: 'Mark served' },
  { status: 'served', title: 'Served', action: 'Clear ticket' },
];

export default function App() {
  const [state, setState] = useState<PosState>(loadState);
  const [view, setView] = useState<View>('pos');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [seatTable, setSeatTable] = useState<DiningTable | null>(null);
  const [seatGuests, setSeatGuests] = useState(2);
  const [splitMode, setSplitMode] = useState<SplitMode>('none');
  const [splitPartsInput, setSplitPartsInput] = useState(2);
  const [payment, setPayment] = useState<PaymentMethod>('cash');
  const [tendered, setTendered] = useState('');
  const [payError, setPayError] = useState('');
  const [receipt, setReceipt] = useState<CompletedSale | null>(null);
  const [voidTarget, setVoidTarget] = useState<CompletedSale | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [now, setNow] = useState(Date.now());
  const toastId = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage full/blocked: app keeps working in memory */
    }
  }, [state]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);

  const toast = (text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3600);
  };

  const selectedTable = state.tables.find((t) => t.id === selectedTableId) ?? null;
  const order: OpenOrder | null = state.orders.find((o) => o.tableId === selectedTableId) ?? null;
  const totals = useMemo(
    () => calculateBill(order?.lines ?? [], order?.settings ?? DEFAULT_SETTINGS),
    [order],
  );
  const report = useMemo(() => buildDayReport(state.sales), [state.sales]);
  const lowStockItems = state.items.filter((i) => isLowStock(i) || isSoldOut(i));
  const openTicketCount = state.tickets.filter((t) => t.status !== 'served').length;

  const splitParts =
    splitMode === 'guests'
      ? Math.max(1, selectedTable?.guests ?? 1)
      : splitMode === 'parts'
        ? clamp(Math.floor(splitPartsInput) || 1, 1, 50)
        : 1;

  const updateOrder = (orderId: string, fn: (o: OpenOrder) => OpenOrder) =>
    setState((s) => ({ ...s, orders: s.orders.map((o) => (o.id === orderId ? fn(o) : o)) }));

  const updateTable = (tableId: string, patch: Partial<DiningTable>) =>
    setState((s) => ({
      ...s,
      tables: s.tables.map((t) => (t.id === tableId ? { ...t, ...patch } : t)),
    }));

  /* ------------------------------ tables ------------------------------ */

  const tapTable = (table: DiningTable) => {
    setPayError('');
    setTendered('');
    if (table.status === 'free') {
      setSeatTable(table);
      setSeatGuests(Math.min(2, table.seats));
    } else {
      setSelectedTableId(table.id);
    }
  };

  const openTable = () => {
    if (!seatTable) return;
    const guests = clamp(seatGuests, 1, 50);
    setState((s) => ({
      ...s,
      tables: s.tables.map((t) =>
        t.id === seatTable.id ? { ...t, status: 'occupied', guests, openedAt: Date.now() } : t,
      ),
      orders: [
        ...s.orders,
        {
          id: uid('order'),
          tableId: seatTable.id,
          lines: [],
          settings: { ...DEFAULT_SETTINGS },
          createdAt: Date.now(),
        },
      ],
    }));
    setSelectedTableId(seatTable.id);
    setSeatTable(null);
    toast(`${seatTable.label} opened for ${guests} guest${guests === 1 ? '' : 's'}.`);
  };

  const setGuests = (guests: number) => {
    if (!selectedTable) return;
    updateTable(selectedTable.id, { guests: clamp(guests, 1, 50) });
  };

  /* ------------------------------ ordering ------------------------------ */

  const addItem = (item: CatalogItem) => {
    if (!order || !selectedTable) {
      toast('Select or open a table first, then tap menu items.', 'error');
      return;
    }
    if (isSoldOut(item)) {
      toast(`${item.name} is sold out.`, 'error');
      return;
    }
    const inOrder = order.lines.filter((l) => l.itemId === item.id).reduce((n, l) => n + l.qty, 0);
    if (inOrder >= item.stock) {
      toast(`Only ${item.stock} × ${item.name} in stock.`, 'error');
      return;
    }
    updateOrder(order.id, (o) => {
      const existing = o.lines.find(
        (l) => l.itemId === item.id && !l.sent && l.modifier === 'As served' && l.note === '',
      );
      if (existing) {
        return {
          ...o,
          lines: o.lines.map((l) => (l.lineId === existing.lineId ? { ...l, qty: l.qty + 1 } : l)),
        };
      }
      return {
        ...o,
        lines: [
          ...o.lines,
          {
            lineId: uid('line'),
            itemId: item.id,
            name: item.name,
            unitPrice: item.price,
            qty: 1,
            modifier: 'As served',
            note: '',
            sent: false,
          },
        ],
      };
    });
  };

  const changeQty = (lineId: string, delta: number) => {
    if (!order) return;
    const line = order.lines.find((l) => l.lineId === lineId);
    if (!line) return;
    if (delta > 0) {
      const item = state.items.find((i) => i.id === line.itemId);
      const inOrder = order.lines.filter((l) => l.itemId === line.itemId).reduce((n, l) => n + l.qty, 0);
      if (item && inOrder >= item.stock) {
        toast(`Only ${item.stock} × ${item.name} in stock.`, 'error');
        return;
      }
    }
    updateOrder(order.id, (o) => ({
      ...o,
      lines: o.lines
        .map((l) => (l.lineId === lineId ? { ...l, qty: l.qty + delta } : l))
        .filter((l) => l.qty > 0),
    }));
  };

  const patchLine = (lineId: string, patch: { modifier?: string; note?: string }) => {
    if (!order) return;
    updateOrder(order.id, (o) => ({
      ...o,
      lines: o.lines.map((l) => (l.lineId === lineId ? { ...l, ...patch } : l)),
    }));
  };

  const removeLine = (lineId: string) => {
    if (!order) return;
    updateOrder(order.id, (o) => ({ ...o, lines: o.lines.filter((l) => l.lineId !== lineId) }));
  };

  const patchSettings = (patch: Partial<OpenOrder['settings']>) => {
    if (!order) return;
    updateOrder(order.id, (o) => ({ ...o, settings: { ...o.settings, ...patch } }));
  };

  const sendToKitchen = () => {
    if (!order || !selectedTable) return;
    const fresh = order.lines.filter((l) => !l.sent);
    if (fresh.length === 0) {
      toast('Nothing new to send — add an item first.', 'error');
      return;
    }
    setState((s) => ({
      ...s,
      tickets: [
        {
          id: uid('ticket'),
          tableLabel: selectedTable.label,
          status: 'new' as KitchenStatus,
          createdAt: Date.now(),
          lines: fresh.map((l) => ({ name: l.name, qty: l.qty, modifier: l.modifier, note: l.note })),
        },
        ...s.tickets,
      ],
      orders: s.orders.map((o) =>
        o.id === order.id ? { ...o, lines: o.lines.map((l) => ({ ...l, sent: true })) } : o,
      ),
    }));
    toast(`Order sent to kitchen for ${selectedTable.label}.`);
  };

  const requestBill = () => {
    if (!selectedTable || !order) return;
    if (order.lines.length === 0) {
      toast('Add at least one item before requesting the bill.', 'error');
      return;
    }
    updateTable(selectedTable.id, { status: 'bill' });
    toast(`Bill requested at ${selectedTable.label}.`);
  };

  /* ------------------------------ payment ------------------------------ */

  const tenderedValue = parseFloat(tendered);
  const changeDue =
    payment === 'cash' && tendered.trim() !== '' ? cashChange(totals.total, tenderedValue) : null;

  const pay = () => {
    if (!order || !selectedTable) return;
    if (order.lines.length === 0) {
      setPayError('Add at least one item before taking payment.');
      return;
    }
    let tenderedAmount: number | null = null;
    let change: number | null = null;
    if (payment === 'cash') {
      if (tendered.trim() === '' || !Number.isFinite(tenderedValue)) {
        setPayError('Enter the cash tendered by the guest.');
        return;
      }
      change = cashChange(totals.total, tenderedValue);
      if (change === null) {
        setPayError(`Cash tendered is short by ${money(totals.total - tenderedValue)}.`);
        return;
      }
      tenderedAmount = tenderedValue;
    }
    const sale: CompletedSale = {
      id: uid('sale'),
      reference: `DT-${state.nextSaleNumber}`,
      contextLabel: selectedTable.label,
      guests: selectedTable.guests,
      lines: order.lines,
      settings: order.settings,
      totals,
      payment,
      tendered: tenderedAmount,
      change,
      splitParts,
      completedAt: Date.now(),
      voided: false,
    };
    setState((s) => ({
      ...s,
      items: deductStock(s.items, order.lines),
      orders: s.orders.filter((o) => o.id !== order.id),
      tables: s.tables.map((t) =>
        t.id === selectedTable.id ? { ...t, status: 'free', guests: 0, openedAt: null } : t,
      ),
      sales: [sale, ...s.sales],
      nextSaleNumber: s.nextSaleNumber + 1,
    }));
    setPayError('');
    setTendered('');
    setSplitMode('none');
    setReceipt(sale);
    toast(`Payment complete — ${money(sale.totals.total)} by ${payment}.`);
  };

  /* ------------------------------ kitchen ------------------------------ */

  const advanceTicket = (ticketId: string) => {
    setState((s) => {
      const ticket = s.tickets.find((t) => t.id === ticketId);
      if (!ticket) return s;
      if (ticket.status === 'served') {
        return { ...s, tickets: s.tickets.filter((t) => t.id !== ticketId) };
      }
      const next: Record<KitchenStatus, KitchenStatus> = {
        new: 'preparing',
        preparing: 'ready',
        ready: 'served',
        served: 'served',
      };
      return {
        ...s,
        tickets: s.tickets.map((t) => (t.id === ticketId ? { ...t, status: next[t.status] } : t)),
      };
    });
  };

  /* ------------------------------ void / reset ------------------------------ */

  const confirmVoid = () => {
    if (!voidTarget) return;
    if (voidReason.trim().length < 3) {
      setVoidError('Give a short reason for the void/refund.');
      return;
    }
    setState((s) => ({
      ...s,
      items: restoreStock(s.items, voidTarget.lines),
      sales: s.sales.map((sale) =>
        sale.id === voidTarget.id ? { ...sale, voided: true, voidReason: voidReason.trim() } : sale,
      ),
    }));
    toast(`Sale ${voidTarget.reference} voided — stock restored, reports updated.`);
    setVoidTarget(null);
    setVoidReason('');
    setVoidError('');
  };

  const resetData = () => {
    setState(buildSeedState());
    setSelectedTableId(null);
    setReceipt(null);
    setConfirmReset(false);
    setView('pos');
    toast('Sample data reset.');
  };

  const visibleItems = state.items.filter(
    (i) =>
      (category === 'All' || i.category === category) &&
      (i.name.toLowerCase().includes(search.trim().toLowerCase()) ||
        (i.sku ?? '').toLowerCase() === search.trim().toLowerCase()),
  );

  const navItems: { view: View; label: string; icon: typeof LayoutGrid; badge?: number }[] = [
    { view: 'pos', label: 'Point of Sale', icon: LayoutGrid },
    { view: 'kitchen', label: 'Kitchen', icon: ChefHat, badge: openTicketCount },
    { view: 'inventory', label: 'Inventory', icon: Package, badge: lowStockItems.length },
    { view: 'reports', label: 'Reports', icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen">
      {/* ---------- Header ---------- */}
      <header className="bg-coal-900 text-white">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-till-600">
              <UtensilsCrossed className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <div className="leading-tight">
              <p className="text-lg font-bold tracking-tight">DineTill</p>
              <p className="text-xs text-white/60">Restaurant POS · {RESTAURANT_NAME} (demo)</p>
            </div>
          </div>

          <nav className="order-3 flex w-full flex-wrap gap-1.5 lg:order-2 lg:w-auto lg:flex-1 lg:justify-center" aria-label="Main">
            {navItems.map(({ view: v, label, icon: Icon, badge }) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`relative flex items-center gap-2 rounded-md px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                  view === v ? 'bg-till-600 text-white' : 'bg-coal-800 text-white/75 hover:bg-coal-700 hover:text-white'
                }`}
              >
                <Icon className="h-4.5 w-4.5" strokeWidth={2.2} />
                {label}
                {badge !== undefined && badge > 0 && (
                  <span className="rounded-full bg-white px-1.5 py-0.5 text-[11px] font-bold leading-none text-coal-900 tnum">
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="order-2 ml-auto flex items-center gap-4 lg:order-3 lg:ml-0">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Today</p>
              <p className="text-base font-bold tnum" data-testid="header-today-sales">{money(report.revenue)}</p>
            </div>
            <button
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1.5 rounded-md bg-coal-800 px-3 py-2.5 text-sm font-semibold text-white/75 hover:bg-coal-700 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" /> Reset data
            </button>
          </div>
        </div>
      </header>

      <main key={view} className="view-in mx-auto max-w-[1500px] px-4 py-4 sm:px-6 sm:py-5">
        {view === 'pos' && (
          <div className="grid items-start gap-4 lg:grid-cols-[290px_minmax(0,1fr)_380px]">
            {/* ---------- Table map ---------- */}
            <section className="rounded-lg border border-line bg-panel p-4" aria-label="Table map">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-ink-soft">Tables</h2>
                <span className="text-xs text-muted tnum">
                  {state.tables.filter((t) => t.status !== 'free').length} / {state.tables.length} in use
                </span>
              </div>
              <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-line-strong bg-white" /> Free</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-till-500" /> Occupied</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Bill requested</span>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-2">
                {state.tables.map((table) => {
                  const tableOrder = state.orders.find((o) => o.tableId === table.id);
                  const tableTotal = tableOrder
                    ? calculateBill(tableOrder.lines, tableOrder.settings).total
                    : 0;
                  const selected = table.id === selectedTableId;
                  const styles =
                    table.status === 'free'
                      ? 'border-line bg-white text-ink hover:border-till-500'
                      : table.status === 'occupied'
                        ? 'border-till-600 bg-till-100 text-ink'
                        : 'border-amber-400 bg-amber-soft text-ink';
                  return (
                    <button
                      key={table.id}
                      data-testid={`table-${table.id}`}
                      onClick={() => tapTable(table)}
                      className={`pressable min-h-[86px] rounded-lg border-2 p-2.5 text-left ${styles} ${
                        selected ? 'ring-2 ring-coal-900 ring-offset-1' : ''
                      }`}
                    >
                      <span className="block text-sm font-bold leading-tight">{table.label}</span>
                      <span className="block text-[11px] text-muted">{table.zone} · {table.seats} seats</span>
                      {table.status === 'free' ? (
                        <span className="mt-1.5 block text-xs font-semibold text-till-700">Tap to seat</span>
                      ) : (
                        <span className="mt-1.5 block text-xs leading-snug">
                          <span className="flex items-center gap-1 font-semibold">
                            <Users className="h-3.5 w-3.5" /> {table.guests}
                            {table.openedAt && (
                              <span className="ml-1 flex items-center gap-0.5 font-normal text-ink-soft tnum">
                                <Clock className="h-3.5 w-3.5" /> {elapsedLabel(table.openedAt, now)}
                              </span>
                            )}
                          </span>
                          <span className="font-bold tnum">{money(tableTotal)}</span>
                          {table.status === 'bill' && (
                            <span className="block font-semibold text-amber-ink">Bill requested</span>
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Tap a free table to seat guests, or an occupied table to open its order.
              </p>
            </section>

            {/* ---------- Menu ---------- */}
            <section className="rounded-lg border border-line bg-panel p-4" aria-label="Menu">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-ink-soft">Menu</h2>
                <label className="relative ml-auto w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const hit = visibleItems.find((i) => !isSoldOut(i));
                        if (hit) { addItem(hit); setSearch(''); }
                      }
                    }}
                    placeholder="Search or scan barcode"
                    aria-label="Search menu items"
                    className="w-full rounded-md border border-line bg-floor py-2.5 pl-9 pr-3 text-sm outline-none focus:border-till-600"
                  />
                </label>
              </div>
              <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Menu categories">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    role="tab"
                    aria-selected={category === c}
                    onClick={() => setCategory(c)}
                    className={`rounded-md px-3.5 py-2 text-sm font-semibold ${
                      category === c ? 'bg-coal-900 text-white' : 'bg-floor text-ink-soft hover:bg-line'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {visibleItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line-strong px-4 py-10 text-center">
                  <p className="font-semibold">No menu items match</p>
                  <p className="mt-1 text-sm text-muted">Try a different search or category.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-3">
                  {visibleItems.map((item) => {
                    const soldOut = isSoldOut(item);
                    return (
                      <button
                        key={item.id}
                        data-testid={`menu-item-${item.id}`}
                        disabled={soldOut}
                        onClick={() => addItem(item)}
                        className={`pressable min-h-[104px] rounded-lg border p-3 text-left ${
                          soldOut
                            ? 'cursor-not-allowed border-line bg-floor opacity-55'
                            : 'border-line bg-white hover:border-till-500 hover:bg-till-100/40 active:bg-till-100'
                        }`}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-sm font-bold leading-snug">{item.name}</span>
                          <span className="shrink-0 text-sm font-bold text-till-700 tnum">{money(item.price)}</span>
                        </span>
                        <span className="mt-1 block text-xs leading-snug text-muted">{item.detail}</span>
                        <span className="mt-2 block text-[11px] font-semibold uppercase tracking-wide">
                          {soldOut ? (
                            <span className="text-red-ink">Sold out</span>
                          ) : isLowStock(item) ? (
                            <span className="text-amber-ink">Low stock · {item.stock} left</span>
                          ) : (
                            <span className="text-muted">{item.category}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* ---------- Order panel ---------- */}
            <section className="overflow-hidden rounded-lg bg-coal-900 text-white" aria-label="Current order">
              {!selectedTable || !order ? (
                <div className="px-5 py-12 text-center">
                  <ReceiptText className="mx-auto h-10 w-10 text-white/35" />
                  <p className="mt-3 font-bold">No table selected</p>
                  <p className="mx-auto mt-1 max-w-[260px] text-sm leading-relaxed text-white/60">
                    Tap a free table to seat guests, or an occupied table to open its running order.
                  </p>
                </div>
              ) : (
                <div className="flex max-h-none flex-col lg:max-h-[calc(100vh-120px)]">
                  <div className="border-b border-coal-700 px-5 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold leading-tight">{selectedTable.label}</h2>
                        <p className="text-xs text-white/55">
                          {selectedTable.zone}
                          {selectedTable.status === 'bill' ? ' · Bill requested' : ' · Occupied'}
                          {selectedTable.openedAt ? ` · ${elapsedLabel(selectedTable.openedAt, now)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5" aria-label="Guests">
                        <button
                          aria-label="Remove guest"
                          onClick={() => setGuests(selectedTable.guests - 1)}
                          className="flex h-9 w-9 items-center justify-center rounded-md bg-coal-700 hover:bg-coal-600"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="flex min-w-14 items-center justify-center gap-1 text-sm font-bold tnum">
                          <Users className="h-4 w-4 text-till-500" /> {selectedTable.guests}
                        </span>
                        <button
                          aria-label="Add guest"
                          onClick={() => setGuests(selectedTable.guests + 1)}
                          className="flex h-9 w-9 items-center justify-center rounded-md bg-coal-700 hover:bg-coal-600"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
                    {order.lines.length === 0 ? (
                      <p className="py-8 text-center text-sm leading-relaxed text-white/55">
                        Order is empty.
                        <br />
                        Tap menu items to add them.
                      </p>
                    ) : (
                      <ul className="divide-y divide-coal-700">
                        {order.lines.map((line) => (
                          <li key={line.lineId} className="line-in py-3" data-testid="order-line">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-bold leading-snug">
                                  {line.name}
                                  {line.sent && (
                                    <span className="ml-2 rounded bg-coal-700 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-till-500">
                                      Sent
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-white/50 tnum">{money(line.unitPrice)} each</p>
                              </div>
                              <p className="shrink-0 text-sm font-bold tnum">{money(lineTotal(line))}</p>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <div className="flex items-center rounded-md bg-coal-800">
                                <button
                                  aria-label={`Decrease ${line.name}`}
                                  onClick={() => changeQty(line.lineId, -1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-l-md hover:bg-coal-700"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span key={line.qty} className="qty-pop min-w-8 text-center text-sm font-bold tnum" data-testid="line-qty">{line.qty}</span>
                                <button
                                  aria-label={`Increase ${line.name}`}
                                  onClick={() => changeQty(line.lineId, 1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-r-md hover:bg-coal-700"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>
                              <select
                                aria-label={`Modifier for ${line.name}`}
                                value={line.modifier}
                                disabled={line.sent}
                                onChange={(e) => patchLine(line.lineId, { modifier: e.target.value })}
                                className="h-9 min-w-0 flex-1 rounded-md border border-coal-600 bg-coal-800 px-2 text-xs font-semibold text-white outline-none disabled:opacity-50"
                              >
                                {MODIFIERS.map((m) => (
                                  <option key={m} value={m}>{m}</option>
                                ))}
                              </select>
                              <button
                                aria-label={`Remove ${line.name}`}
                                onClick={() => removeLine(line.lineId)}
                                className="flex h-9 w-9 items-center justify-center rounded-md bg-coal-800 text-white/60 hover:bg-coal-700 hover:text-white"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                            <input
                              value={line.note}
                              disabled={line.sent}
                              onChange={(e) => patchLine(line.lineId, { note: e.target.value })}
                              placeholder="Note for kitchen (optional)"
                              aria-label={`Note for ${line.name}`}
                              className="mt-1.5 w-full rounded-md border border-coal-600 bg-coal-800 px-2.5 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-till-500 disabled:opacity-50"
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="border-t border-coal-700 px-5 py-4">
                    {/* Discount / tax / service */}
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <label className="block">
                        <span className="mb-1 block font-semibold text-white/55">Discount</span>
                        <span className="flex overflow-hidden rounded-md border border-coal-600">
                          <input
                            type="number"
                            min={0}
                            value={order.settings.discountValue}
                            aria-label="Discount value"
                            onChange={(e) => patchSettings({ discountValue: clamp(parseFloat(e.target.value) || 0, 0, 100000) })}
                            className="w-full min-w-0 bg-coal-800 px-2 py-2 font-bold text-white outline-none tnum"
                          />
                          <button
                            aria-label="Toggle discount type"
                            onClick={() =>
                              patchSettings({
                                discountType: order.settings.discountType === 'percent' ? 'fixed' : 'percent',
                              })
                            }
                            className="shrink-0 bg-coal-700 px-2.5 font-bold text-till-500"
                          >
                            {order.settings.discountType === 'percent' ? '%' : '$'}
                          </button>
                        </span>
                      </label>
                      <label className="block">
                        <span className="mb-1 block font-semibold text-white/55">Tax %</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={order.settings.taxRate}
                          aria-label="Tax percent"
                          onChange={(e) => patchSettings({ taxRate: clamp(parseFloat(e.target.value) || 0, 0, 100) })}
                          className="w-full rounded-md border border-coal-600 bg-coal-800 px-2 py-2 font-bold text-white outline-none tnum"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block font-semibold text-white/55">Service %</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={order.settings.serviceRate}
                          aria-label="Service charge percent"
                          onChange={(e) => patchSettings({ serviceRate: clamp(parseFloat(e.target.value) || 0, 0, 100) })}
                          className="w-full rounded-md border border-coal-600 bg-coal-800 px-2 py-2 font-bold text-white outline-none tnum"
                        />
                      </label>
                    </div>

                    <dl className="mt-3 space-y-1 text-sm tnum">
                      <div className="flex justify-between text-white/70"><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
                      {totals.discount > 0 && (
                        <div className="flex justify-between text-till-500"><dt>Discount</dt><dd>−{money(totals.discount)}</dd></div>
                      )}
                      <div className="flex justify-between text-white/70"><dt>Service charge</dt><dd>{money(totals.service)}</dd></div>
                      <div className="flex justify-between text-white/70"><dt>Tax</dt><dd>{money(totals.tax)}</dd></div>
                      <div className="flex items-baseline justify-between border-t border-coal-700 pt-2">
                        <dt className="font-bold">Total</dt>
                        <dd className="text-3xl font-extrabold tracking-tight text-till-500" data-testid="order-total">{money(totals.total)}</dd>
                      </div>
                    </dl>

                    {/* Split bill */}
                    <div className="mt-3 rounded-md bg-coal-800 p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-xs font-bold uppercase tracking-wider text-white/55">Split bill</span>
                        {(
                          [
                            ['none', 'No split'],
                            ['guests', 'By guests'],
                            ['parts', 'Equal parts'],
                          ] as [SplitMode, string][]
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            onClick={() => setSplitMode(mode)}
                            className={`rounded px-2.5 py-1.5 text-xs font-bold ${
                              splitMode === mode ? 'bg-till-600 text-white' : 'bg-coal-700 text-white/70 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                        {splitMode === 'parts' && (
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={splitPartsInput}
                            aria-label="Number of split parts"
                            onChange={(e) => setSplitPartsInput(parseInt(e.target.value, 10) || 1)}
                            className="w-16 rounded border border-coal-600 bg-coal-900 px-2 py-1.5 text-xs font-bold text-white outline-none tnum"
                          />
                        )}
                      </div>
                      {splitMode !== 'none' && (
                        <p className="mt-2 text-sm text-white/80 tnum" data-testid="split-per-person">
                          {splitParts} {splitParts === 1 ? 'person' : 'people'} ×{' '}
                          <span className="font-extrabold text-till-500">{money(splitPerPerson(totals.total, splitParts))}</span>{' '}
                          per person
                        </p>
                      )}
                    </div>

                    {/* Payment */}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={() => { setPayment('cash'); setPayError(''); }}
                        className={`flex items-center justify-center gap-2 rounded-md py-3 text-sm font-bold ${
                          payment === 'cash' ? 'bg-white text-coal-900' : 'bg-coal-800 text-white/70 hover:text-white'
                        }`}
                      >
                        <Banknote className="h-5 w-5" /> Cash
                      </button>
                      <button
                        onClick={() => { setPayment('card'); setPayError(''); }}
                        className={`flex items-center justify-center gap-2 rounded-md py-3 text-sm font-bold ${
                          payment === 'card' ? 'bg-white text-coal-900' : 'bg-coal-800 text-white/70 hover:text-white'
                        }`}
                      >
                        <CreditCard className="h-5 w-5" /> Card
                      </button>
                    </div>
                    {payment === 'cash' && (
                      <div className="mt-2 flex items-center gap-2">
                        <label className="flex-1">
                          <span className="sr-only">Cash tendered</span>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={tendered}
                            onChange={(e) => { setTendered(e.target.value); setPayError(''); }}
                            placeholder="Cash tendered"
                            aria-label="Cash tendered"
                            className="w-full rounded-md border border-coal-600 bg-coal-800 px-3 py-3 font-bold text-white outline-none placeholder:font-normal placeholder:text-white/40 focus:border-till-500 tnum"
                          />
                        </label>
                        <div className="min-w-28 rounded-md bg-coal-800 px-3 py-2 text-right">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Change</p>
                          <p className="text-base font-extrabold tnum" data-testid="change-due">
                            {changeDue === null ? '—' : money(changeDue)}
                          </p>
                        </div>
                      </div>
                    )}
                    {payError && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-md bg-red-soft px-3 py-2 text-sm font-semibold text-red-ink" role="alert">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {payError}
                      </p>
                    )}

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={sendToKitchen}
                        className="flex items-center justify-center gap-2 rounded-md bg-coal-700 py-3.5 text-sm font-bold hover:bg-coal-600"
                      >
                        <ChefHat className="h-5 w-5" /> Send to kitchen
                      </button>
                      <button
                        onClick={requestBill}
                        className="flex items-center justify-center gap-2 rounded-md bg-coal-700 py-3.5 text-sm font-bold hover:bg-coal-600"
                      >
                        <ReceiptText className="h-5 w-5" /> Request bill
                      </button>
                    </div>
                    <button
                      onClick={pay}
                      data-testid="pay-button"
                      className="mt-2 w-full rounded-md bg-till-600 py-4 text-base font-extrabold text-white hover:bg-till-500"
                    >
                      Pay {money(totals.total)}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {view === 'kitchen' && (
          <section aria-label="Kitchen display">
            <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="text-xl font-extrabold tracking-tight">Kitchen display</h2>
              <p className="text-sm text-muted">
                {openTicketCount} open ticket{openTicketCount === 1 ? '' : 's'} · oldest first in each column
              </p>
            </div>
            {state.tickets.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-panel px-4 py-14 text-center">
                <ChefHat className="mx-auto h-10 w-10 text-muted" />
                <p className="mt-3 font-bold">Kitchen queue is empty</p>
                <p className="mt-1 text-sm text-muted">Send an order from the till and it will appear here.</p>
              </div>
            ) : (
              <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {KITCHEN_FLOW.map(({ status, title, action }) => {
                  const column = state.tickets
                    .filter((t) => t.status === status)
                    .sort((a, b) => a.createdAt - b.createdAt);
                  const headerStyles: Record<KitchenStatus, string> = {
                    new: 'bg-coal-900 text-white',
                    preparing: 'bg-amber-400 text-coal-900',
                    ready: 'bg-till-600 text-white',
                    served: 'bg-line text-ink-soft',
                  };
                  return (
                    <div key={status} className="overflow-hidden rounded-lg border border-line bg-panel">
                      <h3 className={`flex items-center justify-between px-4 py-2.5 text-sm font-extrabold uppercase tracking-wider ${headerStyles[status]}`}>
                        {title}
                        <span className="tnum">{column.length}</span>
                      </h3>
                      <div className="space-y-3 p-3">
                        {column.length === 0 && <p className="py-4 text-center text-sm text-muted">No tickets</p>}
                        {column.map((ticket) => {
                          const waited = Math.floor((now - ticket.createdAt) / 60000);
                          const late = status !== 'served' && waited >= 15;
                          return (
                            <article
                              key={ticket.id}
                              data-testid="kitchen-ticket"
                              className={`ticket-in rounded-lg border-2 p-3.5 ${late ? 'border-red-ink/60 bg-red-soft/40' : 'border-line bg-white'}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="font-extrabold">{ticket.tableLabel}</p>
                                <p className={`flex items-center gap-1 text-xs font-bold tnum ${late ? 'text-red-ink' : 'text-muted'}`}>
                                  <Clock className="h-3.5 w-3.5" /> {elapsedLabel(ticket.createdAt, now)}
                                  {late ? ' · late' : ''}
                                </p>
                              </div>
                              <ul className="mt-2 space-y-1.5 text-sm">
                                {ticket.lines.map((l, i) => (
                                  <li key={i} className="leading-snug">
                                    <span className="font-extrabold tnum">{l.qty} ×</span> {l.name}
                                    {l.modifier !== 'As served' && (
                                      <span className="ml-1.5 rounded bg-amber-soft px-1.5 py-0.5 text-[11px] font-bold text-amber-ink">{l.modifier}</span>
                                    )}
                                    {l.note && <span className="block text-xs italic text-ink-soft">“{l.note}”</span>}
                                  </li>
                                ))}
                              </ul>
                              <button
                                onClick={() => advanceTicket(ticket.id)}
                                className={`pressable mt-3 w-full rounded-md py-2.5 text-sm font-bold ${
                                  status === 'served'
                                    ? 'bg-floor text-ink-soft hover:bg-line'
                                    : 'bg-coal-900 text-white hover:bg-coal-700'
                                }`}
                              >
                                {action}
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {view === 'inventory' && (
          <section aria-label="Inventory">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">Inventory</h2>
                <p className="text-sm text-muted">Stock deducts automatically when a bill is paid.</p>
              </div>
              <label className="relative ml-auto w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder="Search stock"
                  aria-label="Search stock"
                  className="w-full rounded-md border border-line bg-panel py-2.5 pl-9 pr-3 text-sm outline-none focus:border-till-600"
                />
              </label>
            </div>

            {lowStockItems.length > 0 && (
              <p className="mb-4 flex items-start gap-2 rounded-lg border border-amber-400/70 bg-amber-soft px-4 py-3 text-sm font-semibold text-amber-ink" role="alert">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {lowStockItems.length} item{lowStockItems.length === 1 ? ' is' : 's are'} low or sold out:{' '}
                {lowStockItems.map((i) => `${i.name} (${i.stock})`).join(', ')}.
              </p>
            )}

            <div className="overflow-x-auto rounded-lg border border-line bg-panel">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-floor text-xs uppercase tracking-wider text-muted">
                    <th className="px-4 py-3 font-bold">Item</th>
                    <th className="px-4 py-3 font-bold">Category</th>
                    <th className="px-4 py-3 font-bold">SKU</th>
                    <th className="px-4 py-3 text-right font-bold">Price</th>
                    <th className="px-4 py-3 text-right font-bold">Stock</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 text-right font-bold">Restock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {state.items
                    .filter((i) => i.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))
                    .map((item) => (
                      <tr key={item.id} data-testid={`stock-row-${item.id}`}>
                        <td className="px-4 py-3 font-bold">{item.name}</td>
                        <td className="px-4 py-3 text-ink-soft">{item.category}</td>
                        <td className="px-4 py-3 text-muted tnum">{item.sku}</td>
                        <td className="px-4 py-3 text-right tnum">{money(item.price)}</td>
                        <td className="px-4 py-3 text-right text-base font-extrabold tnum" data-testid="stock-count">{item.stock}</td>
                        <td className="px-4 py-3">
                          {isSoldOut(item) ? (
                            <span className="rounded bg-red-soft px-2 py-1 text-xs font-bold text-red-ink">Sold out</span>
                          ) : isLowStock(item) ? (
                            <span className="rounded bg-amber-soft px-2 py-1 text-xs font-bold text-amber-ink">Low stock</span>
                          ) : (
                            <span className="rounded bg-till-100 px-2 py-1 text-xs font-bold text-till-700">In stock</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => {
                              setState((s) => ({ ...s, items: restock(s.items, item.id, 10) }));
                              toast(`${item.name} restocked by 10.`);
                            }}
                            className="pressable rounded-md bg-coal-900 px-3 py-2 text-xs font-bold text-white hover:bg-coal-700"
                          >
                            Restock +10
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {state.items.filter((i) => i.name.toLowerCase().includes(inventorySearch.trim().toLowerCase())).length === 0 && (
                <p className="px-4 py-10 text-center text-sm text-muted">No stock items match that search.</p>
              )}
            </div>
          </section>
        )}

        {view === 'reports' && (
          <ReportsView
            state={state}
            report={report}
            onReceipt={setReceipt}
            onVoid={(sale) => { setVoidTarget(sale); setVoidReason(''); setVoidError(''); }}
          />
        )}
      </main>

      <footer className="mx-auto max-w-[1500px] px-4 pb-6 sm:px-6">
        <p className="text-xs text-muted">
          DineTill demo · {RESTAURANT_NAME} is a fictional restaurant with sample data stored only in this browser.
        </p>
      </footer>

      {/* ---------- Seat guests modal ---------- */}
      {seatTable && (
        <Modal onClose={() => setSeatTable(null)} title={`Seat ${seatTable.label}`}>
          <p className="text-sm text-ink-soft">
            {seatTable.zone} · {seatTable.seats} seats. How many guests (covers)?
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              aria-label="Fewer guests"
              onClick={() => setSeatGuests((g) => clamp(g - 1, 1, 50))}
              className="flex h-12 w-12 items-center justify-center rounded-md bg-floor hover:bg-line"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span className="min-w-20 text-center text-4xl font-extrabold tnum" data-testid="seat-guests">{seatGuests}</span>
            <button
              aria-label="More guests"
              onClick={() => setSeatGuests((g) => clamp(g + 1, 1, 50))}
              className="flex h-12 w-12 items-center justify-center rounded-md bg-floor hover:bg-line"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
          <button
            onClick={openTable}
            className="pressable mt-5 w-full rounded-md bg-till-600 py-3.5 font-extrabold text-white hover:bg-till-500"
          >
            Open table
          </button>
        </Modal>
      )}

      {/* ---------- Receipt modal ---------- */}
      {receipt && (
        <Modal onClose={() => setReceipt(null)} title="Receipt">
          <div className="mb-3 flex items-center gap-2 text-till-700">
            <span className="success-pop flex h-8 w-8 items-center justify-center rounded-full bg-till-100">
              <Check className="h-5 w-5" strokeWidth={3} />
            </span>
            <p className="font-bold">Payment recorded</p>
          </div>
          <div id="receipt-sheet" className="rounded-md border border-line bg-white p-5 font-mono text-[13px] leading-relaxed text-ink">
            <p className="text-center text-base font-bold">{RESTAURANT_NAME}</p>
            <p className="text-center text-xs text-muted">Demo receipt · DineTill POS</p>
            <div className="my-3 border-t border-dashed border-line-strong" />
            <p className="flex justify-between"><span>{receipt.contextLabel}</span><span>{receipt.guests} guests</span></p>
            <p className="flex justify-between"><span>Receipt {receipt.reference}</span><span>{timeLabel(receipt.completedAt)}</span></p>
            <div className="my-3 border-t border-dashed border-line-strong" />
            {receipt.lines.map((l) => (
              <div key={l.lineId} className="mb-1">
                <p className="flex justify-between gap-3">
                  <span>{l.qty} × {l.name}</span>
                  <span className="tnum">{money(lineTotal(l))}</span>
                </p>
                {(l.modifier !== 'As served' || l.note) && (
                  <p className="pl-4 text-xs text-muted">
                    {[l.modifier !== 'As served' ? l.modifier : '', l.note].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            ))}
            <div className="my-3 border-t border-dashed border-line-strong" />
            <p className="flex justify-between"><span>Subtotal</span><span className="tnum">{money(receipt.totals.subtotal)}</span></p>
            {receipt.totals.discount > 0 && (
              <p className="flex justify-between"><span>Discount</span><span className="tnum">−{money(receipt.totals.discount)}</span></p>
            )}
            <p className="flex justify-between"><span>Service charge</span><span className="tnum">{money(receipt.totals.service)}</span></p>
            <p className="flex justify-between"><span>Tax</span><span className="tnum">{money(receipt.totals.tax)}</span></p>
            <p className="mt-1 flex justify-between text-base font-bold"><span>Total</span><span className="tnum">{money(receipt.totals.total)}</span></p>
            {receipt.splitParts > 1 && (
              <p className="flex justify-between text-xs">
                <span>Split {receipt.splitParts} ways</span>
                <span className="tnum">{money(splitPerPerson(receipt.totals.total, receipt.splitParts))} each</span>
              </p>
            )}
            <div className="my-3 border-t border-dashed border-line-strong" />
            <p className="flex justify-between capitalize"><span>Paid by</span><span>{receipt.payment}</span></p>
            {receipt.tendered !== null && (
              <>
                <p className="flex justify-between"><span>Cash tendered</span><span className="tnum">{money(receipt.tendered)}</span></p>
                <p className="flex justify-between font-bold"><span>Change</span><span className="tnum">{money(receipt.change ?? 0)}</span></p>
              </>
            )}
            {receipt.voided && <p className="mt-2 text-center font-bold text-red-ink">VOIDED — {receipt.voidReason}</p>}
            <p className="mt-3 text-center text-xs text-muted">Thank you for dining with us</p>
          </div>
          <div className="no-print mt-4 grid grid-cols-2 gap-2">
            <button
              onClick={() => window.print()}
              className="flex items-center justify-center gap-2 rounded-md bg-coal-900 py-3 font-bold text-white hover:bg-coal-700"
            >
              <Printer className="h-4 w-4" /> Print receipt
            </button>
            <button
              onClick={() => setReceipt(null)}
              className="rounded-md bg-floor py-3 font-bold hover:bg-line"
            >
              Done
            </button>
          </div>
        </Modal>
      )}

      {/* ---------- Void modal ---------- */}
      {voidTarget && (
        <Modal onClose={() => setVoidTarget(null)} title={`Void sale ${voidTarget.reference}`}>
          <p className="text-sm leading-relaxed text-ink-soft">
            Voiding refunds {money(voidTarget.totals.total)} ({voidTarget.payment}), restores the stock
            and removes the sale from today's reports. This cannot be undone.
          </p>
          <label className="mt-4 block">
            <span className="mb-1 block text-sm font-bold">Reason for void/refund</span>
            <input
              value={voidReason}
              onChange={(e) => { setVoidReason(e.target.value); setVoidError(''); }}
              placeholder="e.g. Guest complaint — dish returned"
              aria-label="Reason for void"
              className="w-full rounded-md border border-line bg-floor px-3 py-3 text-sm outline-none focus:border-till-600"
            />
          </label>
          {voidError && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-red-ink" role="alert">
              <AlertTriangle className="h-4 w-4" /> {voidError}
            </p>
          )}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button onClick={() => setVoidTarget(null)} className="rounded-md bg-floor py-3 font-bold hover:bg-line">
              Cancel
            </button>
            <button
              onClick={confirmVoid}
              className="pressable rounded-md bg-red-ink py-3 font-extrabold text-white hover:opacity-90"
            >
              Void sale
            </button>
          </div>
        </Modal>
      )}

      {/* ---------- Reset modal ---------- */}
      {confirmReset && (
        <Modal onClose={() => setConfirmReset(false)} title="Reset sample data?">
          <p className="text-sm leading-relaxed text-ink-soft">
            Tables, orders, kitchen tickets, stock and sales go back to the original demo state.
            Anything you changed in this browser will be lost.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button onClick={() => setConfirmReset(false)} className="rounded-md bg-floor py-3 font-bold hover:bg-line">
              Cancel
            </button>
            <button onClick={resetData} className="pressable rounded-md bg-coal-900 py-3 font-extrabold text-white hover:bg-coal-700">
              Reset data
            </button>
          </div>
        </Modal>
      )}

      {/* ---------- Toasts ---------- */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <p
            key={t.id}
            className={`toast-in flex w-full items-start gap-2 rounded-lg px-4 py-3 text-sm font-semibold shadow-lg ${
              t.kind === 'error' ? 'bg-red-ink text-white' : 'bg-coal-900 text-white'
            }`}
          >
            {t.kind === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-till-500" strokeWidth={3} />
            )}
            {t.text}
          </p>
        ))}
      </div>
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fade-in fixed inset-0 z-40 flex items-end justify-center bg-coal-950/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-in max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-panel p-5 shadow-xl sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-md bg-floor hover:bg-line"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Reports with hand-built SVG/CSS charts (no chart library):
 * - Hourly sales: vertical bars — time reads left→right, peak hour is obvious.
 * - Top items: horizontal bars — long dish names stay readable, rank is instant.
 * - Payment mix: one stacked bar — with only cash vs card, a donut forces
 *   angle comparison; a stacked bar compares lengths and labels fit inside.
 * A library like Recharts (~120 kB gzipped) is not justified for three
 * simple, labelled charts in a till that must load fast.
 */
function ReportsView({
  state,
  report,
  onReceipt,
  onVoid,
}: {
  state: PosState;
  report: ReturnType<typeof buildDayReport>;
  onReceipt: (sale: CompletedSale) => void;
  onVoid: (sale: CompletedSale) => void;
}) {
  const hours = hourlySales(state.sales);
  const maxHour = Math.max(1, ...hours.map((h) => h.revenue));
  const maxTopQty = Math.max(1, ...report.topItems.map((i) => i.qty));
  const mixTotal = Math.max(0.01, report.cashTotal + report.cardTotal);
  const cashPct = (report.cashTotal / mixTotal) * 100;

  const cards = [
    { label: "Today's sales", value: money(report.revenue), testId: 'report-revenue' },
    { label: 'Orders', value: String(report.orders), testId: 'report-orders' },
    { label: 'Average ticket', value: money(report.averageTicket), testId: 'report-average' },
    { label: 'Tax collected', value: money(report.taxCollected), testId: 'report-tax' },
  ];

  return (
    <section aria-label="Reports">
      <div className="mb-4">
        <h2 className="text-xl font-extrabold tracking-tight">Today's reports</h2>
        <p className="text-sm text-muted">Updates live after every sale or void. Voided sales are excluded.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-line bg-panel p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{card.label}</p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight tnum sm:text-3xl" data-testid={card.testId}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        {/* Hourly sales bars */}
        <div className="rounded-lg border border-line bg-panel p-5">
          <h3 className="font-extrabold">Sales by hour</h3>
          <p className="mb-4 text-xs text-muted">Revenue per hour today — spot the rush at a glance.</p>
          {hours.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No sales yet today.</p>
          ) : (
            <div className="flex items-end gap-2 overflow-x-auto pb-1" data-testid="hourly-chart">
              {hours.map((h) => (
                <div key={h.hour} className="flex w-20 shrink-0 flex-col items-center gap-1.5">
                  <span className="text-[11px] font-bold tnum">{money(h.revenue)}</span>
                  <div className="flex h-32 w-full items-end rounded bg-floor">
                    <div
                      className="bar-grow w-full rounded bg-till-600"
                      style={{ height: `${Math.max(4, (h.revenue / maxHour) * 100)}%` }}
                      title={`${h.label}: ${money(h.revenue)} from ${h.orders} orders`}
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-muted">{h.label}</span>
                  <span className="text-[10px] text-muted tnum">{h.orders} orders</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top items horizontal bars */}
        <div className="rounded-lg border border-line bg-panel p-5">
          <h3 className="font-extrabold">Top selling items</h3>
          <p className="mb-4 text-xs text-muted">By quantity sold today.</p>
          {report.topItems.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No items sold yet today.</p>
          ) : (
            <ul className="space-y-3" data-testid="top-items-chart">
              {report.topItems.map((item, i) => (
                <li key={item.name}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-bold">
                      <span className="mr-1.5 text-muted tnum">{i + 1}.</span>
                      {item.name}
                    </span>
                    <span className="shrink-0 text-ink-soft tnum">
                      {item.qty} sold · {money(item.revenue)}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-floor">
                    <div
                      className="bar-grow h-full rounded-full bg-coal-900"
                      style={{ width: `${(item.qty / maxTopQty) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Payment mix stacked bar + shift summary */}
        <div className="rounded-lg border border-line bg-panel p-5">
          <h3 className="font-extrabold">Payment mix & shift summary</h3>
          <p className="mb-4 text-xs text-muted">Cash vs card for the current shift (today).</p>
          <div className="flex h-11 overflow-hidden rounded-md" data-testid="payment-mix-chart" role="img"
            aria-label={`Cash ${money(report.cashTotal)}, card ${money(report.cardTotal)}`}>
            <div
              className="bar-grow flex items-center justify-center bg-till-600 px-2 text-xs font-extrabold text-white"
              style={{ width: `${cashPct}%` }}
            >
              {cashPct >= 18 ? `Cash ${Math.round(cashPct)}%` : ''}
            </div>
            <div
              className="bar-grow flex items-center justify-center bg-coal-900 px-2 text-xs font-extrabold text-white"
              style={{ width: `${100 - cashPct}%` }}
            >
              {100 - cashPct >= 18 ? `Card ${Math.round(100 - cashPct)}%` : ''}
            </div>
          </div>
          <dl className="mt-4 space-y-2 text-sm tnum">
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-2 font-semibold">
                <Banknote className="h-4 w-4 text-till-700" /> Cash ({report.cashCount} sales)
              </dt>
              <dd className="font-extrabold" data-testid="shift-cash">{money(report.cashTotal)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-2 font-semibold">
                <CreditCard className="h-4 w-4" /> Card ({report.cardCount} sales)
              </dt>
              <dd className="font-extrabold" data-testid="shift-card">{money(report.cardTotal)}</dd>
            </div>
            <div className="flex items-center justify-between border-t border-line pt-2">
              <dt className="font-semibold">Discounts given</dt>
              <dd className="font-extrabold">{money(report.discountsGiven)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="font-semibold">Expected cash in drawer</dt>
              <dd className="font-extrabold text-till-700">{money(report.cashTotal)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Cashier shift summary: count the drawer against “Expected cash in drawer” at shift end;
            card totals settle through the card terminal.
          </p>
        </div>

        {/* Order history */}
        <div className="rounded-lg border border-line bg-panel p-5">
          <h3 className="font-extrabold">Order history</h3>
          <p className="mb-3 text-xs text-muted">Completed sales, newest first. Void restores stock and adjusts reports.</p>
          {state.sales.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No completed sales yet.</p>
          ) : (
            <ul className="max-h-[420px] divide-y divide-line overflow-y-auto" data-testid="order-history">
              {[...state.sales]
                .sort((a, b) => b.completedAt - a.completedAt)
                .map((sale) => (
                  <li key={sale.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-3 ${sale.voided ? 'opacity-55' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold">
                        {sale.reference} · {sale.contextLabel}
                        {sale.voided && (
                          <span className="ml-2 rounded bg-red-soft px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-red-ink">
                            Voided
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {timeLabel(sale.completedAt)} · {sale.lines.reduce((n, l) => n + l.qty, 0)} items ·{' '}
                        <span className="capitalize">{sale.payment}</span>
                        {sale.voided && sale.voidReason ? ` · ${sale.voidReason}` : ''}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold tnum">{money(sale.totals.total)}</p>
                    <button
                      onClick={() => onReceipt(sale)}
                      className="rounded-md bg-floor px-2.5 py-2 text-xs font-bold hover:bg-line"
                    >
                      Receipt
                    </button>
                    {!sale.voided && (
                      <button
                        onClick={() => onVoid(sale)}
                        className="rounded-md bg-red-soft px-2.5 py-2 text-xs font-bold text-red-ink hover:opacity-80"
                      >
                        Void / refund
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
