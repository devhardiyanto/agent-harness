import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { metricsDashboard } from '../kernel/.claude/hooks/dashboard-metrics.mjs';
import { growthDashboard } from '../kernel/.claude/hooks/dashboard-growth.mjs';
import { inspectSessions } from '../kernel/.claude/hooks/metrics-discover.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';

const opts = { width: 80, color: false, project: 'demo' };
const modified = '2026-03-04T10:00:00.000Z';
const session = {
  session: 'abcd1234', modified, calls: 2, matched: 2, missing: 0, unknown: 0,
  agents: { scout: 1, unknown: 1 }, counts: { usage: 1, edit: 2, message: 3, task: 1 },
  activity: { bash: 9, read: 2, write: 3 }, tokens: { input: 24, output: 11 }, cache: { read: 100, creation: null },
  lines: 80, skipped: 10, duplicates: 3, invalid: 0, pending: 1, subagents: 2,
  lifecycle: { completed: 1, unverified: 1 }, identities: { specialist: 1, plugin: 1 },
  writes: { source: 2, documentation: 1 }, dedup: { message: 2, conflict: 1 },
};
const data = { total: 25, failed: 1, sessions: [session, { session: '00112233', error: 'unreadable' }] };

test('P-F inspeksi merangkum sesi terbaca tanpa menyimpulkan tugas aktif atau gagal', () => {
  const output = metricsDashboard(data, opts);
  assert.match(output, /1\/25/);
  assert.match(output, /scout.*1\/2.*50%/);
  assert.match(output, /selesai 1 · belum terverifikasi 1/);
  assert.match(output, /plugin 1/);
  assert.match(output, /konflik 1/);
  assert.match(output, /100 \/ —/);
  assert.match(output, /1 sesi tidak dapat dibaca/);
  assert.doesNotMatch(output, /NaN|undefined|\x1b|aktif 1/);
  assert.ok(!output.includes(modified));
  const detail = metricsDashboard(data, { ...opts, detail: true, width: 36 });
  assert.ok(detail.includes(modified));
  assert.ok(detail.split('\n').every((line) => [...line].length <= 36));
  assert.match(metricsDashboard({ total: 0, failed: 0, sessions: [] }, opts), /Belum ada sesi/);
});

test('P-F --detail boleh dipadukan dengan pemilih sesi. JSON tetap memiliki skema yang sama', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilihan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'rahasia.jsonl');
  fs.writeFileSync(file, '{}');
  const run = (...args) => inspectSessions(root, {}, ['--transcript', file, ...args], async () => session);
  assert.equal(await run('--detail', '--json'), await run('--json'));
  assert.match(await run('--detail'), /konflik 1/);
  await assert.rejects(run('--detail', '--detail'), /Pakai metrics inspect/);
});

test('P-F growth membandingkan nilai asli, menandai metrik tanpa bukti dan menghormati filter', () => {
  const now = new Date(2026, 4, 15, 11);
  const events = [
    { type: 'usage', agent: 'scout', input_tokens: 25, cache_read_input_tokens: 50 },
    { type: 'activity', agent: 'scout', status: 'bash' },
    { type: 'activity', agent: 'main', status: 'write', category: 'metadata' },
  ].map((e) => ({ ...e, at: now.toISOString(), version: '2.11.0' }));
  const topics = [{ status: 'closed', closed: '2026-05-15', id: 'topik', dir: '/contoh' }];
  const input = (sections) => {
    const report = (offset) => summarize(topics, events, { days: 1, sections, now, offset });
    return { installed_version: '2.11.0', current: report(0), previous: report(1), quality: { retention_days: 30 }, enabled: true };
  };
  const view = growthDashboard(input([]), null, opts);
  assert.match(view, /Selesai +1 ↑ sebelumnya 0/);
  assert.match(view, /Token masuk +25 · sebelumnya —/);
  assert.match(view, /Cache baca \/ buat +50 \/ —/);
  assert.match(view, /metadata 1/);
  assert.match(view, /scout.*1\/2/);
  assert.doesNotMatch(view, /NaN|undefined|Infinity|\x1b/);
  const memory = growthDashboard(input(['memory']), undefined, opts);
  assert.match(memory, /Pencarian berhasil/);
  assert.doesNotMatch(memory, /TOPIK|DELEGASI|REVIEW|KNOWLEDGE/);
});
