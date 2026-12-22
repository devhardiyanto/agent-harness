import assert from 'node:assert/strict';
import test from 'node:test';
import { growthDashboard } from '../kernel/.claude/hooks/dashboard-growth.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';
import { hx, project, wr } from './helpers.mjs';

const opts = { width: 96, color: false };
const coverage = { enabled: true, observed: 10, recorded: 4, ambiguous: 1, unlinked: 2, failed: 1, manual: 2 };
function view(auto_coverage, rows = [], options = opts) {
  const now = new Date(2026, 4, 15, 11);
  const events = rows.map((e) => ({ ...e, version: '2.12.0', at: now.toISOString() }));
  const current = summarize([], events, { days: 7, sections: [], now });
  return growthDashboard({ enabled: true, current, quality: { retention_days: 90 }, auto_coverage }, null, options);
}

test('S cakupan menghitung sesi teramati saja dan membedakan nonaktif dari sesi kosong', () => {
  const out = view(coverage);
  assert.match(out, /Sesi tercatat.*4\/10 +40%/);
  assert.match(out, /hanya menghitung sesi yang teramati lewat SessionEnd/);
  assert.match(out, /Ambigu 1 · tanpa topik 2 · impor manual 2 · gagal 1/);
  const empty = view({ enabled: true, observed: 0, recorded: 0 });
  assert.match(empty, /Belum ada sesi yang teramati/);
  assert.doesNotMatch(empty, /Sesi tercatat|0\/0|NaN|undefined/);
  assert.match(view({ enabled: false }), /Impor otomatis nonaktif/);
  const narrow = view(coverage, [], { ...opts, width: 36 });
  assert.ok(narrow.split('\n').every((line) => [...line].length <= 36));
});

test('S distribusi panggilan terpisah dari aktivitas dan durasi hanya memakai sampel terukur', () => {
  const out = view(coverage, [
    { type: 'link', agent: 'scout', status: 'matched' },
    { type: 'link', agent: 'lucia-rv', status: 'missing' },
    { type: 'task', agent: 'scout', status: 'completed', duration_ms: 10 },
    { type: 'task', agent: 'lucia-rv', status: 'failed' },
    { type: 'usage', agent: 'scout', output_tokens: 40, cache_creation_input_tokens: 21 },
  ]);
  assert.match(out, /scout · panggilan.*1\/2 +50%/);
  assert.match(out, /lucia-rv · panggilan.*1\/2 +50%/);
  assert.match(out, /Rata-rata per sampel +10 ms/);
  assert.match(out, /Token keluar +40/);
  assert.match(out, /Cache baca \/ buat +— \/ 21/);
  assert.doesNotMatch(out, /lucia · review/);
});

test('S tanggal kosong dan tidak valid tetap di luar kedua periode. Filter tidak memuat cakupan global', () => {
  const root = project({ v1: true });
  const dir = 'docs/topics/2025-01-02/';
  wr(root, dir + 'contoh-privat/topic.md', '---\nstatus: closed\n---\n');
  wr(root, dir + 'arsip/topic.md', '---\nstatus: closed\nclosed: 2026-02-31\n---\n');
  wr(root, dir + 'aktif/topic.md', '---\nstatus: open\n---\n');
  const run = (...args) => {
    const result = hx(root, 'growth', ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /contoh-privat|2026-02-31/);
    return result.stdout;
  };
  const r = JSON.parse(run('--compare', '--json'));
  assert.equal(r.auto_coverage.observed, 0);
  for (const period of [r.current, r.previous]) {
    assert.equal(period.topics.closed, 0);
    assert.equal(period.topics.undated_all, 2);
    assert.deepEqual(period.topics.closed_date_issues, { missing: 1, invalid: 1 });
  }
  const out = run('--compare');
  assert.match(out, /Belum ada sesi yang teramati/);
  assert.equal(out.match(/Kosong 1 · tidak valid 1/g)?.length, 1);
  assert.match(out, /Periksa closed di topic.md/);
  assert.equal(JSON.parse(run('--json', '--memory')).auto_coverage, undefined);
  assert.equal(JSON.parse(run('--json', '--agent', 'scout')).auto_coverage, undefined);
});
