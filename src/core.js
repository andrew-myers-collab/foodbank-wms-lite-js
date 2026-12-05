'use strict';
// Stock actions shared by the command line and the demo.
// Rule: a lot's qtyOnHand changes only in move(), which also writes the move.
// Each action checks its input first, changes the data, then saves once.

const fs = require('node:fs');
const path = require('node:path');
const dates = require('./dates');
const gs1 = require('./gs1');
const fefo = require('./fefo');
const { InputError, RuleError } = require('./errors');

const DEFAULT_LOCATION = 'DOCK';

// ---------- small helpers ----------

// Return a whole number > 0 (or >= 0), or throw InputError.
function parseQty(value, code, allowZero = false) {
  const text = String(value).trim();
  const ok = /^[0-9]+$/.test(text) && (Number(text) > 0 || (allowZero && Number(text) === 0));
  if (!ok) {
    const need = allowZero ? '0 or more' : 'greater than 0';
    throw new InputError(code, `The quantity must be a whole number ${need}.`);
  }
  return Number(text);
}

function parseIso(text, what = 'date') {
  const s = String(text).trim();
  if (!dates.isIso(s)) {
    throw new InputError('EXP001', `The ${what} is not valid. Type it as YYYY-MM-DD.`);
  }
  return s;
}

function now() {
  return new Date().toISOString().slice(0, 19);
}

// Write one move and apply it to the lot. The only place stock changes.
function move(store, lot, delta, kind, ref) {
  store.data.moves.push({ moveId: store.newId('move'), ts: now(), lotId: lot.lotId, delta, kind, ref });
  lot.qtyOnHand += delta;
}

// A lot joined with its item name and GTIN. The result is a copy.
function lotRow(store, lot) {
  const item = store.data.items.find((i) => i.itemId === lot.itemId);
  return { ...lot, itemName: item.name, gtin: item.gtin };
}

function lotRows(store, filter = () => true) {
  return store.data.lots.map((l) => lotRow(store, l)).filter(filter);
}

function itemByCode(store, code) {
  const { gtin } = gs1.parseScan(code);
  const item = store.data.items.find((i) => i.gtin === gtin);
  if (!item) throw new InputError('ITEM001', `No item has the barcode ${code}. Receive it first.`);
  return item;
}

// ---------- receive ----------

// Receive a donation. Return { lot, merged, message }.
function receive(store, today, code, qty, opts = {}) {
  const scan = gs1.parseScan(code);
  const quantity = parseQty(qty, 'RCV001');
  let exp;
  if (opts.expiry) exp = parseIso(opts.expiry, 'expiry date');
  else exp = scan.expiry || scan.bestBefore;
  exp = exp || null;
  const lotCode = (opts.lot || scan.lot || '').trim();
  const location = (opts.location || DEFAULT_LOCATION).trim().toUpperCase();
  let status = 'ok';
  if (exp !== null && exp < today) {
    if (!opts.acceptExpired) {
      throw new RuleError('RCV002', `This food expired on ${dates.fmtDate(exp)}. ` +
        'It was not stored. Check with a lead.');
    }
    status = 'quarantine';
  }

  let item = store.data.items.find((i) => i.gtin === scan.gtin);
  const name = (opts.name || '').trim();
  if (!item && !name) {
    throw new InputError('RCV003', 'This is a new item. Type a name for it (--name).');
  }
  if (!item) {
    item = { itemId: store.newId('item'), gtin: scan.gtin, name, unit: 'each' };
    store.data.items.push(item);
  }
  let lot = store.data.lots.find((l) => l.itemId === item.itemId && l.lotCode === lotCode &&
    l.expiryDate === exp && l.status === status);
  const merged = Boolean(lot);
  if (!lot) {
    lot = { lotId: store.newId('lot'), itemId: item.itemId, lotCode, expiryDate: exp,
      receivedDate: today, qtyOnHand: 0, location, status };
    store.data.lots.push(lot);
  }
  move(store, lot, quantity, 'receive', 'donation');
  store.save();

  const row = lotRow(store, lot);
  let message = `${merged ? 'Added' : 'Received'} ${quantity} ${item.name}, ${dates.fmtDate(exp)}, ` +
    `shelf ${row.location}.`;
  if (status === 'quarantine') {
    message += ' This food is expired and is held apart. It will not be picked.';
  }
  return { lot: row, merged, message };
}

// ---------- pick ----------

// Allocate an order by FEFO and save it. lines = [[code, qty], ...].
// Return { orderId, rows (walking order), short, saved }.
// Nothing is saved when a line is short, unless allowShort is true.
function pick(store, today, orderId, lines, minDays = 0, allowShort = false) {
  const id = String(orderId || '').trim();
  if (!id) throw new InputError('PICK002', 'Type an order number.');
  if (!lines || lines.length === 0) {
    throw new InputError('PICK002', 'Add at least one line: barcode and quantity.');
  }
  if (!Number.isInteger(minDays) || minDays < 0) {
    throw new InputError('PICK002', 'Minimum days must be a whole number, 0 or more.');
  }
  if (store.data.orders.some((o) => o.orderId === id)) {
    throw new RuleError('PICK003', `Order ${id} already has a pick list.`);
  }

  const wanted = new Map(); // itemId -> { item, qty }
  for (const [code, qty] of lines) {
    const item = itemByCode(store, code);
    const q = parseQty(qty, 'PICK002');
    if (!wanted.has(item.itemId)) wanted.set(item.itemId, { item, qty: 0 });
    wanted.get(item.itemId).qty += q;
  }

  const rows = [];
  const short = [];
  const plan = [];
  for (const [itemId, { item, qty }] of wanted) {
    const lots = lotRows(store, (l) => l.itemId === itemId);
    const { takes, short: missing } = fefo.allocate(lots, qty, today, minDays);
    plan.push({ itemId, qty, got: qty - missing });
    for (const t of takes) rows.push({ ...t.lot, qty: t.qty });
    if (missing) short.push({ itemName: item.name, wanted: qty, have: qty - missing });
  }
  rows.sort((a, b) => {
    if (a.location !== b.location) return a.location < b.location ? -1 : 1;
    return fefo.compareLots(a, b);
  });

  let saved = false;
  if (short.length === 0 || allowShort) {
    store.data.orders.push({ orderId: id, created: today, status: short.length ? 'short' : 'picked' });
    for (const p of plan) {
      store.data.orderLines.push({ orderId: id, itemId: p.itemId, qtyWanted: p.qty, qtyPicked: p.got });
    }
    for (const r of rows) {
      store.data.picks.push({ orderId: id, lotId: r.lotId, qty: r.qty });
      move(store, store.data.lots.find((l) => l.lotId === r.lotId), -r.qty, 'pick', id);
    }
    store.save();
    saved = true;
  }
  return { orderId: id, rows, short, saved };
}

function shortText(orderId, s) {
  return `Order ${orderId} is short: ${s.itemName}, wanted ${s.wanted}, have ${s.have}.`;
}

// Printable pick list in walking order.
function pickListLines(result) {
  const rows = result.rows;
  const out = [`Pick list ${result.orderId} (walking order)`];
  const nw = Math.max(18, ...rows.map((r) => r.itemName.length));
  const lw = Math.max(4, ...rows.map((r) => (r.lotCode || '-').length));
  for (const r of rows) {
    const exp = r.expiryDate ? `expires ${dates.fmtDate(r.expiryDate)}` : 'no expiry date';
    out.push(`  ${r.location.padEnd(4)}  ${r.itemName.padEnd(nw)}  lot ${(r.lotCode || '-').padEnd(lw)}` +
      `  ${exp.padEnd(20)}   take ${r.qty}`);
  }
  if (rows.length === 0) out.push('  Nothing can be picked.');
  for (const s of result.short) out.push(shortText(result.orderId, s));
  if (result.short.length) {
    out.push(result.saved ? 'The short quantity was saved.'
      : 'Nothing was saved. Use --allow-short to save what is on the shelf.');
  }
  return out;
}

// ---------- reports ----------

// Stock by item (name order); lots in FEFO order.
function stock(store, location) {
  const loc = location ? location.trim().toUpperCase() : null;
  const byName = new Map();
  for (const lot of lotRows(store, (l) => l.qtyOnHand > 0 && (loc === null || l.location === loc))) {
    if (!byName.has(lot.itemName)) byName.set(lot.itemName, []);
    byName.get(lot.itemName).push(lot);
  }
  return [...byName.keys()].sort().map((name) => {
    const lots = byName.get(name).sort(fefo.compareLots);
    return { itemName: name, gtin: lots[0].gtin, total: lots.reduce((s, l) => s + l.qtyOnHand, 0), lots };
  });
}

function withDays(lots, today) {
  for (const lot of lots) {
    const left = dates.daysBetween(today, lot.expiryDate);
    lot.daysLeft = left;
    lot.daysText = dates.daysText(left);
    lot.expiryText = dates.fmtDate(lot.expiryDate);
  }
  return lots;
}

function byExpiryThenName(a, b) {
  if (a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
  if (a.itemName !== b.itemName) return a.itemName < b.itemName ? -1 : 1;
  return 0;
}

// Lots that expire from today up to today + days.
function expiring(store, today, days = 30) {
  if (!Number.isInteger(days) || days < 0) {
    throw new InputError('RPT001', 'Days must be a whole number, 0 or more.');
  }
  const end = dates.addDays(today, days);
  const lots = lotRows(store, (l) => l.qtyOnHand > 0 && l.expiryDate !== null &&
    l.expiryDate >= today && l.expiryDate <= end);
  return withDays(lots.sort(byExpiryThenName), today);
}

// Lots with stock whose expiry date is before today.
function expired(store, today) {
  const lots = lotRows(store, (l) => l.qtyOnHand > 0 && l.expiryDate !== null && l.expiryDate < today);
  return withDays(lots.sort(byExpiryThenName), today);
}

// ---------- adjust ----------

// Set the counted quantity of a lot. Write the difference as a move.
function adjust(store, lotIdInput, qtyInput, reasonInput) {
  const reason = String(reasonInput || '').trim();
  if (!reason) throw new InputError('ADJ001', 'Type a reason for the count change.');
  const lotId = parseQty(lotIdInput, 'ADJ002');
  const qty = parseQty(qtyInput, 'ADJ003', true);
  const lot = store.data.lots.find((l) => l.lotId === lotId);
  if (!lot) throw new InputError('ADJ002', `No stock line has the id ${lotId}.`);
  const delta = qty - lot.qtyOnHand;
  move(store, lot, delta, 'adjust', reason);
  store.save();
  const sign = delta >= 0 ? '+' : '';
  return { lotId, delta, message: `Count saved for id ${lotId}: now ${qty} (${sign}${delta}).` };
}

// ---------- export ----------

const PICK_COLUMNS = ['order_id', 'item_name', 'lot_code', 'expiry_date', 'location', 'qty'];
const STOCK_COLUMNS = ['item_name', 'gtin', 'lot_code', 'expiry_date', 'received_date', 'location', 'qty'];

function csvField(value) {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// One CSV text. Lines end with CRLF, like the original.
function csvText(header, rows) {
  return [header, ...rows].map((r) => r.map(csvField).join(',') + '\r\n').join('');
}

// Write stock.csv and pick_lists.csv. Return the file paths.
function exportCsv(store, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const stockRows = [];
  for (const item of stock(store)) {
    for (const l of item.lots) {
      stockRows.push([l.itemName, l.gtin, l.lotCode, l.expiryDate || '', l.receivedDate, l.location, l.qtyOnHand]);
    }
  }
  const pickRows = store.data.picks.map((p) => {
    const lot = lotRow(store, store.data.lots.find((l) => l.lotId === p.lotId));
    return { ...lot, orderId: p.orderId, qty: p.qty };
  });
  pickRows.sort((a, b) => {
    if (a.orderId !== b.orderId) return a.orderId < b.orderId ? -1 : 1;
    if (a.location !== b.location) return a.location < b.location ? -1 : 1;
    return fefo.compareLots(a, b);
  });
  const stockPath = path.join(outDir, 'stock.csv');
  const pickPath = path.join(outDir, 'pick_lists.csv');
  fs.writeFileSync(stockPath, csvText(STOCK_COLUMNS, stockRows));
  fs.writeFileSync(pickPath, csvText(PICK_COLUMNS, pickRows.map((r) =>
    [r.orderId, r.itemName, r.lotCode, r.expiryDate || '', r.location, r.qty])));
  return [stockPath, pickPath];
}

module.exports = {
  parseQty, parseIso, receive, pick, shortText, pickListLines, stock, expiring, expired,
  adjust, exportCsv, DEFAULT_LOCATION,
};
