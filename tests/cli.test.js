'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli } = require('./helpers');

function inTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbjs-'));
  try { fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const G = ['--db', 'c.json', '--today', '2026-06-01'];

test('exit 0 on success for every command', () => {
  inTemp((dir) => {
    assert.equal(runCli([...G, 'receive', '--code', '012345678905', '--qty', '5', '--expiry', '2026-09-30',
      '--lot', 'L-1', '--location', 'A-01', '--name', 'Demo Beans'], dir).code, 0);
    assert.equal(runCli([...G, 'pick', '--order', 'O1', '--line', '012345678905=2'], dir).code, 0);
    for (const cmd of [['stock'], ['expiring', '--days', '200'], ['expired'], ['export', '--out', 'out']]) {
      assert.equal(runCli([...G, ...cmd], dir).code, 0, cmd.join(' '));
    }
  });
});

test('exit 1 when a stock rule stops the action', () => {
  inTemp((dir) => {
    runCli([...G, 'receive', '--code', '012345678905', '--qty', '5', '--name', 'Demo Beans'], dir);
    const r = runCli([...G, 'pick', '--order', 'O1', '--line', '012345678905=9'], dir);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /wanted 9, have 5/);
    const old = runCli([...G, 'receive', '--code', '012345678905', '--qty', '1', '--expiry', '2026-01-01'], dir);
    assert.equal(old.code, 1);
  });
});

test('exit 2 for bad input, with plain messages', () => {
  inTemp((dir) => {
    runCli([...G, 'receive', '--code', '012345678905', '--qty', '5', '--name', 'Demo Beans'], dir);
    const cases = [
      ['receive', '--code', '012345678906', '--qty', '1'],
      ['receive', '--code', '012345678905', '--qty', '1.5'],
      ['adjust', '--lot-id', '1', '--qty', '3'],
      ['pick', '--order', 'O2'],
      ['nosuchcommand'],
      ['stock', '--bogus'],
      ['expiring', '--days', 'abc'],
      ['receive', '--code'],
    ];
    const text = [];
    for (const c of cases) {
      const r = runCli([...G, ...c], dir);
      assert.equal(r.code, 2, c.join(' '));
      text.push(r.stdout + r.stderr);
    }
    for (const word of ['Traceback', 'SQL', 'qty_on_hand', 'GTIN00', 'RCV00', 'ADJ00', '    at ']) {
      assert.ok(!text.join('\n').includes(word), word);
    }
  });
});

test('exit 2 for no command and for a bad --today', () => {
  inTemp((dir) => {
    assert.equal(runCli([], dir).code, 2);
    assert.equal(runCli(['--db', 'c.json', '--today', '2026-02-30', 'stock'], dir).code, 2);
  });
});

test('exit 2 for a data file that is not a data file', () => {
  inTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'bad.json'), 'not json at all');
    const r = runCli(['--db', 'bad.json', 'stock'], dir);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /data file could not be read/);
  });
});

test('an empty data file is an empty store; a missing folder gives exit 2', () => {
  inTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'empty.json'), '');
    const r = runCli(['--db', 'empty.json', 'stock'], dir);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, 'No stock found.\n');
    assert.equal(runCli(['--db', 'nodir/x.json', 'stock'], dir).code, 2);
  });
});

test('options work before and after the command, also with =', () => {
  inTemp((dir) => {
    runCli(['--db', 'c.json', 'receive', '--today', '2026-06-01', '--code', '012345678905',
      '--qty=3', '--name', 'Demo Beans'], dir);
    const r = runCli(['stock', '--db=c.json'], dir);
    assert.match(r.stdout, /Demo Beans: 3 on hand/);
  });
});

test('data persists between runs and the default file is created', () => {
  inTemp((dir) => {
    runCli(['--today', '2026-06-01', 'receive', '--code', '012345678905', '--qty', '3', '--name', 'Demo Beans'], dir);
    assert.ok(fs.existsSync(path.join(dir, 'fbwms.json')));
    assert.match(runCli(['stock'], dir).stdout, /3 on hand/);
  });
});

test('demo exits 0 and prints the summary lines', () => {
  inTemp((dir) => {
    const r = runCli(['demo'], dir);
    assert.equal(r.code, 0);
    const lines = r.stdout.split('\n');
    assert.equal(lines[0], 'Demo Pantry, today Jun 01, 2026');
    assert.equal(lines[1], 'Received 30 lots. Stock: 12 items.');
    assert.ok(lines.includes('Order ORD-3 is short: Demo Baby Formula, wanted 20, have 14.'));
    assert.match(r.stdout, /Expiring in 30 days: \d+ lots\. Expired: 1 lot\./);
    assert.ok(r.stdout.indexOf('lot R-20') < r.stdout.indexOf('lot R-10'));
    assert.equal(fs.readdirSync(dir).length, 0);
  });
});

test('help exits 0', () => {
  assert.equal(runCli(['--help'], os.tmpdir()).code, 0);
});
