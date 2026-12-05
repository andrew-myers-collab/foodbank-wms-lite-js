'use strict';
// Command line: node bin/cli.js [--db FILE] [--today YYYY-MM-DD] <command> [options]
// Exit 0 ok, 1 rule blocked, 2 bad input.

const core = require('./core');
const demo = require('./demo');
const dates = require('./dates');
const { openStore } = require('./store');
const { FbError } = require('./errors');

const USAGE = `usage: node bin/cli.js [--db FILE] [--today YYYY-MM-DD] <command> [options]

commands:
  receive --code TEXT --qty N [--expiry YYYY-MM-DD] [--lot TEXT] [--location TEXT]
          [--name TEXT] [--accept-expired]
  pick --order ID --line CODE=QTY [--line ...] [--min-days N] [--allow-short]
  stock [--location TEXT]
  expiring [--days N]        (default 30)
  expired
  adjust --lot-id N --qty N --reason TEXT
  export --out DIR           (stock.csv, pick_lists.csv)
  demo

exit codes: 0 = done, 1 = a stock rule stopped the action, 2 = bad input`;

// Options per command: value options, flag options, repeatable options.
const COMMANDS = {
  receive: { values: ['code', 'qty', 'expiry', 'lot', 'location', 'name'], flags: ['accept-expired'], required: ['code', 'qty'] },
  pick: { values: ['order', 'line', 'min-days'], flags: ['allow-short'], required: ['order', 'line'], repeat: ['line'] },
  stock: { values: ['location'], flags: [], required: [] },
  expiring: { values: ['days'], flags: [], required: [] },
  expired: { values: [], flags: [], required: [] },
  adjust: { values: ['lot-id', 'qty', 'reason'], flags: [], required: ['lot-id', 'qty'] },
  export: { values: ['out'], flags: [], required: ['out'] },
  demo: { values: [], flags: [], required: [] },
};
const GLOBAL_VALUES = ['db', 'today'];

class UsageError extends Error {}

// Split argv into { command, opts }. Global options may come before or after the command.
function parseArgs(argv) {
  const opts = {};
  let command = null;
  let spec = null;
  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    if (arg === '-h' || arg === '--help') return { help: true };
    if (!arg.startsWith('--')) {
      if (command !== null) throw new UsageError(`unrecognized arguments: ${arg}`);
      if (!COMMANDS[arg]) throw new UsageError(`invalid command: '${arg}'`);
      command = arg;
      spec = COMMANDS[arg];
      continue;
    }
    let inline = null;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const name = arg.slice(2);
    const isValue = GLOBAL_VALUES.includes(name) || (spec !== null && spec.values.includes(name));
    const isFlag = spec !== null && spec.flags.includes(name);
    if (isFlag && inline === null) {
      opts[name] = true;
    } else if (isValue) {
      let value = inline;
      if (value === null) {
        i += 1;
        if (i >= argv.length) throw new UsageError(`argument --${name}: expected one argument`);
        value = argv[i];
      }
      if (spec !== null && spec.repeat && spec.repeat.includes(name)) {
        opts[name] = (opts[name] || []).concat([value]);
      } else {
        opts[name] = value;
      }
    } else {
      throw new UsageError(`unrecognized arguments: ${arg}`);
    }
  }
  if (command === null) throw new UsageError('the following arguments are required: command');
  const missing = spec.required.filter((n) => !(n in opts));
  if (missing.length) {
    throw new UsageError(`the following arguments are required: ${missing.map((n) => `--${n}`).join(', ')}`);
  }
  return { command, opts };
}

// Read a whole-number option like Python int(). Throw UsageError when it is not one.
function intOption(opts, name, fallback) {
  if (!(name in opts)) return fallback;
  const text = opts[name];
  if (!/^\s*[+-]?[0-9]+\s*$/.test(text)) {
    throw new UsageError(`argument --${name}: invalid int value: '${text}'`);
  }
  return Number(text);
}

function parseLines(lines) {
  return lines.map((text) => {
    const at = text.indexOf('=');
    if (at < 0 || !text.slice(0, at).trim()) {
      throw new FbError('PICK002', `Write each line as barcode=quantity, not '${text}'.`);
    }
    return [text.slice(0, at).trim(), text.slice(at + 1).trim()];
  });
}

function run(parsed, io) {
  const { command, opts } = parsed;
  if (command === 'demo') {
    demo.run(io.out);
    return 0;
  }
  const minDays = intOption(opts, 'min-days', 0);
  const days = intOption(opts, 'days', 30);
  const today = opts.today ? core.parseIso(opts.today, 'date') : dates.todayIso();
  const store = openStore(opts.db || 'fbwms.json');
  if (command === 'receive') {
    const res = core.receive(store, today, opts.code, opts.qty, {
      expiry: opts.expiry, lot: opts.lot, location: opts.location, name: opts.name,
      acceptExpired: Boolean(opts['accept-expired']),
    });
    io.out(res.message);
    io.out(`Stock line id ${res.lot.lotId}: ${res.lot.qtyOnHand} on hand.`);
  } else if (command === 'pick') {
    const res = core.pick(store, today, opts.order, parseLines(opts.line), minDays,
      Boolean(opts['allow-short']));
    core.pickListLines(res).forEach((l) => io.out(l));
    return res.short.length ? 1 : 0;
  } else if (command === 'stock') {
    const items = core.stock(store, opts.location);
    if (items.length === 0) io.out('No stock found.');
    for (const it of items) {
      io.out(`${it.itemName}: ${it.total} on hand`);
      for (const l of it.lots) {
        io.out(`  id ${String(l.lotId).padEnd(4)} ${l.location.padEnd(6)} lot ${(l.lotCode || '-').padEnd(6)}` +
          ` ${dates.fmtDate(l.expiryDate).padEnd(14)} ${l.qtyOnHand}`);
      }
    }
  } else if (command === 'expiring' || command === 'expired') {
    const lots = command === 'expiring' ? core.expiring(store, today, days) : core.expired(store, today);
    const title = command === 'expiring' ? `Expiring in the next ${days} days` : 'Expired';
    io.out(`${title}: ${lots.length} lot${lots.length !== 1 ? 's' : ''}`);
    for (const l of lots) {
      io.out(`  ${l.expiryText}  ${l.itemName}  lot ${l.lotCode || '-'}  shelf ${l.location}` +
        `  qty ${l.qtyOnHand}  (${l.daysText})`);
    }
  } else if (command === 'adjust') {
    io.out(core.adjust(store, opts['lot-id'], opts.qty, opts.reason || '').message);
  } else if (command === 'export') {
    core.exportCsv(store, opts.out).forEach((p) => io.out(`Wrote ${p}`));
  }
  return 0;
}

// Run one command line. io = { out(line), err(line) }. Return the exit code.
function main(argv, io) {
  try {
    const parsed = parseArgs(argv);
    if (parsed.help) {
      io.out(USAGE);
      return 0;
    }
    return run(parsed, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(USAGE.split('\n')[0]);
      io.err(`Problem with the command: ${e.message}`);
      return 2;
    }
    if (e instanceof FbError) {
      io.err(e.message);
      return e.exitCode;
    }
    if (e.code === 'BADSTORE') {
      io.err('The data file could not be read or saved. It may be open in another program.');
      return 2;
    }
    if (e.code && e.path) {
      io.err(`A file could not be opened: ${e.path}`);
      return 2;
    }
    throw e;
  }
}

module.exports = { main, parseArgs };
