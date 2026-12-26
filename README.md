# DineTill — Restaurant POS

A fast, touch-first point of sale for restaurants: table map, tap-to-order
menu, kitchen display, split bills, cash/card payments with change
calculation, printable receipts, inventory with low-stock alerts, and live
sales reports with charts.

The demo runs one fictional restaurant, **The Copper Pan**, with seeded
tables, menu, kitchen tickets and today's sales so every screen reads as
in use. All data is sample data stored only in your browser.

## Features

- **Table map** — 12 tables across zones with free / occupied / bill-requested
  status, guest covers, elapsed time and running total. Tap to seat or open.
- **Menu ordering** — category tabs, search (or scan a barcode SKU + Enter),
  big tap targets, sold-out items disabled, low-stock flags.
- **Order panel** — quantity steppers, per-line modifier (spice level) and
  kitchen note, discount (% or fixed), tax %, service charge %, big total.
- **Split bill** — by guests or equal parts, with per-person amount.
- **Payments** — cash with tendered/change validation, or card; receipt view
  with print-friendly 80mm CSS.
- **Kitchen display** — New → Preparing → Ready → Served columns with timers
  and late-ticket highlighting.
- **Inventory** — stock per item, automatic deduction on payment, low-stock
  alerts, one-tap restock.
- **Reports** — today's sales, orders, average ticket, tax, sales-by-hour
  bar chart, top-items chart, cash/card payment mix, shift/cashier summary
  with expected cash in drawer, and order history with void/refund
  (reason required; restores stock and adjusts reports).
- Toasts, validation, empty states, reset sample data, responsive layout for
  tablet and mobile, `localStorage` persistence across reloads.

## Reusable POS core

The billing/inventory/reporting logic lives in `src/core/` and is
category-neutral — it knows about cart lines, bills, stock and sales, not
about restaurants:

- `src/core/types.ts` — catalogue item, cart line, bill, completed sale
- `src/core/billing.ts` — totals, discount, tax/service, split, change
- `src/core/inventory.ts` — deduct / restore / restock, low-stock rules
- `src/core/reports.ts` — day report, top items, payment mix, hourly sales

The restaurant layer (`src/data/seed.ts` + `src/App.tsx`) adds tables,
kitchen tickets and the menu on top. A retail/mart or pharmacy/café variant
reuses `src/core/` unchanged and only replaces the category layer
(catalogue, fulfilment queue, labels, theme).

## Tech stack

- React 19.3.1 + TypeScript 7.1.2 + Vite 8.4.5
- Tailwind CSS 4.3.5, Lucide icons, Inter font
- Charts are hand-built SVG/CSS (no chart library — see notes): hourly bars,
  top-item bars, payment-mix stacked bar
- Motion is CSS-only micro-interactions (150–250ms), respecting
  `prefers-reduced-motion`
- State is plain React state + pure core functions, persisted to
  `localStorage`

## Run locally

```bash
npm install
npm run dev      # development server
npm run build    # typecheck + production build
npm run preview  # preview the production build
```

## Honest limits

This is a front-end demo, not a production till:

- **No backend or accounts** — data lives in one browser's `localStorage`;
  there is no multi-device sync, staff login or permissions. A production
  version needs an API + database (e.g. Postgres) with the core logic moved
  server-side so totals and stock are authoritative.
- **Payments are recorded, not processed** — card means "paid on the
  terminal"; no payment gateway is integrated and no card data is collected.
- **Receipt printing** uses the browser print dialog with 80mm print CSS.
  Silent thermal printing with paper cut / cash-drawer kick needs ESC/POS
  via WebUSB/Web Serial (Chromium only) or a local print agent (e.g. QZ Tray).
- **Barcode** input works with keyboard-wedge scanners (type SKU + Enter);
  camera scanning is not included.
- Tax/service rates are per-order demo settings, not a fiscal/tax engine.

## License

© Zaid Iqbal Khan. All rights reserved. This is a portfolio showcase
project; no open-source license is granted.

## Links

- Live demo: https://dinetill-zaidiqbalkhan.netlify.app/
- Portfolio: https://zaidiqbalkhan.netlify.app/
- LinkedIn: https://www.linkedin.com/in/zaid-iqbal-khan/

Built by Zaid Iqbal Khan. If this project helped you, a star on the repo is appreciated.
