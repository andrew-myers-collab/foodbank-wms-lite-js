'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fefo = require('../src/fefo');

const lot = (id, code, exp, rec, qty, status = 'ok') =>
  ({ lotId: id, lotCode: code, expiryDate: exp, receivedDate: rec, qtyOnHand: qty, status });
const TODAY = '2026-06-01';

test('earliest expiry first, no expiry last', () => {
  const lots = [lot(1, 'A', null, '2026-01-01', 5), lot(2, 'B', '2027-01-01', '2026-01-01', 5),
    lot(3, 'C', '2026-07-01', '2026-02-01', 5)];
  assert.deepEqual(lots.sort(fefo.compareLots).map((l) => l.lotCode), ['C', 'B', 'A']);
});

test('same expiry: earlier received date goes first, even with a later lot code', () => {
  const lots = [lot(1, 'R-10', '2027-01-31', '2026-04-01', 5), lot(2, 'R-20', '2027-01-31', '2026-03-01', 5)];
  assert.equal(lots.sort(fefo.compareLots)[0].lotCode, 'R-20');
});

test('same expiry and received date: lot code, then lot id', () => {
  const lots = [lot(3, 'B', '2027-01-31', '2026-04-01', 1), lot(2, 'A', '2027-01-31', '2026-04-01', 1),
    lot(1, 'A', '2027-01-31', '2026-04-01', 1)];
  assert.deepEqual(lots.sort(fefo.compareLots).map((l) => l.lotId), [1, 2, 3]);
});

test('eligible: stock, not expired, status ok', () => {
  assert.equal(fefo.isEligible(lot(1, 'A', '2026-06-01', '2026-01-01', 1), TODAY), true);
  assert.equal(fefo.isEligible(lot(1, 'A', '2026-05-31', '2026-01-01', 1), TODAY), false);
  assert.equal(fefo.isEligible(lot(1, 'A', null, '2026-01-01', 1), TODAY), true);
  assert.equal(fefo.isEligible(lot(1, 'A', null, '2026-01-01', 0), TODAY), false);
  assert.equal(fefo.isEligible(lot(1, 'A', '2027-01-01', '2026-01-01', 1, 'quarantine'), TODAY), false);
});

test('min days needs that many days left', () => {
  const l = lot(1, 'A', '2026-06-04', '2026-01-01', 1);
  assert.equal(fefo.isEligible(l, TODAY, 3), true);
  assert.equal(fefo.isEligible(l, TODAY, 4), false);
});

test('allocate takes the first lot empty before the next', () => {
  const lots = [lot(1, 'A', '2026-07-01', '2026-01-01', 5), lot(2, 'B', '2026-08-01', '2026-01-01', 10)];
  const r = fefo.allocate(lots, 8, TODAY);
  assert.deepEqual(r.takes.map((t) => [t.lot.lotCode, t.qty]), [['A', 5], ['B', 3]]);
  assert.equal(r.short, 0);
});

test('allocate reports the short quantity', () => {
  const r = fefo.allocate([lot(1, 'A', '2026-07-01', '2026-01-01', 5)], 9, TODAY);
  assert.equal(r.short, 4);
});

test('random check: never takes from a later lot while an earlier one has stock', () => {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 200; k += 1) {
    const lots = [];
    for (let i = 1; i <= 1 + rnd(6); i += 1) {
      const exp = rnd(5) === 0 ? null : `2026-0${6 + rnd(3)}-${String(1 + rnd(28)).padStart(2, '0')}`;
      lots.push(lot(i, `L${rnd(3)}`, exp, `2026-03-0${1 + rnd(5)}`, rnd(8)));
    }
    const qty = 1 + rnd(20);
    const { takes, short } = fefo.allocate(lots, qty, TODAY);
    const order = lots.filter((l) => fefo.isEligible(l, TODAY)).sort(fefo.compareLots);
    takes.forEach((t, i) => {
      assert.equal(t.lot.lotId, order[i].lotId);
      if (i < takes.length - 1) assert.equal(t.qty, t.lot.qtyOnHand);
    });
    assert.equal(takes.reduce((s, t) => s + t.qty, 0) + short, qty);
  }
});
