'use strict';
// Date helpers. A date is an ISO text "YYYY-MM-DD". No time zones are used.

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const DAY_MS = 86400000;

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Return true when the text is a real calendar date in YYYY-MM-DD form.
function isIso(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= lastDayOfMonth(year, month);
}

function makeIso(year, month, day) {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

function toMs(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromMs(ms) {
  const d = new Date(ms);
  return makeIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function addDays(iso, days) {
  return fromMs(toMs(iso) + days * DAY_MS);
}

// Days from a to b (negative when b is earlier).
function daysBetween(a, b) {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS);
}

// Today in local time, as ISO text.
function todayIso() {
  const d = new Date();
  return makeIso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

// 'Sep 30, 2026'. A missing date gives 'no expiry date'.
function fmtDate(iso) {
  if (!iso) return 'no expiry date';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${pad(d, 2)}, ${y}`;
}

// Plain words for days to expiry.
function daysText(left) {
  if (left < 0) {
    const n = -left;
    return `expired ${n} day${n !== 1 ? 's' : ''} ago`;
  }
  if (left === 0) return 'expires today';
  return `${left} day${left !== 1 ? 's' : ''} left`;
}

module.exports = { isIso, makeIso, addDays, daysBetween, todayIso, fmtDate, daysText, lastDayOfMonth };
