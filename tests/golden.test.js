'use strict';
// Replay each golden case with the command line. The output must equal
// the output that the original tool gave for the same commands.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli } = require('./helpers');

const GOLDEN = path.join(__dirname, '..', 'golden');
const norm = (t) => t.replace(/\r\n/g, '\n').replace(/\\/g, '/');

for (const name of ['clean', 'defects', 'edge', 'demo']) {
  test(`golden case: ${name}`, () => {
    const input = JSON.parse(fs.readFileSync(path.join(GOLDEN, `${name}.input.json`), 'utf8'));
    const expected = JSON.parse(fs.readFileSync(path.join(GOLDEN, `${name}.expected.json`), 'utf8'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbjs-'));
    try {
      input.steps.forEach((step, i) => {
        const args = step.args.map((a) => (a === '{DB}' ? 'fb.json' : a));
        const got = runCli(args, dir);
        const want = expected[i];
        const label = `${name} step ${i}: ${args.join(' ')}`;
        assert.equal(got.code, want.exit, `${label} exit`);
        assert.equal(norm(got.stdout), want.stdout, `${label} stdout`);
        assert.equal(norm(got.stderr), want.stderr, `${label} stderr`);
        for (const [file, text] of Object.entries(want.files || {})) {
          const real = fs.readFileSync(path.join(dir, file), 'utf8');
          assert.equal(real.replace(/\r\n/g, '\n'), text, `${label} file ${file}`);
        }
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
