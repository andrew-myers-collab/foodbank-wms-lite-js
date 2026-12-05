'use strict';
// First-expired-first-out (FEFO) sort, eligibility and allocation.
// A lot is any object with lotId, lotCode, expiryDate, receivedDate and qtyOnHand.
// Dates are ISO text or null.

const { daysBetween } = require('./dates');

// Sort key: expiry (no expiry last), received date, lot code, lot id.
function fefoKey(lot) {
  const exp = lot.expiryDate;
  return [exp === null, exp || '', lot.receivedDate, lot.lotCode, lot.lotId];
}

// Compare two keys element by element, like a tuple compare.
function compareKeys(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

function compareLots(a, b) {
  return compareKeys(fefoKey(a), fefoKey(b));
}

// A lot can be picked when it has stock and is not too close to expiry.
function isEligible(lot, today, minDays = 0) {
  if (lot.qtyOnHand <= 0 || (lot.status || 'ok') !== 'ok') return false;
  if (lot.expiryDate === null) return true;
  const left = daysBetween(today, lot.expiryDate);
  return left >= 0 && left >= minDays;
}

// Walk eligible lots in FEFO order. Return { takes: [{lot, qty}], short }.
function allocate(lots, qty, today, minDays = 0) {
  const takes = [];
  let remaining = qty;
  const eligible = lots.filter((l) => isEligible(l, today, minDays)).sort(compareLots);
  for (const lot of eligible) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, lot.qtyOnHand);
    takes.push({ lot, qty: take });
    remaining -= take;
  }
  return { takes, short: remaining };
}

module.exports = { fefoKey, compareKeys, compareLots, isEligible, allocate };
