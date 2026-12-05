'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core');
const dates = require('../src/dates');
const { openStore } = require('../src/store');
const { storeWith } = require('./helpers');

const TODAY = '2026-06-01';
const BEANS = '012345678905';
const codeOf = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };

test('date text: format, days text and bad dates', () => {
  assert.equal(dates.fmtDate('2026-09-30'), 'Sep 30, 2026');
  assert.equal(dates.fmtDate(null), 'no expiry date');
  assert.equal(dates.daysText(1), '1 day left');
  assert.equal(dates.daysText(0), 'expires today');
  assert.equal(dates.daysText(-2), 'expired 2 days ago');
  assert.equal(dates.isIso('2026-02-29'), false);
  assert.equal(dates.isIso('2028-02-29'), true);
  assert.equal(dates.daysBetween('2026-06-01', '2026-07-01'), 30);
  assert.equal(dates.addDays('2026-12-31', 1), '2027-01-01');
});

test('receive: new lot, then same lot adds to it', () => {
  const store = openStore(null);
  const a = core.receive(store, TODAY, BEANS, 5, { expiry: '2026-09-30', lot: 'L-1', name: 'Demo Beans' });
  const b = core.receive(store, TODAY, BEANS, 3, { expiry: '2026-09-30', lot: 'L-1' });
  assert.equal(a.merged, false);
  assert.equal(b.merged, true);
  assert.equal(store.data.lots.length, 1);
  assert.equal(store.data.lots[0].qtyOnHand, 8);
  assert.match(b.message, /^Added 3 Demo Beans, Sep 30, 2026, shelf DOCK\.$/);
});

test('receive: RCV001 bad quantity, RCV003 new item without a name', () => {
  const store = openStore(null);
  for (const q of ['0', '1.5', '-2', 'abc', '']) {
    assert.equal(codeOf(() => core.receive(store, TODAY, BEANS, q, { name: 'X' })), 'RCV001', q);
  }
  assert.equal(codeOf(() => core.receive(store, TODAY, BEANS, 1)), 'RCV003');
});

test('receive: RCV002 expired food is refused with exit code 1', () => {
  const store = openStore(null);
  try {
    core.receive(store, TODAY, BEANS, 1, { expiry: '2026-05-31', name: 'X' });
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, 'RCV002');
    assert.equal(e.exitCode, 1);
  }
  assert.equal(store.data.lots.length, 0);
});

test('receive: expiry today is accepted; typed expiry replaces the scan date', () => {
  const store = openStore(null);
  core.receive(store, TODAY, BEANS, 1, { expiry: TODAY, name: 'X' });
  const r = core.receive(store, TODAY, '(01)00012345678905(17)271130', 1, { expiry: '2026-12-01' });
  assert.equal(r.lot.expiryDate, '2026-12-01');
});

test('receive: accept-expired stores a quarantine lot that is never picked', () => {
  const store = openStore(null);
  const r = core.receive(store, TODAY, BEANS, 4, { expiry: '2026-05-01', name: 'X', acceptExpired: true });
  assert.equal(r.lot.status, 'quarantine');
  assert.match(r.message, /held apart/);
  const p = core.pick(store, TODAY, 'O1', [[BEANS, 1]], 0, false);
  assert.equal(p.short.length, 1);
});

test('pick: FEFO order and the printed line', () => {
  const store = storeWith([['L-70', '2026-05-15', '2026-02-01', 6, 'A-01'], ['L-77', '2026-06-01', '2026-02-15', 12, 'A-01'],
    ['L-80', '2026-09-30', '2026-04-10', 30, 'A-01']]);
  const r = core.pick(store, TODAY, 'ORD-1', [[BEANS, 20]]);
  assert.deepEqual(r.rows.map((x) => [x.lotCode, x.qty]), [['L-77', 12], ['L-80', 8]]);
  assert.equal(core.pickListLines(r)[1], '  A-01  Demo Beans          lot L-77  expires Jun 01, 2026   take 12');
});

test('pick: PICK001-style short line saves nothing, allow-short saves what is there', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 5, 'A-01']]);
  const a = core.pick(store, TODAY, 'O1', [[BEANS, 9]]);
  assert.equal(a.saved, false);
  assert.equal(store.data.orders.length, 0);
  assert.equal(store.data.lots[0].qtyOnHand, 5);
  const b = core.pick(store, TODAY, 'O1', [[BEANS, 9]], 0, true);
  assert.equal(b.saved, true);
  assert.equal(store.data.lots[0].qtyOnHand, 0);
  assert.equal(store.data.orders[0].status, 'short');
});

test('pick: PICK002 bad input and PICK003 duplicate order', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 5, 'A-01']]);
  assert.equal(codeOf(() => core.pick(store, TODAY, '', [[BEANS, 1]])), 'PICK002');
  assert.equal(codeOf(() => core.pick(store, TODAY, 'O', [])), 'PICK002');
  assert.equal(codeOf(() => core.pick(store, TODAY, 'O', [[BEANS, 'x']])), 'PICK002');
  assert.equal(codeOf(() => core.pick(store, TODAY, 'O', [[BEANS, 1]], -1)), 'PICK002');
  core.pick(store, TODAY, 'O', [[BEANS, 1]]);
  assert.equal(codeOf(() => core.pick(store, TODAY, 'O', [[BEANS, 1]])), 'PICK003');
});

test('pick: unknown barcode gives ITEM001', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 5, 'A-01']]);
  assert.equal(codeOf(() => core.pick(store, TODAY, 'O', [['4006381333931', 1]])), 'ITEM001');
});

test('pick: two lines for one item add up', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 5, 'A-01']]);
  const r = core.pick(store, TODAY, 'O', [[BEANS, 2], ['00012345678905', 2]]);
  assert.equal(r.rows[0].qty, 4);
});

test('pick: min days skips lots that are too close to expiry', () => {
  const store = storeWith([['L-1', '2026-06-03', '2026-04-10', 5, 'A-01'], ['L-2', '2026-09-30', '2026-04-11', 5, 'A-01']]);
  const r = core.pick(store, TODAY, 'O', [[BEANS, 2]], 7);
  assert.equal(r.rows[0].lotCode, 'L-2');
});

test('pick list is sorted by shelf, then by FEFO order', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 2, 'B-01'], ['L-2', '2026-10-30', '2026-04-11', 2, 'A-01']]);
  const r = core.pick(store, TODAY, 'O', [[BEANS, 4]]);
  assert.deepEqual(r.rows.map((x) => x.location), ['A-01', 'B-01']);
});

test('moves are the truth: quantity equals the sum of moves for every lot', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 20, 'A-01'], ['L-2', '2026-10-30', '2026-04-11', 20, 'A-01']]);
  core.pick(store, TODAY, 'O1', [[BEANS, 25]]);
  core.adjust(store, 2, 7, 'Recount');
  for (const lot of store.data.lots) {
    const sum = store.data.moves.filter((m) => m.lotId === lot.lotId).reduce((s, m) => s + m.delta, 0);
    assert.equal(lot.qtyOnHand, sum);
  }
});

test('adjust: ADJ001 reason, ADJ002 id, ADJ003 quantity, and the message', () => {
  const store = storeWith([['L-1', '2026-09-30', '2026-04-10', 5, 'A-01']]);
  assert.equal(codeOf(() => core.adjust(store, 1, 3, ' ')), 'ADJ001');
  assert.equal(codeOf(() => core.adjust(store, 9, 3, 'x')), 'ADJ002');
  assert.equal(codeOf(() => core.adjust(store, 'a', 3, 'x')), 'ADJ002');
  assert.equal(codeOf(() => core.adjust(store, 1, -1, 'x')), 'ADJ003');
  assert.equal(core.adjust(store, 1, 3, 'x').message, 'Count saved for id 1: now 3 (-2).');
  assert.equal(core.adjust(store, 1, 3, 'x').message, 'Count saved for id 1: now 3 (+0).');
});

test('reports: stock by name, expiring window, expired', () => {
  const store = storeWith([['L-1', '2026-06-01', '2026-04-10', 5, 'A-01'], ['L-2', '2026-06-30', '2026-04-11', 5, 'B-01'],
    ['L-3', '2026-07-01', '2026-04-12', 5, 'B-01'], ['L-4', '2026-05-01', '2026-01-12', 5, 'B-01']].filter((l) => l[1] >= TODAY));
  core.receive(store, '2026-04-01', BEANS, 2, { expiry: '2026-05-01', lot: 'OLD', acceptExpired: true });
  assert.equal(core.stock(store)[0].total, 17);
  assert.equal(core.stock(store, 'b-01')[0].total, 10);
  assert.deepEqual(core.expiring(store, TODAY, 30).map((l) => l.lotCode), ['L-1', 'L-2', 'L-3']);
  assert.deepEqual(core.expiring(store, TODAY, 29).map((l) => l.lotCode), ['L-1', 'L-2']);
  assert.equal(core.expiring(store, TODAY, 0)[0].daysText, 'expires today');
  assert.equal(core.expired(store, TODAY).length, 1); // the quarantine lot
  assert.equal(core.expired(store, '2026-06-02')[1].daysText, 'expired 1 day ago');
  assert.equal(codeOf(() => core.expiring(store, TODAY, -1)), 'RPT001');
});
