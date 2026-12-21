import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { readMetrics, recordMetric, recordMetrics, metricHash } from '../kernel/.claude/hooks/metrics-store.mjs';

const event = { id: 'id-rahasia', topic: 'topik-rahasia', type: 'edit', agent: 'main', source: 'manual', status: 'unknown' };
const now = new Date('2026-03-03T12:00:00.000Z');
const cfg = { harness_version: '2.9.0', metrics: { retention_days: 5 } };
function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'metrics-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, '.claude', 'state', 'metrics');
  return { root, dir, file: path.join(dir, '2026-03.jsonl') };
}

test('M-A menyimpan hanya angka, enum, versi, waktu dan sidik pengenal', (t) => {
  const { root, file } = project(t);
  const data = { ...event, task: 'tugas-rahasia', evidence: 'bukti-rahasia', session: 'sesi-rahasia', duration_ms: 0 };
  assert.equal(recordMetric(root, cfg, data, now), true);
  const text = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(text, /rahasia/);
  const row = JSON.parse(text);
  assert.equal(row.schema, 1);
  assert.equal(row.version, cfg.harness_version);
  for (const key of ['task', 'topic', 'session', 'evidence']) assert.equal(row[key], metricHash(data[key]));
  assert.equal(row.duration_ms, 0);
  assert.equal(row.at, now.toISOString());
  for (const invalid of [{ prompt: 'x' }, { agent: 'x' }, { type: 'x' }, { value: -1 }, { status: 2 }, { task: {} }, { source: 'x' }, { topic: '  ' }, { at: 'x' }]) {
    assert.equal(recordMetric(root, cfg, { ...event, ...invalid }, now), false);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), text);
});

test('M-A retensi melintasi bulan, impor acak, deduplikasi per topik dan baca tanpa mutasi', (t) => {
  const { root, dir } = project(t);
  const old = '2026-02-26T11:59:59.999Z';
  assert.ok(recordMetric(root, cfg, { ...event, id: 'lama' }, Date.parse(old)));
  const feb = path.join(dir, '2026-02.jsonl');
  const before = fs.readFileSync(feb, 'utf8');
  assert.deepEqual(readMetrics(root, cfg, now).events, []);
  assert.equal(fs.readFileSync(feb, 'utf8'), before);
  const start = '2026-02-26T12:00:00.000Z';
  const rows = [event, { ...event, at: start, id: 'batas' }, event, { ...event, topic: 'lain' }, { ...event, id: 'luput', at: old }];
  for (let i = 0; i < 2; i++) assert.ok(recordMetrics(root, cfg, rows, () => now));
  const records = readMetrics(root, cfg, now);
  assert.equal(records.events.length, 3);
  assert.equal(records.events[0].at, start);
  assert.equal(records.duplicates, 0);
  assert.equal(JSON.parse(fs.readFileSync(feb, 'utf8')).at, start);
  assert.ok(recordMetric(root, cfg, event, Date.parse('2026-03-13T00:00:00Z')));
  assert.ok(!fs.existsSync(feb));
});

test('M-A abaikan duplikat dan laporkan kerusakan tanpa membocorkan isi', (t) => {
  const { root, file } = project(t);
  assert.ok(recordMetric(root, cfg, event, now));
  const text = fs.readFileSync(file, 'utf8');
  fs.appendFileSync(file, text + 'rusak\n' + JSON.stringify({ ...JSON.parse(text), topic: 'mentah' }));
  const result = readMetrics(root, cfg, now);
  assert.equal(result.invalid, 2);
  assert.equal(result.duplicates, 1);
  assert.equal(result.events.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /rusak|mentah/);
  assert.ok(recordMetric(root, cfg, { ...event, id: 'lain' }, now));
  assert.equal(readMetrics(root, cfg, now).events.length, 2);
});

test('M-A pencatatan nonaktif atau jalur tak aman tak mengubah tujuan', (t) => {
  const { root, dir, file } = project(t);
  assert.equal(recordMetric(root, { metrics: { enabled: false } }, event), false);
  assert.equal(recordMetric(root, { configError: true }, event), false);
  assert.deepEqual(readMetrics(root, cfg), { events: [], duplicates: 0, invalid: 0 });
  assert.ok(!fs.existsSync(dir));
  const other = fs.mkdtempSync(path.join(root, 'other-'));
  const state = path.dirname(dir);
  fs.mkdirSync(state, { recursive: true });
  fs.symlinkSync(other, dir, 'junction');
  assert.equal(recordMetric(root, cfg, event, now), false);
  assert.deepEqual(fs.readdirSync(other), []);
  fs.unlinkSync(dir);
  fs.mkdirSync(dir);
  const target = path.join(other, 'note');
  fs.writeFileSync(target, 'asli');
  fs.linkSync(target, file);
  assert.equal(recordMetric(root, cfg, event, now), false);
  assert.equal(fs.readFileSync(target, 'utf8'), 'asli');
});

test('M-A penulis paralel berbagi berkas tanpa kehilangan atau menggandakan baris', async (t) => {
  const { root } = project(t);
  const url = new URL('../kernel/.claude/hooks/metrics-store.mjs', import.meta.url);
  const script = `
    import { recordMetric } from '${url.href}';
    const event = ${JSON.stringify(event)};
    for (const id of ['sama', process.argv[2]]) if (!recordMetric(process.argv[1], {}, { ...event, id })) process.exit(1);
  `;
  await Promise.all([1, 2, 3, 4].map((n) => promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, root, String(n)])));
  const data = readMetrics(root, {});
  assert.equal(data.invalid, 0);
  assert.equal(data.duplicates, 0);
  assert.equal(data.events.length, 5);
});

test('M-A kunci kosong kedaluwarsa dapat dipulihkan', (t) => {
  const { root, dir } = project(t);
  const lock = path.join(dir, '.writer');
  fs.mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(lock, old, old);
  assert.ok(recordMetric(root, cfg, event));
  assert.equal(readMetrics(root, cfg).events.length, 1);
});

test('penulis yang menunggu kunci mengenali ID yang sudah dicatat dengan waktu lebih baru', (t) => {
  const { root } = project(t);
  const before = Date.parse('2026-01-31T23:59:59.999Z');
  assert.ok(recordMetric(root, cfg, event, before + 1));
  assert.ok(recordMetric(root, cfg, event, before));
  const data = readMetrics(root, cfg, before + 2);
  assert.equal(data.duplicates, 0);
  assert.equal(data.events.length, 1);
});
