import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { metricHash, readMetrics, recordSession } from '../kernel/.claude/hooks/metrics-store.mjs';
import { hook, hx, project, wr, jr } from './helpers.mjs';

const sessionId = '12345678-0000-0000-0000-000000000001';
const topic = '2026-01-01/contoh-rahasia';
const timestamp = new Date(Date.now() - 10000).toISOString();
const line = (row) => JSON.stringify({ timestamp, sessionId, ...row }) + '\n';
const use = (id, name, input) => line({ type: 'assistant', message: { id, content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, toolUseResult) => line({ type: 'user', toolUseResult, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'privat' }] } });
const proof = use('r', 'Read', { file_path: 'docs/topics/' + topic + '/topic.md' }) + result('r');
const launch = use('t', 'Agent', { subagent_type: 'lucia-rv', prompt: 'privat' }) + result('t', { agentId: 'a123', status: 'async_launched' });
const notice = line({ type: 'queue-operation', operation: 'enqueue',
  content: '<task-notification><task-id>a123</task-id><tool-use-id>t</tool-use-id><status>completed</status><usage><duration_ms>45</duration_ms></usage></task-notification>' });
function setup(t) {
  const root = project({ v1: true });
  const home = path.join(root, 'config');
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => fs.rmSync(path.dirname(root), { recursive: true, force: true }));
  const dir = path.join(home, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  const file = path.join(dir, sessionId + '.jsonl');
  const store = path.join(root, '.claude/state/metrics');
  wr(root, 'docs/topics/' + topic + '/topic.md', '# privat');
  const end = (extra = {}) => {
    const h = hook(root, 'metrics-auto.mjs', { hook_event_name: 'SessionEnd', session_id: sessionId, transcript_path: file, ...extra });
    assert.equal(h.status, 0, h.stderr);
    assert.equal(h.stdout + h.stderr, '');
  };
  const growth = () => {
    const g = hx(root, 'growth', '--days', '30', '--compare', '--json');
    assert.equal(g.status, 0, g.stderr);
    assert.doesNotMatch(g.stdout, /privat|contoh-rahasia|12345678-/);
    return JSON.parse(g.stdout);
  };
  const write = (text) => wr(dir, sessionId + '.jsonl', text);
  return { root, store, dir, file, end, growth, write };
}

test('S: SessionEnd, resume, anak terlambat, impor manual dan penarikan atribusi otomatis', (t) => {
  const { root, dir, store, file, end, growth, write } = setup(t);
  write(proof + launch);
  assert.equal(growth().auto_coverage.unprocessed, 1);
  end();
  assert.equal(growth().current.delegation.launches.pending, 1);
  wr(dir, sessionId + '/subagents/agent-a123.jsonl', line({ type: 'assistant', agentId: 'a123', message: {
    id: 'jawab', content: [], usage: { input_tokens: 4, output_tokens: 32, cache_read_input_tokens: 7, cache_creation_input_tokens: 2 },
  } }));
  fs.appendFileSync(file, notice);
  end();
  const before = growth();
  const d = before.current.delegation;
  assert.equal(d.tasks.completed, 1);
  assert.equal(d.duration_ms.total, 45);
  assert.equal(d.links.matched, 1);
  assert.equal(d.output_tokens.total, 32);
  assert.equal(d.cache_read_input_tokens.total, 7);
  assert.equal(before.auto_coverage.recorded, 1);
  const snapshot = path.join(store, fs.readdirSync(store)[0]);
  assert.doesNotMatch(fs.readFileSync(snapshot, 'utf8'), /privat|contoh-rahasia|12345678-|a123"|"jawab"/);
  const modified = fs.statSync(snapshot).mtimeMs;
  end();
  assert.equal(fs.statSync(snapshot).mtimeMs, modified);
  const ambiguous = use('other', 'Read', { file_path: 'docs/topics/2026-01-02/lain/plan.md' });
  fs.appendFileSync(file, ambiguous);
  end();
  // Tetap masuk total project satu kali, tanpa menyumbang ke topik mana pun.
  assert.equal(growth().auto_coverage.ambiguous, 1);
  const total = growth().current.delegation;
  for (const key of ['tasks', 'links', 'input_tokens', 'output_tokens', 'duration_ms']) assert.deepEqual(total[key], d[key]);
  const stored = fs.readFileSync(snapshot, 'utf8');
  assert.ok(!stored.includes(metricHash(topic)));
  write(proof + launch + notice);
  end();
  for (let i = 0; i < 2; i++) {
    assert.equal(hx(root, 'metrics', topic, '--transcript', file, '--with-subagents').status, 0);
    const after = growth();
    assert.equal(after.quality.duplicates, 0);
    assert.deepEqual(after.current.delegation, d);
  }
  fs.appendFileSync(file, ambiguous);
  end();
  assert.equal(growth().auto_coverage.manual, 1);
  assert.deepEqual(growth().current.delegation, d);
});

test('S: sesi tanpa bukti, rusak, lintas root dan nonaktif tidak memasukkan metrik', (t) => {
  const { root, store, file, end, growth, write } = setup(t);
  const cfg = jr(root, 'harness.config.json');
  write(proof + launch);
  for (const flag of ['auto_import', 'enabled']) {
    wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { [flag]: false } }));
    end();
    assert.equal(fs.existsSync(store), false);
  }
  wr(root, 'harness.config.json', JSON.stringify(cfg));
  end({ transcript_path: path.join(root, 'lain.jsonl') });
  assert.equal(growth().auto_coverage.failed, 1);
  write(launch);
  end();
  assert.equal(growth().auto_coverage.unlinked, 1);
  assert.equal(growth().current.delegation.launches.pending, 1);
  fs.appendFileSync(file, proof + 'rusak\n');
  end();
  const report = growth();
  // Satu baris rusak tidak membuang seluruh sesi, tetapi topiknya tidak lagi pasti.
  assert.equal(report.auto_coverage.unlinked, 1);
  assert.equal(report.current.delegation.launches.pending, 1);
  // Pesan tanpa ID hanya tidak dihitung sebagai pesan.
  write(proof + launch + line({ type: 'user', message: { content: 'tanpa id' } }));
  end();
  assert.equal(growth().auto_coverage.recorded, 1);
});

const old = (file, ms) => fs.utimesSync(file, new Date(Date.now() - ms), new Date(Date.now() - ms));

test('S: sesi yang ditutup paksa disusulkan oleh SessionEnd berikutnya atau metrics sync', (t) => {
  const { root, dir, file, end, growth, write } = setup(t);
  const other = '12345678-0000-0000-0000-000000000002';
  const lost = path.join(dir, other + '.jsonl');
  write(proof + launch);
  // Sesi terpisah punya ID alat sendiri. ID yang sama berarti salinan.
  wr(dir, other + '.jsonl', (proof + launch + notice).replaceAll(sessionId, other)
    .replaceAll('"t"', '"t2"').replaceAll('>t<', '>t2<').replaceAll('"r"', '"r2"'));
  // Sesi paralel yang masih aktif tidak disentuh hook.
  end();
  assert.equal(growth().auto_coverage.observed, 1);
  old(lost, 3600000);
  end();
  assert.equal(growth().auto_coverage.recorded, 2);
  assert.equal(growth().auto_coverage.unprocessed, 0);
  assert.equal(growth().current.delegation.tasks.completed, 1);
  // Metadata yang ditambahkan jauh setelah pemeriksaan membuat sesi diperiksa ulang tanpa menggandakan angka.
  old(file, 7200000);
  old(lost, 7200000);
  fs.rmSync(path.join(root, '.claude/state/metrics'), { recursive: true });
  assert.equal(growth().auto_coverage.unprocessed, 2);
  const sync = hx(root, 'metrics', 'sync');
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stdout, /Diperiksa 2 sesi · satu topik 2 · ambigu 0 · tanpa topik 0 · gagal 0/);
  const before = growth().current;
  fs.appendFileSync(file, line({ type: 'pr-link' }));
  assert.equal(growth().auto_coverage.unprocessed, 1);
  end();
  assert.equal(growth().auto_coverage.unprocessed, 0);
  assert.deepEqual(growth().current, before);
  assert.match(hx(root, 'metrics', 'sync').stdout, /Semua sesi dalam retensi sudah diperiksa/);
});

test('S: impor manual sesi yang sama ke topik kedua ditolak agar tidak dihitung dua kali', (t) => {
  const { root, file, growth, write } = setup(t);
  wr(root, 'docs/topics/2026-01-02/lain/topic.md', '# lain');
  write(proof + launch + notice);
  const load = (id) => hx(root, 'metrics', id, '--transcript', file, '--with-subagents');
  assert.equal(load(topic).status, 0);
  const before = growth().current;
  const second = load('2026-01-02/lain');
  assert.notEqual(second.status, 0);
  assert.match(second.stderr + second.stdout, /sudah diimpor manual ke topik lain/);
  assert.deepEqual(growth().current, before);
  assert.equal(load(topic).status, 0);
});

test('S: percakapan yang disalin ke sesi cabang dihitung sekali dan sesi asal yang dipakai', (t) => {
  const { root, dir, file, growth, write } = setup(t);
  const fork = '02345678-0000-0000-0000-000000000003';
  const edit = use('e', 'Edit', { file_path: 'source-code/api/a.js' }) + result('e');
  const said = line({ type: 'user', uuid: 'u1', message: { content: 'privat' } });
  const usage = line({ type: 'assistant', message: { id: 'm1', content: [], usage: { output_tokens: 10 } } });
  write(proof + launch + notice + edit + said + usage);
  const agent = (id) => line({ type: 'assistant', agentId: 'a123', message: { id: 'jawab' + id, content: [], usage: { output_tokens: 32 } } });
  wr(dir, sessionId + '/subagents/agent-a123.jsonl', agent(''));
  const copy = (text) => text.trimEnd().split('\n').map((row) => {
    const { uuid, ...rest } = JSON.parse(row);
    return JSON.stringify({ ...rest, uuid: 'salin-' + uuid, sessionId: fork, forkedFrom: { sessionId, messageUuid: uuid } }) + '\n';
  }).join('');
  const added = line({ type: 'assistant', message: { id: 'm2', content: [], usage: { output_tokens: 5 } } }).replaceAll(sessionId, fork);
  wr(dir, fork + '.jsonl', copy(proof + launch + notice + edit + said + usage) + added);
  wr(dir, fork + '/subagents/agent-a123.jsonl', agent(''));
  // Berkas cabang lebih lama pun tidak boleh mengalahkan sesi asal.
  old(path.join(dir, fork + '.jsonl'), 7200000);
  old(file, 3600000);
  assert.match(hx(root, 'metrics', 'sync').stdout, /Diperiksa 2 sesi/);
  const { delegation: d } = growth().current;
  assert.equal(d.links.samples, 1);
  assert.equal(d.links.matched, 1);
  assert.equal(d.tasks.completed, 1);
  assert.equal(d.edits.samples, 1);
  assert.equal(d.output_tokens.total, 10 + 32 + 5);
  assert.equal(growth().auto_coverage.observed, 2);
});

test('S: impor manual sesi asal dan cabang dihitung sekali, apa pun urutannya', (t) => {
  for (const auto of [true, false]) for (const reverse of [false, true]) {
    const { root, dir, file, growth, write } = setup(t);
    const fork = '02345678-0000-0000-0000-000000000003';
    if (!auto) { const cfg = jr(root, 'harness.config.json'); wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, auto_import: false } })); }
    const usage = (id, n) => line({ type: 'assistant', message: { id, content: [], usage: { output_tokens: n } } });
    write(proof + launch + notice + usage('m1', 10));
    const copied = (proof + launch + notice + usage('m1', 10)).trimEnd().split('\n').map((row) => JSON.stringify({ ...JSON.parse(row), sessionId: fork, forkedFrom: { sessionId, messageUuid: 'x' } }) + '\n').join('');
    wr(dir, fork + '.jsonl', copied + usage('m2', 5).replaceAll(sessionId, fork));
    if (auto) hx(root, 'metrics', 'sync');
    const files = [file, path.join(dir, fork + '.jsonl')];
    if (reverse) files.reverse();
    for (const source of [...files, files[0]]) assert.equal(hx(root, 'metrics', topic, '--transcript', source, '--with-subagents').status, 0);
    const { delegation: d } = growth().current;
    assert.deepEqual([d.tasks.completed, d.links.samples, d.output_tokens.total], [1, 1, 15], `auto ${auto} terbalik ${reverse}`);
    const store = path.join(root, '.claude/state/metrics');
    const manual = fs.readdirSync(store).filter((f) => /^\d{4}-/.test(f)).map((f) => fs.readFileSync(path.join(store, f), 'utf8')).join('');
    assert.equal(manual.match(/"type":"task"/g).length, 2, 'bukti manual tidak dihapus');
  }
});

test('S: transkrip anak yang menyusul diproses ulang walau induk tidak berubah', (t) => {
  const { root, dir, file, growth, write } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync').stdout;
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  const reply = (id, n) => line({ type: 'assistant', agentId: 'a123', message: { id, content: [], usage: { output_tokens: n } } });
  write(proof + launch + notice);
  old(file, 3600000);
  sync();
  assert.equal(growth().current.delegation.links.missing, 1);
  wr(path.dirname(child), path.basename(child), reply('j1', 32));
  old(child, 3590000);
  assert.equal(growth().auto_coverage.unprocessed, 1);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.deepEqual([growth().current.delegation.links.matched, growth().current.delegation.output_tokens.total], [1, 32]);
  assert.match(sync(), /Semua sesi/);
  // Bertambah beberapa detik kemudian, dan induk ikut berubah di dalam toleransi.
  fs.appendFileSync(child, reply('j2', 8));
  old(child, 3585000);
  old(file, 3585000);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.equal(growth().current.delegation.output_tokens.total, 40);
  assert.match(sync(), /Semua sesi/);
  // Anak yang lebih baru tidak memperpanjang toleransi untuk induk.
  old(child, 3400000);
  sync();
  fs.appendFileSync(file, line({ type: 'assistant', message: { id: 'akhir', content: [], usage: { output_tokens: 2 } } }));
  old(file, 3370000);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.equal(growth().current.delegation.output_tokens.total, 42);
  // Bertambah tanpa mengubah waktu berkas. Anak yang dihapus tidak menarik angka yang sudah tercatat.
  const { atime, mtime } = fs.statSync(child);
  fs.appendFileSync(child, reply('j3', 8));
  fs.utimesSync(child, atime, mtime);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.equal(growth().current.delegation.output_tokens.total, 50);
  fs.rmSync(child);
  assert.match(sync(), /Semua sesi/);
  // Induk sudah lewat retensi, anaknya belum.
  const cfg = jr(root, 'harness.config.json');
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: 1 } }));
  wr(path.dirname(child), path.basename(child), reply('j4', 7));
  old(file, 2 * 86400000);
  fs.rmSync(path.join(root, '.claude/state/metrics'), { recursive: true });
  assert.match(sync(), /Status: lengkap/);
  assert.match(sync(), /Semua sesi/);
});

test('S: mengubah retensi menghitung ulang, dan status sync membedakan sebagian dari gagal', (t) => {
  const { root, dir, file, write } = setup(t);
  const cfg = jr(root, 'harness.config.json');
  const keep = (days) => wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: days } }));
  const sync = () => hx(root, 'metrics', 'sync');
  const tokens = (days) => JSON.parse(hx(root, 'growth', '--days', String(days), '--json').stdout).current.delegation.output_tokens.total;
  const usage = (id, n, ago) => JSON.stringify({ timestamp: new Date(Date.now() - ago * 86400000 - 10000).toISOString(), sessionId, type: 'assistant', message: { id, content: [], usage: { output_tokens: n } } }) + '\n';
  keep(7);
  write(usage('lama', 50, 10) + proof + usage('baru', 3, 0));
  old(file, 300000);
  sync();
  assert.equal(tokens(7), 3);
  keep(90);
  assert.match(sync().stdout, /Diperiksa 1 sesi.*lengkap/s);
  assert.equal(tokens(30), 53);
  assert.match(sync().stdout, /Semua sesi/);
  keep(7);
  assert.equal(tokens(7), 3);
  sync();
  assert.equal(tokens(7), 3);
  // Berkas bertaut keras tidak dibaca, jadi sesi itu selalu gagal. Sesi lain yang terbaca membuatnya sebagian, juga di sync berikutnya.
  const rusak = '0badc0de-0000-0000-0000-000000000009';
  wr(dir, rusak + '.jsonl', proof);
  fs.linkSync(path.join(dir, rusak + '.jsonl'), path.join(root, 'tautan'));
  for (let i = 0; i < 2; i++) {
    const partial = sync();
    assert.equal(partial.status, 0);
    assert.match(partial.stdout, /Status: sebagian.*0badc0de/s);
  }
  fs.rmSync(path.join(root, '.claude/state/metrics'), { recursive: true });
  fs.rmSync(file);
  const failed = sync();
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /Status: gagal.*0badc0de/s);
});

test('S: transkrip yang seluruhnya rusak gagal, yang rusak sebagian tetap menyumbang aktivitas', (t) => {
  const { root, write, growth } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync');
  const usage = line({ type: 'assistant', message: { id: 'm1', content: [], usage: { output_tokens: 10 } } });
  const check = (text) => { fs.rmSync(path.join(root, '.claude/state/metrics'), { recursive: true, force: true }); write(text); return sync(); };
  const broken = check('bukan json\n{"type":"user"\n');
  assert.match(broken.stdout, /tanpa topik 0 · gagal 1\nStatus: gagal/);
  assert.equal(broken.status, 1);
  for (const text of ['', '\n', line({ type: 'system' }), usage]) {
    const r = check(text);
    assert.match(r.stdout, /tanpa topik 1 · gagal 0\nStatus: lengkap/, JSON.stringify(text));
    assert.equal(r.status, 0);
  }
  assert.match(check('bukan json\n' + proof + usage).stdout, /gagal 0\nStatus: lengkap/);
  assert.equal(growth().current.delegation.output_tokens.total, 10);
});

test('S: sesi yang sempat gagal dibaca pulih walau waktu berkasnya lama', (t) => {
  const { root, file, write } = setup(t);
  write(proof);
  old(file, 3600000);
  const link = path.join(root, 'tautan');
  fs.linkSync(file, link);
  assert.equal(hx(root, 'metrics', 'sync').status, 1);
  fs.rmSync(link);
  assert.match(hx(root, 'metrics', 'sync').stdout, /gagal 0\nStatus: lengkap/);
  assert.match(hx(root, 'metrics', 'sync').stdout, /Semua sesi/);
});

test('S: isi di luar retensi bukan kegagalan, dan jam anak yang maju tidak menghilangkan sesi', (t) => {
  const { root, dir, write, growth } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync').stdout;
  const usage = line({ type: 'assistant', message: { id: 'm1', content: [], usage: { output_tokens: 10 } } });
  write((proof + usage).replaceAll(timestamp, new Date(Date.now() - 200 * 86400000).toISOString()));
  assert.match(sync(), /tanpa topik 1 · gagal 0\nStatus: lengkap/);
  assert.match(sync(), /Semua sesi/);
  fs.rmSync(path.join(root, '.claude/state/metrics'), { recursive: true });
  write(proof + launch + notice + usage);
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  wr(path.dirname(child), path.basename(child), line({ type: 'assistant', agentId: 'a123', message: { id: 'j', content: [], usage: { output_tokens: 32 } } }));
  old(child, -3600000);
  assert.match(sync(), /Status: lengkap/);
  assert.equal(growth().current.delegation.output_tokens.total, 42);
});

test('S: aktivitas agent tetap tercatat setelah transkripnya dihapus, mengikuti topik dan retensi', (t) => {
  const { root, dir, store, file, growth, write } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync').stdout;
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  const reply = (id, n, at = timestamp) => line({ timestamp: at, type: 'assistant', agentId: 'a123', message: { id, content: [], usage: { output_tokens: n } } });
  const said = (id, n) => line({ type: 'assistant', message: { id, content: [], usage: { output_tokens: n } } });
  const hasil = () => { const d = growth().current.delegation; return [d.output_tokens.total, d.links.matched, d.links.samples, d.tasks.completed]; };
  const isi = () => fs.readFileSync(path.join(store, fs.readdirSync(store).find((f) => f.startsWith('auto-'))), 'utf8');
  const lama = new Date(Date.now() - 5 * 86400000).toISOString();
  write(proof + launch + notice);
  old(file, 900000);
  wr(path.dirname(child), path.basename(child), reply('j0', 100, lama) + reply('j1', 32));
  sync();
  fs.appendFileSync(child, reply('j2', 8));
  sync();
  assert.deepEqual(hasil(), [140, 1, 1, 1]);
  fs.rmSync(path.dirname(child), { recursive: true });
  assert.match(sync(), /Semua sesi/);
  fs.appendFileSync(file, said('m1', 2));
  old(file, 700000);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.deepEqual(hasil(), [142, 1, 1, 1]);
  // Impor manual dan pengulangan tidak menggandakan.
  hx(root, 'metrics', topic, '--transcript', file, '--with-subagents');
  assert.deepEqual(hasil(), [142, 1, 1, 1]);
  fs.rmSync(path.join(store, fs.readdirSync(store).find((f) => /^\d{4}-/.test(f))));
  // Transkrip yang kembali tidak dihitung dua kali.
  wr(path.dirname(child), path.basename(child), reply('j0', 100, lama) + reply('j1', 32) + reply('j2', 8));
  sync();
  assert.deepEqual(hasil(), [142, 1, 1, 1]);
  fs.rmSync(child);
  // Retensi lebih pendek membuang yang kedaluwarsa.
  const cfg = jr(root, 'harness.config.json');
  const keep = (days) => wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: days } }));
  keep(3);
  sync();
  assert.equal(JSON.parse(hx(root, 'growth', '--days', '3', '--json').stdout).current.delegation.output_tokens.total, 42);
  assert.ok(!isi().includes('"output_tokens":100'));
  keep(cfg.metrics.retention_days);
  // Sesi yang menjadi ambigu menarik seluruh atribusi topiknya, termasuk dari agent yang hilang.
  fs.appendFileSync(file, use('other', 'Read', { file_path: 'docs/topics/2026-01-02/lain/plan.md' }));
  old(file, 500000);
  sync();
  assert.equal(growth().auto_coverage.ambiguous, 1);
  assert.equal(growth().current.delegation.output_tokens.total, 42);
  assert.ok(!isi().includes(metricHash(topic)));
  // Panggilannya hilang dari induk: aktivitasnya ikut ditarik.
  write(proof + said('m1', 2));
  old(file, 300000);
  sync();
  assert.equal(growth().current.delegation.output_tokens.total, 2);
});

test('S: riwayat agent yang hilang tetap dihitung walau induknya sudah lewat retensi', (t) => {
  const { root, dir, store, file, write } = setup(t);
  const cfg = jr(root, 'harness.config.json');
  const lalu = new Date(Date.now() - 2 * 86400000).toISOString();
  const usage = line({ type: 'assistant', message: { id: 'm-lama', content: [], usage: { output_tokens: 500 } } });
  write((proof + launch + notice + usage).replaceAll(timestamp, lalu));
  old(file, 2 * 86400000);
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  wr(path.dirname(child), path.basename(child), line({ type: 'assistant', agentId: 'a123', message: { id: 'j', content: [], usage: { output_tokens: 32 } } }));
  const step = (days, period = 1) => {
    wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: days } }));
    hx(root, 'metrics', 'sync');
    return JSON.parse(hx(root, 'growth', '--days', String(period), '--json').stdout).current.delegation.output_tokens.total;
  };
  const totals = [step(7)];
  fs.rmSync(child);
  assert.deepEqual([...totals, step(3), step(1), step(3)], [32, 32, 32, 32]);
  assert.equal(step(3, 3), 532);
  // Snapshot gagal tetap tidak menyumbang, walau memuat aktivitas dalam retensi.
  const snapshot = path.join(store, fs.readdirSync(store)[0]);
  const [head, ...rows] = fs.readFileSync(snapshot, 'utf8').split('\n');
  fs.linkSync(file, path.join(root, 'tautan'));
  fs.writeFileSync(snapshot, [JSON.stringify({ ...JSON.parse(head), status: 'failed' }), ...rows].join('\n'));
  assert.equal(step(1), null);
});

test('S: riwayat agent bertahan setelah impor manual ke topik lain, dan waktu induk yang mundur tidak menahan hitung ulang', (t) => {
  const { root, dir, file, growth, write } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync');
  const hasil = () => { const { delegation: d } = growth().current; return [d.output_tokens.total, d.tasks.completed, d.links.samples]; };
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  write(launch + notice + line({ type: 'assistant', message: { id: 'm1', content: [], usage: { output_tokens: 2 } } }));
  wr(path.dirname(child), path.basename(child), line({ type: 'assistant', agentId: 'a123', message: { id: 'j', content: [], usage: { output_tokens: 32 } } }));
  sync();
  assert.equal(growth().auto_coverage.unlinked, 1);
  assert.deepEqual(hasil(), [34, 1, 1]);
  fs.rmSync(child);
  assert.equal(hx(root, 'metrics', topic, '--transcript', file, '--with-subagents').status, 0);
  assert.deepEqual(hasil(), [34, 1, 1]);
  sync();
  assert.deepEqual(hasil(), [34, 1, 1]);
  // Induk dipulihkan dari cadangan yang lebih lama, lalu retensi berubah.
  old(file, 3600000);
  const cfg = jr(root, 'harness.config.json');
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: 60 } }));
  assert.match(sync().stdout, /Status: lengkap/);
  assert.match(sync().stdout, /Semua sesi/);
  assert.deepEqual(hasil(), [34, 1, 1]);
  // Agent baru sesudah impor manual bukan bagian dari impor itu, jadi tidak ikut diberi topiknya.
  fs.appendFileSync(file, (launch + notice).replaceAll('a123', 'b456').replaceAll('"t"', '"t2"').replaceAll('<tool-use-id>t<', '<tool-use-id>t2<'));
  wr(path.dirname(child), 'agent-b456.jsonl', line({ type: 'assistant', agentId: 'b456', message: { id: 'j2', content: [], usage: { output_tokens: 8 } } }));
  sync();
  assert.deepEqual(hasil(), [34, 1, 1]);
});

test('S: induk dan agent yang dipulihkan dari cadangan lama tetap diproses', (t) => {
  const { root, dir, file, growth, write } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync');
  const child = path.join(dir, sessionId, 'subagents/agent-a123.jsonl');
  write(proof + launch + notice);
  sync();
  assert.equal(growth().current.delegation.links.missing, 1);
  wr(path.dirname(child), path.basename(child), line({ type: 'assistant', agentId: 'a123', message: { id: 'j', content: [], usage: { output_tokens: 32 } } }));
  old(file, 7200000);
  old(child, 7200000);
  const r = sync();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Status: lengkap/);
  assert.equal(growth().current.delegation.output_tokens.total, 32);
  assert.match(sync().stdout, /Semua sesi/);
});

test('S: hasil baca yang sudah usang tidak menimpa snapshot yang lebih baru', (t) => {
  const { root } = setup(t);
  const cfg = loadConfig(root);
  const save = (n, at, current) => recordSession(root, cfg, 'usang', { status: 'recorded', topic, events: [{ type: 'usage', agent: 'main', source: 'transcript', session: 'usang', topic, id: 'm', at: timestamp, output_tokens: n }] }, at, current);
  const now = Date.now();
  assert.equal(save(9, now - 1000, () => true), 'recorded');
  assert.equal(save(1, now - 5000, () => false), false);
  assert.equal(readMetrics(root, cfg).events[0].output_tokens, 9);
});

test('S: riwayat agent bertahan melewati gagal baca, dan dicocokkan per panggilan', (t) => {
  const { root, dir, file, growth, write } = setup(t);
  const sync = () => hx(root, 'metrics', 'sync');
  const total = () => growth().current.delegation.output_tokens.total;
  const agent = (id, n) => line({ type: 'assistant', agentId: id, message: { id: 'j-' + id, content: [], usage: { output_tokens: n } } });
  const kedua = (launch + notice).replaceAll('a123', 'b456').replaceAll('"t"', '"t2"').replaceAll('<tool-use-id>t<', '<tool-use-id>t2<');
  const said = line({ type: 'assistant', message: { id: 'm1', content: [], usage: { output_tokens: 2 } } });
  const children = path.join(dir, sessionId, 'subagents');
  write(proof + launch + notice + kedua);
  old(file, 900000);
  wr(children, 'agent-a123.jsonl', agent('a123', 32));
  wr(children, 'agent-b456.jsonl', agent('b456', 8));
  sync();
  assert.equal(total(), 40);
  // Gagal dibaca, lalu transkrip anak pertama hilang sebelum sesi pulih.
  const link = path.join(root, 'tautan');
  fs.linkSync(file, link);
  fs.appendFileSync(file, said);
  old(file, 700000);
  assert.match(sync().stdout, /Status: gagal/);
  assert.equal(total(), null);
  fs.rmSync(path.join(children, 'agent-a123.jsonl'));
  fs.rmSync(link);
  assert.match(sync().stdout, /Status: lengkap/);
  assert.equal(total(), 42);
  // Panggilan kedua hilang dari induk. Hanya riwayat agent pertama yang bertahan, walau perannya sama.
  fs.rmSync(path.join(children, 'agent-b456.jsonl'));
  write(proof + launch + notice + said);
  old(file, 500000);
  sync();
  assert.equal(total(), 34);
});

test('S: aktivitas agent dalam retensi dihitung walau panggilannya sudah lewat retensi', (t) => {
  const { root, dir, file, write } = setup(t);
  const cfg = jr(root, 'harness.config.json');
  const lalu = new Date(Date.now() - 2 * 86400000).toISOString();
  const usage = line({ type: 'assistant', message: { id: 'm-lama', content: [], usage: { output_tokens: 500 } } });
  write((proof + launch + notice + usage).replaceAll(timestamp, lalu));
  old(file, 2 * 86400000);
  const child = line({ type: 'assistant', agentId: 'a123', message: { id: 'j', content: [], usage: { output_tokens: 32 } } });
  wr(dir, sessionId + '/subagents/agent-a123.jsonl', child.replaceAll(timestamp, lalu).replace('"j"', '"j-lama"').replace('32', '700') + child);
  const totals = [1, 7, 1].map((days) => {
    wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { ...cfg.metrics, retention_days: days } }));
    assert.match(hx(root, 'metrics', 'sync').stdout, /Status: lengkap/);
    const { delegation: d } = JSON.parse(hx(root, 'growth', '--days', '1', '--json').stdout).current;
    return [d.output_tokens.total, d.tasks.completed ?? 0, d.links.samples ?? 0];
  });
  assert.deepEqual(totals, [[32, 0, 0], [32, 0, 0], [32, 0, 0]]);
});

test('S: edit service oleh sesi utama terlihat, dan pemetaan baru menghitung ulang lewat sync', (t) => {
  const { root, file, growth, write } = setup(t);
  write(proof + use('e', 'Edit', { file_path: 'source-code/api/a.js' }) + result('e') + use('d', 'Write', { file_path: 'docs/x.md' }) + result('d'));
  old(file, 3600000);
  const sync = () => hx(root, 'metrics', 'sync').stdout;
  sync();
  const { edits } = growth().current.delegation;
  assert.deepEqual([edits.samples, edits.direct, edits.mismatch, edits.percent], [1, 1, 1, 0]);
  assert.match(hx(root, 'growth', '--days', '30').stdout, /edit langsung sesi utama \| 1 · seharusnya lewat spesialis/);
  assert.match(sync(), /Semua sesi/);
  const cfg = jr(root, 'harness.config.json');
  cfg.metrics.service_agents = { api: 'nikola-be' };
  wr(root, 'harness.config.json', JSON.stringify(cfg));
  assert.equal(growth().auto_coverage.unprocessed, 1);
  assert.match(sync(), /Diperiksa 1 sesi/);
  assert.equal(growth().auto_coverage.unprocessed, 0);
  // Snapshot 2.12.0 tidak punya dasar, jadi ikut dihitung ulang setelah update.
  const store = path.join(root, '.claude/state/metrics');
  const snapshot = path.join(store, fs.readdirSync(store)[0]);
  const [head, ...rest] = fs.readFileSync(snapshot, 'utf8').split('\n');
  const { at, status } = JSON.parse(head);
  fs.writeFileSync(snapshot, [JSON.stringify({ at, status }), ...rest].join('\n'));
  assert.match(sync(), /Diperiksa 1 sesi/);
});
