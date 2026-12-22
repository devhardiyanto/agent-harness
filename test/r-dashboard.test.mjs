import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { metricsDashboard } from '../kernel/.claude/hooks/dashboard-metrics.mjs';
import { inspectSessions } from '../kernel/.claude/hooks/metrics-discover.mjs';

const session = {
  session: 'a1b2c3d4', modified: '2026-01-02T00:00:00Z', calls: 1, matched: 1, missing: 0, unknown: 0,
  agents: { scout: 1 }, lifecycle: { unverified: 1 }, pending: 1, pendingEdits: 0, subagents: 1,
  lines: 50, invalid: 0, skipped: 0, duplicates: 0, counts: { usage: 0, message: 0, edit: 0, task: 0 },
  activity: { bash: 0, read: 0, write: 0 }, tokens: { input: null, output: null },
};
const queueXml = { accepted: 2, structure: 1, duplicate: 2, identity: 3, status: 4, metadata: 5 };
const render = (row, detail, width = 88) => metricsDashboard({ sessions: [row], total: 1, failed: 0 }, { width, color: false, detail });

test('R-B catatan XML hanya di detail dan terpisah dari hasil tugas', () => {
  const row = { ...session, queueXml: { ...queueXml, payload: '<data-rahasia/>' } };
  assert.doesNotMatch(render(row, false), /XML antrean/);
  const output = render(row, true, 36);
  assert.ok(output.split('\n').every((line) => [...line].length <= 36));
  const compact = output.replace(/\s+/g, ' ');
  assert.match(compact, /XML antrean induk sebelum korelasi · 17 catatan · diterima 2 · ditolak 15/);
  assert.match(compact, /struktur 1 · duplikat 2 · identitas 3 · status 4 · metadata 5/);
  assert.match(compact, /Hasil akhir 0\/1 · berhasil —/);
  assert.doesNotMatch(output, /data-rahasia|payload|\x1b/);
});

test('R-B bedakan sesi lama dan antrean kosong, sembunyikan alasan nol', () => {
  assert.doesNotMatch(render(session, true), /XML antrean|NaN|undefined/);
  const empty = Object.fromEntries(Object.keys(queueXml).map((k) => [k, 0]));
  assert.match(render({ ...session, queueXml: empty }, true), /XML antrean induk sebelum korelasi · 0 catatan/);
  const onlyRejected = render({ ...session, queueXml: { ...empty, metadata: 1 } }, true);
  assert.match(onlyRejected, /diterima 0 · ditolak 1/);
  assert.doesNotMatch(onlyRejected, /struktur 0|identitas 0|status 0/);
});

test('R-B detail lewat pipa tetap teks biasa dan JSON tidak berubah', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'r-detail-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'berkas-pribadi.jsonl');
  fs.writeFileSync(file, '{}');
  const run = (...args) => inspectSessions(root, {}, ['--transcript', file, ...args], async () => ({ ...session, queueXml }));
  assert.doesNotMatch(await run(), /XML antrean/);
  const output = await run('--detail');
  assert.match(output, /XML antrean induk sebelum korelasi · 17 catatan · diterima 2 · ditolak 15/);
  assert.doesNotMatch(output, /berkas-pribadi|\x1b/);
  assert.equal(await run('--json'), await run('--json', '--detail'));
  assert.deepEqual(JSON.parse(await run('--json')).sessions[0].queueXml, queueXml);
});
