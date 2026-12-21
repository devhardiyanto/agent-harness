import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { metricsDashboard } from '../kernel/.claude/hooks/dashboard-metrics.mjs';
import { inspectSessions } from '../kernel/.claude/hooks/metrics-discover.mjs';

const sample = {
  session: 'ded0abcd', modified: '2026-01-02T03:04:05Z', calls: 10, matched: 9, missing: 1, unknown: 0,
  agents: { scout: 3, unknown: 7 }, identities: { specialist: 2, alias: 1, builtin: 4, plugin: 1, missing: 1, unrecognized: 1 },
  lifecycle: { completed: 3, failed: 1, timeout: 1, cancelled: 1, running: 1, unverified: 3 },
  unverifiedReasons: { noNotice: 2, toolMismatch: 1 },
  lines: 70, invalid: 0, skipped: 10, duplicates: 0, pending: 4, pendingEdits: 0, subagents: 9,
  counts: { task: 7, message: 3, edit: 1, usage: 1 }, activity: { bash: 1, read: 2, write: 1 }, tokens: { input: 2, output: 3 },
};
const view = (rows, options) => metricsDashboard({ sessions: rows, total: rows.length, failed: 0 }, { width: 88, color: false, ...options });

test('Q-D identitas bawaan dan plugin dipisahkan dari unknown tanpa mengubah klasifikasi asli', () => {
  const old = { ...sample, agents: { unknown: 10 }, identities: undefined };
  const output = view([sample, old]);
  assert.match(output, /bawaan .*4\/20/);
  assert.match(output, /plugin .*1\/20/);
  assert.match(output, /unknown .*12\/20/);
  assert.match(output, /scout .*3\/20/);
  assert.equal(sample.agents.unknown, 7);
});

test('Q-E hasil akhir hanya tugas induk, keberhasilan hanya dari hasil akhir', () => {
  const output = view([sample]);
  assert.match(output, /Hasil akhir .*6\/10 +60%/);
  assert.match(output, /Berhasil .*3\/6 +50%/);
  assert.match(output, /tanpa notifikasi 2/);
  assert.match(output, /ID alat berbeda 1/);
  const none = view([{ ...sample, lifecycle: { unverified: 10 }, unverifiedReasons: { noNotice: 10 } }]);
  assert.match(none, /Hasil akhir .*0\/10 +0%/);
  assert.match(none, /Berhasil dari hasil akhir +—/);
  assert.doesNotMatch(none, /NaN|Infinity|undefined/);
});

test('Q-D/E keluaran teks dan detail menjelaskan identitas serta status, JSON lama tetap utuh', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qda-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'data.jsonl');
  fs.writeFileSync(file, '{}');
  const run = (...args) => inspectSessions(root, {}, ['--transcript', file, ...args], async () => sample);
  for (const output of [await run(), await run('--detail')]) {
    assert.match(output, /bawaan 4/);
    assert.match(output, /plugin 1/);
    assert.match(output, /unknown 2/);
    assert.doesNotMatch(output, /unknown 7/);
    assert.match(output, /hasil akhir 6\/10/i);
    assert.match(output, /berhasil 3\/6/i);
    assert.match(output, /tanpa notifikasi 2/);
  }
  const { schema, sessions: [s] } = JSON.parse(await run('--json'));
  assert.equal(schema, 1);
  assert.deepEqual(s.agents, sample.agents);
  assert.deepEqual(s.identities, sample.identities);
  assert.deepEqual(s.unverifiedReasons, sample.unverifiedReasons);
});
