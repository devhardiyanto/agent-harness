// Pola dari QA lapangan 2.16.1, dengan data sintetis: snapshot gagal dan riwayat yang transkripnya sudah tidak ada.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { growthDashboard } from '../kernel/.claude/hooks/dashboard-growth.mjs';
import { metricHash } from '../kernel/.claude/hooks/metrics-store.mjs';
import { here, hx, jr, project, sh, wr } from './helpers.mjs';

const script = path.join(here, '../scripts/qa-growth.mjs');
const uuid = (n) => `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;
const timestamp = new Date(Date.now() - 1000).toISOString();
const PRIVATE = /privat|rahasia-topik|0{5,}|call-/;

function setup(t) {
  const root = project({ v1: true });
  const home = path.join(path.dirname(root), 'config');
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => { delete process.env.CLAUDE_CONFIG_DIR; });
  const dir = path.join(home, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const store = path.join(root, '.claude/state/metrics');
  const line = (session, row) => JSON.stringify({ timestamp, sessionId: session, ...row }) + '\n';
  // Satu sesi dengan sejumlah panggilan agent.
  const talk = (n, calls, { from = n, type = 'nikola-be', fork } = {}) => {
    const session = uuid(n);
    const extra = fork ? { forkedFrom: { sessionId: uuid(fork), messageUuid: 'x' } } : {};
    const rows = Array.from({ length: calls }, (_, i) => line(session, { ...extra, type: 'assistant', message: { id: `m-${from}-${i}`, usage: { output_tokens: 1 },
      content: [{ type: 'tool_use', id: `call-${from}-${i}`, name: 'Agent', input: { subagent_type: typeof type === 'function' ? type(i) : type, prompt: 'privat' } }] } }));
    wr(dir, session + '.jsonl', rows.join(''));
    return path.join(dir, session + '.jsonl');
  };
  const failed = (n, at = timestamp) => {
    const file = `auto-${metricHash(uuid(n))}.jsonl`;
    wr(store, file, JSON.stringify({ at, status: 'failed', copied: false, children: [0, 0] }) + '\n');
    return file;
  };
  const sync = () => hx(root, 'metrics', 'sync');
  const growth = (...args) => { const r = hx(root, 'growth', '--json', ...args); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  const qa = (...args) => { const r = sh('node', [script, root, ...args], root); assert.doesNotMatch(r.stdout + r.stderr, PRIVATE); return r; };
  const snapshot = (n) => path.join(store, `auto-${metricHash(uuid(n))}.jsonl`);
  return { root, dir, store, line, talk, failed, sync, growth, qa, snapshot };
}

// T01 T02 T03 T06 T08 T12 T16
for (const [name, calls, historical, failures] of [['A', 165, 34, 7], ['B', 165, 44, 1], ['C', 91, 7, 11]]) {
  test(`U pola ${name}: ${failures} kegagalan dan ${historical} delegasi tanpa sumber menjadi peringatan, bukan FAIL`, (t) => {
    const { talk, failed, sync, growth, qa, store } = setup(t);
    talk(1, calls);
    const gone = talk(2, historical);
    sync();
    fs.rmSync(gone);
    for (let i = 0; i < failures; i++) failed(100 + i);
    const c = growth().auto_coverage;
    assert.deepEqual([c.failed, c.failed_available, c.failed_missing, c.failed_unknown, c.historical], [failures, 0, failures, 0, 1]);
    assert.deepEqual(growth().delegation_sources, { samples: calls + historical, available: calls, historical, unknown: 0 });
    const before = fs.readdirSync(store).sort().map((f) => [f, fs.readFileSync(path.join(store, f), 'utf8')]);
    const r = qa();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`PASS +${calls}/${calls} delegasi terverifikasi`));
    assert.match(r.stdout, new RegExp(`INFO +${historical} delegasi berasal dari riwayat tersimpan`));
    assert.match(r.stdout, new RegExp(`Total Growth +${calls + historical}\n`));
    assert.match(r.stdout, new RegExp(`WARN +${failures} sesi gagal tanpa transkrip`));
    assert.match(r.stdout, /PASS +sync kedua tidak mengubah angka/);
    assert.match(r.stdout, /Hasil · PASS WITH WARNINGS/);
    assert.doesNotMatch(r.stdout, /FAIL /);
    assert.deepEqual(fs.readdirSync(store).sort().map((f) => [f, fs.readFileSync(path.join(store, f), 'utf8')]), before);
  });
}

// T04 T05 T15
test('U kegagalan dengan sumber tetap FAIL, dan inventaris yang tidak terbaca bukan inventaris kosong', (t) => {
  const { root, dir, talk, sync, growth, qa } = setup(t);
  talk(1, 2);
  wr(dir, uuid(3) + '.jsonl', 'bukan json\n');
  sync();
  const c = growth().auto_coverage;
  assert.deepEqual([c.failed, c.failed_available, c.failed_missing], [1, 1, 0]);
  const r = qa();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL +1 sesi gagal walau transkripnya tersedia/);
  assert.match(r.stdout, /Hasil · FAIL/);
  const text = hx(root, 'growth').stdout;
  assert.match(text, /transkrip tersedia 1 · tanpa transkrip 0/i);
  assert.match(text, /Jalankan metrics sync untuk mencoba lagi/);
  // Satu-satunya sesi yang tersedia gagal: QA tetap menjelaskan sebabnya sampai selesai.
  fs.renameSync(path.join(dir, uuid(1) + '.jsonl'), path.join(root, 'simpan'));
  const store = path.join(root, '.claude/state/metrics');
  fs.renameSync(store, store + '-simpan');
  const only = qa();
  assert.equal(only.status, 1);
  assert.match(only.stdout, /FAIL +metrics sync/);
  assert.match(only.stdout, /FAIL +1 sesi gagal walau transkripnya tersedia/);
  fs.renameSync(store + '-simpan', store);
  // Direktori yang tidak bisa dibaca atau hilang bersama induknya.
  fs.renameSync(dir, dir + '-lain');
  fs.writeFileSync(dir, '');
  for (const step of [() => {}, () => fs.rmSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true })]) {
    step();
    const lost = growth();
    assert.deepEqual([lost.auto_coverage.failed_available, lost.auto_coverage.failed_missing, lost.auto_coverage.failed_unknown], [0, 0, 1]);
    assert.deepEqual(lost.delegation_sources, { samples: 2, available: 0, historical: 0, unknown: 2 });
  }
  // Folder bertaut bukan inventaris yang dapat dipastikan.
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.symlinkSync(root, dir, 'junction');
  assert.equal(growth().auto_coverage.failed_unknown, 1);
  for (const metrics of [{ auto_import: false }, { enabled: false }]) {
    const cfg = jr(root, 'harness.config.json');
    wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, ...metrics } }));
    assert.equal(growth().auto_coverage.enabled, false);
    const skipped = qa();
    assert.equal(skipped.status, 0);
    assert.match(skipped.stdout, /WARN +impor otomatis nonaktif/);
  }
});

test('U sesi gagal tetap terhitung bila induknya lewat retensi tetapi isi atau agent-nya belum', (t) => {
  const { root, dir, line, talk, sync, qa, snapshot } = setup(t);
  const cfg = jr(root, 'harness.config.json');
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: 7 } }));
  talk(1, 1);
  const old = new Date(Date.now() - 20 * 86400000);
  const broken = path.join(dir, uuid(3) + '.jsonl');
  fs.writeFileSync(broken, 'bukan json\n');
  fs.utimesSync(broken, old, old);
  wr(dir, uuid(3) + '/subagents/agent-a1.jsonl', line(uuid(3), { type: 'system' }));
  assert.match(sync().stdout, /gagal 1/);
  assert.match(qa().stdout, /FAIL +1 sesi gagal walau transkripnya tersedia/);
  // Tanpa transkrip, tetapi aktivitas yang tersimpan masih dalam retensi.
  fs.rmSync(broken);
  fs.rmSync(path.join(dir, uuid(3)), { recursive: true });
  const [head, ...rows] = fs.readFileSync(snapshot(1), 'utf8').trimEnd().split('\n');
  const events = rows.map((row) => JSON.stringify({ ...JSON.parse(row), session: metricHash(uuid(3)) }));
  fs.writeFileSync(snapshot(3), [JSON.stringify({ ...JSON.parse(head), at: old.toISOString(), status: 'failed', parent: undefined, children: [0, 0] }), ...events].join('\n') + '\n');
  assert.match(qa().stdout, /WARN +1 sesi gagal tanpa transkrip/);
});

// T07
test('U rekonsiliasi mencocokkan identitas panggilan, bukan jumlahnya', (t) => {
  const { talk, sync, qa, snapshot } = setup(t);
  talk(1, 5);
  sync();
  const original = fs.readFileSync(snapshot(1), 'utf8');
  const rows = original.trimEnd().split('\n');
  const at = rows.findIndex((row) => row.includes('"type":"link"'));
  const other = { ...JSON.parse(rows[at]), id: metricHash('lain'), origin: metricHash('lain') };
  const cases = [
    [rows.toSpliced(at, 1), /FAIL +4\/5 delegasi terverifikasi · hilang 1 · tanpa bukti 0/],
    [[...rows, JSON.stringify(other)], /FAIL +5\/5 delegasi terverifikasi · hilang 0 · tanpa bukti 1/],
    [rows.with(at, JSON.stringify(other)), /FAIL +4\/5 delegasi terverifikasi · hilang 1 · tanpa bukti 1/],
  ];
  for (const [changed, expected] of cases) {
    fs.writeFileSync(snapshot(1), changed.join('\n') + '\n');
    const r = qa();
    assert.equal(r.status, 1);
    assert.match(r.stdout, expected);
  }
  fs.writeFileSync(snapshot(1), original);
  assert.equal(qa().status, 0);
});

test('U transkrip yang tidak dapat dibuka dihitung, dan sisanya tetap dicocokkan', async (t) => {
  const { root, dir, talk, sync } = setup(t);
  const file = talk(1, 2);
  sync();
  const { reconcile } = await import('../scripts/qa-reconcile.mjs');
  const r = await reconcile(root, [{ file }, { file: path.join(dir, uuid(8) + '.jsonl') }], 90);
  assert.deepEqual([r.unreadable, r.calls, r.verified, r.missing, r.extra], [1, 2, 2, 0, 0]);
});

test('U sesi yang gagal tetap terlihat dan dicoba ulang walau pernah diimpor manual', (t) => {
  const { root, talk, sync, growth, qa } = setup(t);
  const topic = '2026-01-01/rahasia-topik';
  wr(root, `docs/topics/${topic}/topic.md`, '# privat');
  talk(2, 1);
  const file = talk(1, 2);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(hx(root, 'metrics', topic, '--transcript', file, '--with-subagents').status, 0);
  fs.writeFileSync(file, 'bukan json\n');
  sync();
  assert.equal(growth().auto_coverage.failed_available, 1);
  assert.match(qa().stdout, /FAIL +1 sesi gagal walau transkripnya tersedia/);
  const { mtime } = fs.statSync(file);
  fs.writeFileSync(file, text);
  fs.utimesSync(file, mtime, mtime);
  assert.match(sync().stdout, /Diperiksa 1 sesi.*gagal 0/);
  assert.equal(growth().auto_coverage.manual, 1);
  assert.equal(growth().current.delegation.links.samples, 3);
});

// T09
test('U impor manual dan sesi cabang tidak mengacaukan rekonsiliasi', (t) => {
  const { root, talk, sync, qa } = setup(t);
  const topic = '2026-01-01/rahasia-topik';
  wr(root, `docs/topics/${topic}/topic.md`, '# privat');
  const origin = talk(1, 3);
  const plain = talk(4, 2);
  talk(2, 3, { from: 1, fork: 1 });
  sync();
  assert.equal(hx(root, 'metrics', topic, '--transcript', origin, '--with-subagents').status, 0);
  assert.match(qa().stdout, /PASS +5\/5 delegasi terverifikasi/);
  // Sesi asal hilang, tetapi salinannya di sesi cabang masih membuktikan panggilan yang sama.
  fs.rmSync(origin);
  const r = qa();
  assert.match(r.stdout, /PASS +5\/5 delegasi terverifikasi/);
  assert.match(r.stdout, /Hasil · PASS\n/);
  // Impor manual tanpa agent memang tidak memuat panggilan.
  assert.equal(hx(root, 'metrics', topic, '--transcript', plain).status, 0);
  const manual = qa();
  assert.equal(manual.status, 0, manual.stdout);
  assert.match(manual.stdout, /WARN +2 delegasi tidak tercatat karena sesinya diimpor manual/);
});

// T10
test('U panggilan memakai jenis identitas, bukan unknown', (t) => {
  const { root, talk, sync, growth } = setup(t);
  const types = ['nikola-be', 'backend', 'general-purpose', 'Explore', 'plugin-x:agent', 'nama-privat', undefined];
  talk(1, types.length, { type: (i) => types[i] });
  sync();
  const data = growth();
  const view = (current) => growthDashboard({ ...data, current }, null, { width: 96, color: false });
  const bars = [...view(data.current).matchAll(/([\p{L}-]+(?: [\p{L}]+)?) · panggilan .*?(\d+)\/7/gu)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(Object.fromEntries(bars), { 'nikola-be': 2, bawaan: 2, plugin: 1, 'tak dikenal': 1, 'tanpa identitas': 1 });
  assert.equal(bars.reduce((n, [, count]) => n + count, 0), 7);
  assert.match(hx(root, 'growth').stdout, /panggilan per peran.*bawaan 2/);
  const narrow = growthDashboard(data, null, { width: 36, color: false });
  assert.match(narrow, /SUMBER DELEGASI · 30 HARI/);
  assert.ok(narrow.split('\n').every((row) => [...row].length <= 36));
  // Catatan lama tanpa jenis identitas tetap unknown.
  const old = structuredClone(data.current);
  for (const a of old.delegation.by_agent) a.identities = Object.fromEntries(Object.keys(a.identities).map((k) => [k, 0]));
  assert.match(view(old), /unknown · panggilan .*5\/7/);
});

// T11 T14
test('U pemulihan induk saja dengan waktu mundur diproses oleh sync biasa', (t) => {
  const { dir, line, sync, growth, snapshot } = setup(t);
  const file = path.join(dir, uuid(1) + '.jsonl');
  const said = (id, n) => line(uuid(1), { type: 'assistant', message: { id, content: [], usage: { output_tokens: n } } });
  const at = (ms) => fs.utimesSync(file, new Date(Date.now() + ms), new Date(Date.now() + ms));
  const tokens = () => growth().current.delegation.output_tokens.total;
  const again = () => assert.match(sync().stdout, /Semua sesi/);
  wr(dir, uuid(1) + '.jsonl', said('a', 2));
  at(-600000);
  sync();
  // Snapshot 2.16.1 belum mencatat ukuran induk dan tidak perlu dihitung ulang karenanya.
  const [head, ...rows] = fs.readFileSync(snapshot(1), 'utf8').split('\n');
  const { parent, ...old } = JSON.parse(head);
  assert.ok(parent);
  const legacy = [JSON.stringify(old), ...rows].join('\n');
  fs.writeFileSync(snapshot(1), legacy);
  again();
  // Pemulihan pertama setelah update dari 2.16.1 juga terdeteksi.
  fs.appendFileSync(file, said('c', 4));
  at(-3600000);
  assert.match(sync().stdout, /Diperiksa 1 sesi/);
  assert.equal(tokens(), 6);
  again();
  fs.writeFileSync(file, said('a', 2));
  at(-300000);
  sync();
  fs.appendFileSync(file, said('b', 8));
  at(-7200000);
  assert.equal(growth().auto_coverage.unprocessed, 1);
  assert.match(sync().stdout, /Diperiksa 1 sesi/);
  assert.equal(tokens(), 10);
  again();
  // Metadata di ekor beberapa detik kemudian tidak dilaporkan sebagai sesi yang belum diperiksa. Sync memeriksanya sekali.
  fs.appendFileSync(file, line(uuid(1), { type: 'system' }));
  at(-7190000);
  assert.equal(growth().auto_coverage.unprocessed, 0);
  sync();
  again();
  fs.writeFileSync(file, said('a', 2));
  at(-7190000);
  assert.match(sync().stdout, /Diperiksa 1 sesi/);
  assert.equal(tokens(), 2);
  // Jam yang maju tidak membuat sesi diperiksa terus.
  at(86400000);
  sync();
  again();
});

// T13
test('U QA tanpa --keep memulihkan snapshot awal, dan tidak menimpa perubahan proses lain', async (t) => {
  const { talk, failed, qa, store } = setup(t);
  talk(1, 1);
  const file = path.join(store, failed(9, new Date(Date.now() - 200 * 86400000).toISOString()));
  const old = new Date(Date.now() - 200 * 86400000);
  fs.utimesSync(file, old, old);
  fs.chmodSync(file, 0o600);
  const content = fs.readFileSync(file, 'utf8');
  assert.equal(qa().status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), content);
  assert.equal(Math.round(fs.statSync(file).mtimeMs / 1000), Math.round(old / 1000));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readdirSync(store).length, 1);
  const { watchStore } = await import('../scripts/qa-store.mjs');
  // Izin awal ikut kembali walau berkasnya diganti sync.
  const active = path.join(store, failed(300));
  fs.chmodSync(active, 0o640);
  const [a, b] = [201, 202].map((n) => path.join(store, failed(n)));
  const initial = fs.readFileSync(b, 'utf8');
  const stuck = path.join(store, `auto-${metricHash('terhalang')}.jsonl`);
  const watch = watchStore(store);
  watch.step(() => {
    for (const target of [a, stuck]) fs.writeFileSync(target, 'uji');
    fs.rmSync(b);
    fs.rmSync(active);
    fs.writeFileSync(active, 'uji', { mode: 0o600 });
  });
  fs.writeFileSync(a, 'proses lain');
  // Satu berkas yang tidak dapat ditulis tidak menghentikan pemulihan sisanya.
  const unlink = fs.unlinkSync;
  fs.unlinkSync = (target) => { if (target === stuck) throw new Error(); return unlink(target); };
  try { assert.deepEqual(watch.restore(), { left: 1, failed: 1 }); } finally { fs.unlinkSync = unlink; }
  if (process.platform !== 'win32') assert.equal(fs.statSync(active).mode & 0o777, 0o640);
  assert.equal(fs.readFileSync(a, 'utf8'), 'proses lain');
  assert.equal(fs.readFileSync(b, 'utf8'), initial);
});

test('U perubahan proses lain di antara langkah menghentikan QA sebelum menulis lagi', async (t) => {
  const { talk, failed, sync, snapshot, store } = setup(t);
  const { watchStore } = await import('../scripts/qa-store.mjs');
  const other = path.join(store, failed(400));
  const before = fs.readFileSync(other, 'utf8');
  const changes = {
    isi: () => fs.writeFileSync(other, 'proses lain'),
    waktu: () => fs.utimesSync(other, new Date(), new Date(Date.now() - 5000)),
    hapus: () => fs.rmSync(other),
    buat: () => failed(401),
  };
  for (const [name, change] of Object.entries(changes)) {
    fs.writeFileSync(other, before);
    const watch = watchStore(store);
    const mine = path.join(store, failed(402));
    fs.rmSync(mine);
    watch.step(() => fs.writeFileSync(mine, 'uji'));
    change();
    const state = () => fs.readdirSync(store).filter((f) => !mine.endsWith(f)).map((f) => [f, fs.readFileSync(path.join(store, f), 'utf8'), fs.statSync(path.join(store, f)).mtimeMs]);
    const theirs = state();
    let ran = false;
    assert.throws(() => watch.step(() => { ran = true; }), /diubah proses lain/, name);
    assert.equal(ran, false, name);
    assert.deepEqual(watch.restore(), { left: 1, failed: 0 }, name);
    assert.deepEqual(state(), theirs, name);
    assert.equal(fs.existsSync(mine), false, name);
  }
  // Dua proses sync sungguhan: hasil proses lain tidak ditimpa langkah QA berikutnya.
  talk(1, 1);
  const watch = watchStore(store);
  watch.step(sync);
  const grow = (n) => { const file = talk(1, n); fs.utimesSync(file, new Date(), new Date(Date.now() + n * 120000)); };
  grow(2);
  sync();
  const theirs = fs.readFileSync(snapshot(1), 'utf8');
  assert.equal(theirs.match(/"type":"link"/g).length, 2);
  grow(3);
  assert.throws(() => watch.step(sync), /diubah proses lain/);
  assert.equal(watch.restore().left, 1);
  assert.equal(fs.readFileSync(snapshot(1), 'utf8'), theirs);
});

test('U QA berhenti sebagai FAIL bila snapshot diubah proses lain di tengah jalan', async (t) => {
  const { root, talk, store } = setup(t);
  talk(1, 1);
  // Preload meniru proses lain: mengubah snapshot saat QA membaca di luar langkah yang menulis.
  wr(root, 'lain.cjs', `const cp = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path');
    const run = cp.spawnSync; let seen = 0; const store = ${JSON.stringify(store)};
    cp.spawnSync = (...a) => { const result = run(...a);
      if (a[1]?.at(-1) === process.env.SAAT && ++seen === 2) { for (const f of fs.readdirSync(store)) fs.appendFileSync(path.join(store, f), '\\n'); }
      return result; };
    require('node:module').syncBuiltinESMExports();`);
  fs.mkdirSync(store, { recursive: true });
  wr(root, '.git/info/exclude', 'lain.cjs\n');
  const file = path.join(store, `auto-${metricHash(uuid(9))}.jsonl`);
  const content = JSON.stringify({ at: timestamp, status: 'failed', copied: false }) + '\n';
  // Pembacaan Growth setelah sync pertama, dan git status setelah langkah terakhir. --keep juga diperiksa.
  for (const [during, ...args] of [['--json'], ['--porcelain'], ['--porcelain', '--keep']]) {
    fs.rmSync(store, { recursive: true });
    wr(store, path.basename(file), content);
    process.env.SAAT = during;
    const r = sh('node', ['--require', path.join(root, 'lain.cjs'), script, root, ...args], root);
    delete process.env.SAAT;
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL +pemeriksaan dihentikan, snapshot diubah proses lain/);
    assert.match(r.stdout, /Hasil · FAIL/);
    assert.equal(fs.readFileSync(file, 'utf8'), content + '\n');
    assert.doesNotMatch(r.stdout + r.stderr, PRIVATE);
  }
});

test('U QA mengikuti retensi yang lebih pendek dari 30 hari', (t) => {
  const { root, dir, talk, qa } = setup(t);
  talk(1, 2);
  const cfg = jr(root, 'harness.config.json');
  for (const days of [1, 7, 14, 30, 90]) {
    wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: days } }));
    const r = qa();
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, new RegExp(`\n${Math.min(30, days)} hari terakhir`));
    assert.match(r.stdout, new RegExp(`Rekonsiliasi delegasi · ${days} hari`));
    assert.match(r.stdout, /PASS +2\/2 delegasi terverifikasi/);
  }
  // Retensi dihitung per 24 jam, jadi sesi rusak kemarin yang masih di dalamnya tidak boleh lolos.
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: 1 } }));
  const broken = path.join(dir, uuid(3) + '.jsonl');
  fs.writeFileSync(broken, 'bukan json\n');
  const yesterday = new Date(Date.now() - 23.5 * 3600000);
  fs.utimesSync(broken, yesterday, yesterday);
  assert.match(qa().stdout, /FAIL +1 sesi gagal walau transkripnya tersedia/);
});

test('U aktivitas yang ditambahkan dalam toleransi 60 detik diproses metrics sync', (t) => {
  const { talk, sync, growth, qa, snapshot } = setup(t);
  const start = Date.now() - 120000;
  const calls = () => growth().current.delegation.links.samples;
  const grow = (n, ms) => { const file = talk(1, n); fs.utimesSync(file, new Date(), new Date(start + ms)); };
  grow(1, 0);
  sync();
  grow(2, 10000);
  assert.match(sync().stdout, /Diperiksa 1 sesi/);
  assert.equal(calls(), 2);
  assert.match(sync().stdout, /Semua sesi/);
  assert.match(qa().stdout, /PASS +2\/2 delegasi terverifikasi/);
  // Snapshot 2.16.1 tidak mencatat ukuran, jadi selisih waktunya yang dipakai.
  const [head, ...rows] = fs.readFileSync(snapshot(1), 'utf8').split('\n');
  const { parent, ...old } = JSON.parse(head);
  assert.ok(parent);
  fs.writeFileSync(snapshot(1), [JSON.stringify(old), ...rows].join('\n'));
  assert.match(sync().stdout, /Semua sesi/);
  grow(3, 20000);
  sync();
  assert.equal(calls(), 3);
  assert.match(sync().stdout, /Semua sesi/);
});
