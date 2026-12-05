'use strict';
// GS1 barcode parse: GTIN check digit and the AIs 01, 10, 15, 17.
//
// Scan input forms:
//   plain digits: a GTIN-8, UPC-12 (GTIN-12), EAN-13 (GTIN-13) or GTIN-14
//   bracket form: (01)00012345678905(17)271130(10)L42
//   raw form: 01000123456789051727113010L42, with FNC1 (ASCII 29) or "|"
//     after each variable-length field that is not last

const { InputError } = require('./errors');
const { lastDayOfMonth, makeIso } = require('./dates');

const FNC1 = '\x1d';
const BAD_CODE = 'The barcode number is not valid. Scan again or type the number.';
const GTIN_LENGTHS = [8, 12, 13, 14];
// AI -> fixed data length (null = variable, ends at FNC1 or end of data).
const AIS = { '01': 14, '10': null, '15': 6, '17': 6 };
const MAX_VAR = { '10': 20 };
const SYMBOLOGY_IDS = [']C1', ']d2', ']e0', ']Q3'];

const isDigits = (s) => /^[0-9]+$/.test(s);
const hasAi = (ai) => Object.prototype.hasOwnProperty.call(AIS, ai);

// GS1 mod-10 check digit for a string of digits.
function checkDigit(body) {
  let total = 0;
  const digits = body.split('').reverse();
  digits.forEach((ch, i) => {
    total += Number(ch) * (i % 2 === 0 ? 3 : 1);
  });
  return (10 - (total % 10)) % 10;
}

// Return the 14-digit form of a GTIN, or throw InputError.
function validateGtin(input) {
  const code = input.trim();
  if (!isDigits(code) || !GTIN_LENGTHS.includes(code.length)) {
    throw new InputError('GTIN001', BAD_CODE);
  }
  if (checkDigit(code.slice(0, -1)) !== Number(code[code.length - 1])) {
    throw new InputError('GTIN002', BAD_CODE);
  }
  return code.padStart(14, '0');
}

// GS1 YYMMDD -> ISO date. Day 00 = last day of the month.
function parseDate(yymmdd) {
  const bad = () => new InputError('EXP001', 'The date in the barcode is not valid.');
  if (yymmdd.length !== 6 || !isDigits(yymmdd)) throw bad();
  const year = 2000 + Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  let day = Number(yymmdd.slice(4));
  if (month < 1 || month > 12) throw bad();
  const last = lastDayOfMonth(year, month);
  if (day === 0) day = last;
  if (day > last) throw bad();
  return makeIso(year, month, day);
}

function store(fields, ai, value) {
  if (!hasAi(ai) || ai in fields) throw new InputError('GTIN001', BAD_CODE);
  const size = AIS[ai];
  if (size !== null && value.length !== size) throw new InputError('GTIN001', BAD_CODE);
  if (size === null && (value.length < 1 || value.length > MAX_VAR[ai])) {
    throw new InputError('GTIN001', BAD_CODE);
  }
  fields[ai] = value;
}

function parseBracket(text) {
  const fields = {};
  let rest = text;
  while (rest) {
    if (!rest.startsWith('(')) throw new InputError('GTIN001', BAD_CODE);
    const end = rest.indexOf(')');
    if (end < 0) throw new InputError('GTIN001', BAD_CODE);
    const ai = rest.slice(1, end);
    const next = rest.indexOf('(', end);
    const value = next < 0 ? rest.slice(end + 1) : rest.slice(end + 1, next);
    rest = next < 0 ? '' : rest.slice(next);
    store(fields, ai, value);
  }
  return fields;
}

function parseRaw(text) {
  const fields = {};
  const data = text.split('|').join(FNC1);
  let i = 0;
  while (i < data.length) {
    if (data[i] === FNC1) {
      i += 1;
      continue;
    }
    const ai = data.slice(i, i + 2);
    if (!hasAi(ai)) throw new InputError('GTIN001', BAD_CODE);
    i += 2;
    const size = AIS[ai];
    let end;
    if (size === null) {
      end = data.indexOf(FNC1, i);
      if (end < 0) end = data.length;
    } else {
      end = i + size;
    }
    store(fields, ai, data.slice(i, end));
    i = end;
  }
  return fields;
}

// Parse one scan. Return { gtin (14 digits), lot, expiry, bestBefore }.
function parseScan(input) {
  let text = (input || '').trim();
  for (const prefix of SYMBOLOGY_IDS) {
    if (text.startsWith(prefix)) text = text.slice(3);
  }
  let fields;
  if (text.startsWith('(')) {
    fields = parseBracket(text);
  } else if (isDigits(text) && !(text.startsWith('01') && text.length >= 16)) {
    fields = { '01': text };
  } else {
    fields = parseRaw(text);
  }
  if (!('01' in fields)) throw new InputError('GTIN001', BAD_CODE);
  return {
    gtin: validateGtin(fields['01']),
    lot: '10' in fields ? fields['10'] : null,
    expiry: '17' in fields ? parseDate(fields['17']) : null,
    bestBefore: '15' in fields ? parseDate(fields['15']) : null,
  };
}

module.exports = { checkDigit, validateGtin, parseDate, parseScan, BAD_CODE };
