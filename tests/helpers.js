'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { openStore } = require('../src/store');
const core = require('../src/core');

const CLI = path.join(__dirname, '..', 'bin', 'cli.js');

// Run the command line in a folder. Return { code, stdout, stderr }.
function runCli(args, cwd) {
  const p = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: p.status, stdout: p.stdout, stderr: p.stderr };
}

// A memory store with one item. Lots are [lotCode, expiry, received, qty, location].
function storeWith(lots, gtin = '012345678905', name = 'Demo Beans') {
  const store = openStore(null);
  lots.forEach(([lot, expiry, received, qty, location]) => {
    core.receive(store, received, gtin, qty, { lot, expiry, location, name });
  });
  return store;
}

module.exports = { runCli, storeWith, CLI };
