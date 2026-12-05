'use strict';
// Synthetic "Demo Pantry" data and the demo run. All names and codes are fake.

const core = require('./core');
const gs1 = require('./gs1');
const dates = require('./dates');
const { openStore } = require('./store');
const { FbError } = require('./errors');

const TODAY = '2026-06-01';

const NAMES = ['Demo Canned Beans', 'Demo Rice', 'Demo Pasta', 'Demo Tomato Sauce',
  'Demo Shelf-Stable Milk', 'Demo Peanut Butter', 'Demo Cereal', 'Demo Soup',
  'Demo Water', 'Demo Oats', 'Demo Tuna', 'Demo Baby Formula'];

// Fake UPC-12 in the restricted '2' range, with a real check digit.
function upc(n) {
  const body = `2000000${String(n).padStart(4, '0')}`;
  return body + String(gs1.checkDigit(body));
}

function code(name) {
  return upc(NAMES.indexOf(name) + 1);
}

// [item, lot, expiry or null, received, qty, shelf]
const LOTS = [
  ['Demo Canned Beans', 'L-70', '2026-05-15', '2026-02-01', 6, 'A-01'], // expired
  ['Demo Canned Beans', 'L-77', '2026-06-01', '2026-02-15', 12, 'A-01'], // expires today
  ['Demo Canned Beans', 'L-80', '2026-09-30', '2026-04-10', 30, 'A-01'],
  ['Demo Rice', 'R-20', '2027-01-31', '2026-03-01', 10, 'B-02'], // equal expiry, older
  ['Demo Rice', 'R-10', '2027-01-31', '2026-04-01', 25, 'B-02'], // equal expiry, newer
  ['Demo Pasta', 'P-12', '2027-02-28', '2026-04-20', 15, 'B-01'],
  ['Demo Tomato Sauce', 'T-1', '2026-06-20', '2026-03-05', 18, 'A-02'],
  ['Demo Tomato Sauce', 'T-2', '2026-12-31', '2026-05-02', 24, 'A-02'],
  ['Demo Shelf-Stable Milk', 'M-1', '2026-06-15', '2026-03-10', 12, 'C-01'],
  ['Demo Shelf-Stable Milk', 'M-2', '2026-08-10', '2026-04-11', 12, 'C-01'],
  ['Demo Shelf-Stable Milk', 'M-3', '2026-10-01', '2026-05-12', 24, 'C-01'],
  ['Demo Peanut Butter', 'PB-1', '2026-07-15', '2026-03-20', 10, 'B-01'],
  ['Demo Peanut Butter', 'PB-2', '2027-03-01', '2026-04-21', 10, 'B-01'],
  ['Demo Peanut Butter', 'PB-3', '2027-06-01', '2026-05-22', 6, 'B-01'],
  ['Demo Cereal', 'C-1', '2026-06-25', '2026-03-15', 8, 'C-02'],
  ['Demo Cereal', 'C-2', '2026-09-15', '2026-04-16', 16, 'C-02'],
  ['Demo Cereal', 'C-3', '2026-12-01', '2026-05-17', 16, 'C-02'],
  ['Demo Soup', 'S-1', '2026-06-28', '2026-03-18', 20, 'A-02'],
  ['Demo Soup', 'S-2', '2027-01-15', '2026-04-19', 20, 'A-02'],
  ['Demo Soup', 'S-3', '2027-05-01', '2026-05-20', 20, 'A-02'],
  ['Demo Water', 'W-1', null, '2026-03-25', 48, 'C-02'], // no expiry
  ['Demo Water', 'W-2', '2028-01-01', '2026-04-25', 24, 'C-02'],
  ['Demo Oats', 'O-1', '2026-08-01', '2026-03-12', 10, 'C-01'],
  ['Demo Oats', 'O-2', '2026-11-15', '2026-04-13', 10, 'C-01'],
  ['Demo Oats', 'O-3', '2027-04-01', '2026-05-14', 10, 'C-01'],
  ['Demo Baby Formula', 'F-1', '2026-07-01', '2026-04-05', 6, 'C-01'],
  ['Demo Baby Formula', 'F-2', '2026-09-01', '2026-05-06', 8, 'C-01'],
];

// Scanned lots: [scan text, received, qty, shelf]
const SCANS = [
  // Day 00 in AI 17 = last day of the month (Nov 30, 2026).
  [`(01)${code('Demo Pasta').padStart(14, '0')}(17)261100(10)P-11`, '2026-03-30', 20, 'B-01'],
  // Same tuna as UPC-12 and as GTIN-14 (raw form with "|" after the lot).
  [code('Demo Tuna'), '2026-04-02', 24, 'B-02'],
  [`01${code('Demo Tuna').padStart(14, '0')}10TU-2|17270930`, '2026-05-03', 24, 'B-02'],
];
const TUNA_LOT_1 = { lot: 'TU-1', expiry: '2027-06-30' };

const ORDERS = [
  ['ORD-1', [[code('Demo Canned Beans'), 20]]],
  ['ORD-2', [[code('Demo Rice'), 15], [code('Demo Water'), 10]]],
  ['ORD-3', [[code('Demo Baby Formula'), 20], [code('Demo Cereal'), 4]]], // short line
];

const soup = code('Demo Soup');
const BAD_SCAN = soup.slice(0, -1) + String((Number(soup.slice(-1)) + 1) % 10);

// Receive all 30 synthetic lots. Each lot uses its own received date.
function load(store) {
  const named = new Set();
  for (const [name, lot, expiry, received, qty, shelf] of LOTS) {
    core.receive(store, received, code(name), qty, {
      expiry, lot, location: shelf, name: named.has(name) ? null : name,
    });
    named.add(name);
  }
  SCANS.forEach(([scan, received, qty, shelf], i) => {
    const extra = i === 1 ? { ...TUNA_LOT_1, name: 'Demo Tuna' } : {};
    core.receive(store, received, scan, qty, { location: shelf, ...extra });
  });
}

// Load the sample into memory (never the user's file) and print the demo.
function run(out = console.log) {
  const store = openStore(null);
  load(store);
  out(`Demo Pantry, today ${dates.fmtDate(TODAY)}`);
  out(`Received ${store.data.lots.length} lots. Stock: ${store.data.items.length} items.`);
  try {
    core.receive(store, TODAY, BAD_SCAN, 1);
  } catch (e) {
    if (!(e instanceof FbError)) throw e;
    out(`Scan ${BAD_SCAN} refused: ${e.message}`);
  }
  const results = ORDERS.map(([id, lines]) => core.pick(store, TODAY, id, lines));
  for (const r of results.slice(0, 2)) {
    for (const line of core.pickListLines(r)) out(line);
  }
  out('  (Demo Rice: R-20 and R-10 expire the same day; R-20 came in first, so it goes first.)');
  for (const s of results[2].short) out(core.shortText('ORD-3', s));
  const nExp = core.expiring(store, TODAY, 30).length;
  const nOld = core.expired(store, TODAY).length;
  out(`Expiring in 30 days: ${nExp} lots. Expired: ${nOld} lot${nOld !== 1 ? 's' : ''}.`);
  return results;
}

module.exports = { run, load, code, upc, BAD_SCAN, TODAY, NAMES };
