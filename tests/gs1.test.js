'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gs1 = require('../src/gs1');

const codeOf = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };

test('check digit of a known UPC-A body', () => {
  assert.equal(gs1.checkDigit('01234567890'), 5);
});

test('UPC-12, EAN-13 and EAN-8 pad to 14 digits', () => {
  assert.equal(gs1.validateGtin('012345678905'), '00012345678905');
  assert.equal(gs1.validateGtin('4006381333931'), '04006381333931');
  assert.equal(gs1.validateGtin('96385074'), '00000096385074');
});

test('UPC-12 and its GTIN-14 form are the same item', () => {
  assert.equal(gs1.validateGtin('012345678905'), gs1.validateGtin('00012345678905'));
});

test('wrong check digit gives GTIN002', () => {
  assert.equal(codeOf(() => gs1.validateGtin('012345678906')), 'GTIN002');
});

test('wrong length or letters give GTIN001', () => {
  assert.equal(codeOf(() => gs1.validateGtin('12345')), 'GTIN001');
  assert.equal(codeOf(() => gs1.validateGtin('01234567890A')), 'GTIN001');
});

test('bracket scan reads GTIN, lot and expiry', () => {
  const r = gs1.parseScan('(01)00012345678905(17)271130(10)L42');
  assert.deepEqual(r, { gtin: '00012345678905', lot: 'L42', expiry: '2027-11-30', bestBefore: null });
});

test('raw scan with FNC1 and with | gives the same result', () => {
  const a = gs1.parseScan('01000123456789051727113010L42');
  const b = gs1.parseScan('0100012345678905' + '10L42|17271130');
  const c = gs1.parseScan('0100012345678905' + '10L42\x1d17271130');
  assert.equal(a.lot, 'L42');
  assert.deepEqual(b, c);
  assert.equal(b.expiry, '2027-11-30');
});

test('symbology identifier is removed', () => {
  assert.equal(gs1.parseScan(']d2012345678905').gtin, '00012345678905');
});

test('AI 15 gives the best-before date', () => {
  assert.equal(gs1.parseScan('(01)00012345678905(15)270615').bestBefore, '2027-06-15');
});

test('day 00 is the last day of the month, also in a leap year', () => {
  assert.equal(gs1.parseDate('261100'), '2026-11-30');
  assert.equal(gs1.parseDate('280200'), '2028-02-29');
  assert.equal(gs1.parseDate('270200'), '2027-02-28');
});

test('bad dates give EXP001', () => {
  for (const d of ['261301', '270230', '26110', 'ABCDEF']) {
    assert.equal(codeOf(() => gs1.parseDate(d)), 'EXP001', d);
  }
});

test('unknown AI, repeated AI and missing GTIN are refused', () => {
  assert.equal(codeOf(() => gs1.parseScan('(01)00012345678905(99)1')), 'GTIN001');
  assert.equal(codeOf(() => gs1.parseScan('(01)00012345678905(01)00012345678905')), 'GTIN001');
  assert.equal(codeOf(() => gs1.parseScan('(10)L42')), 'GTIN001');
  assert.equal(codeOf(() => gs1.parseScan('')), 'GTIN001');
  assert.equal(codeOf(() => gs1.parseScan('(10)' + 'X'.repeat(21) + '(01)00012345678905')), 'GTIN001');
});
