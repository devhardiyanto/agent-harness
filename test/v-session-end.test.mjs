// Keandalan SessionEnd dan QA dari uji lapangan 2.16.2: sesi tanpa transkrip, transkrip besar, dan sesi yang masih berjalan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { catchUp, importSession } from '../kernel/.claude/hooks/metrics-session.mjs';
import { here, hook, hx, jr, project, sh, wr } from './helpers.mjs';

const uuid = (n) => `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;
const timestamp = new Date(Date.now() - 1000).toISOString();

function setup(t) {
  const root = project({ v1: true });
  const home = path.join(path.dirname(root), 'config');
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => { delete process.env.CLAUDE_CONFIG_DIR; });
  const dir = path.join(home, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  const file = (n) => path.join(dir, uuid(n) + '.jsonl');
  const talk = (n, calls, pad = '') => {
    const rows = Array.from({ length: calls }, (_, i) => JSON.stringify({ timestamp, sessionId: uuid(n), pad, type: 'assistant', message: { id: `m-${n}-${i}`, usage: { output_tokens: 1 },
      content: [{ type: 'tool_use', id: `call-${n}-${i}`, name: 'Agent', input: { subagent_type: 'nikola-be' } }] } }) + '\n');
    wr(dir, uuid(n) + '.jsonl', rows.join(''));
  };
  const end = (n, transcript_path = file(n)) => {
    const r = hook(root, 'metrics-auto.mjs', { hook_event_name: 'SessionEnd', session_id: uuid(n), transcript_path });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  };
  const sync = () => hx(root, 'metrics', 'sync');
  const coverage = () => {
    const { auto_coverage: c, current } = JSON.parse(hx(root, 'growth', '--json').stdout);
    return { observed: c.observed, failed: c.failed, delegasi: current.delegation.links.samples };
  };
  return { root, dir, file, talk, end, sync, coverage };
}

test('V sesi tanpa transkrip tidak dicatat gagal, dan hasil baca sebelumnya tetap dihitung', async (t) => {
  const { root, dir, file, talk, end, sync, coverage } = setup(t);
  // Folder transkripnya pun belum ada, lalu ada tetapi kosong.
  end(1);
  fs.mkdirSync(dir, { recursive: true });
  end(1);
  assert.deepEqual(coverage(), { observed: 0, failed: 0, delegasi: 0 });
  talk(1, 1);
  end(1);
  assert.deepEqual(coverage(), { observed: 1, failed: 0, delegasi: 1 });
  fs.rmSync(file(1));
  end(1);
  assert.deepEqual(coverage(), { observed: 1, failed: 0, delegasi: 1 });
  // Transkrip yang hilang tepat sebelum dibaca bukan sesi gagal atau tidak tersimpan.
  talk(2, 1);
  const lstat = fs.lstatSync;
  let seen = 0;
  fs.lstatSync = (target, ...rest) => {
    const stat = lstat(target, ...rest);
    if (target === file(2) && ++seen === 1) fs.rmSync(target);
    return stat;
  };
  const cfg = loadConfig(root);
  try {
    const { counts, failed } = await catchUp(root, cfg, { days: 90, retry: true });
    assert.deepEqual([counts, failed], [{ recorded: 0, ambiguous: 0, unlinked: 0, failed: 0, unsaved: 0 }, []]);
  } finally { fs.lstatSync = lstat; }
  assert.equal(await importSession(root, cfg, uuid(2), file(2)), 'absent');
  assert.match(sync().stdout, /Semua sesi/);
});

test('V transkrip yang ada tetapi tidak sah tetap gagal', async (t) => {
  const { root, dir, file, talk, end, coverage } = setup(t);
  talk(9, 1);
  // Symlink berkas butuh hak khusus di Windows.
  const links = process.platform === 'win32' ? 0 : 1;
  if (links) fs.symlinkSync(path.join(root, 'tidak-ada'), file(1));
  if (links) end(1);
  fs.mkdirSync(file(2));
  end(2);
  talk(3, 1);
  fs.linkSync(file(3), path.join(root, 'tautan'));
  end(3);
  wr(dir, uuid(4) + '.jsonl', 'bukan json\n');
  end(4);
  end(5, path.join(root, uuid(5) + '.jsonl'));
  assert.equal(coverage().failed, 4 + links);
  talk(6, 1);
  const lstat = fs.lstatSync;
  fs.lstatSync = (target, ...rest) => {
    if (target === file(6)) throw Object.assign(new Error(), { code: 'EACCES' });
    return lstat(target, ...rest);
  };
  try { assert.equal(await importSession(root, loadConfig(root), uuid(6), file(6)), 'failed'); } finally { fs.lstatSync = lstat; }
});

test('V pembaca baris sama dengan isi berkas pada batas potongan mana pun', async (t) => {
  const { root } = setup(t);
  const { readLines } = await import('../kernel/.claude/hooks/metrics-lines.mjs');
  const file = path.join(root, 'baris.txt');
  for (const text of ['', '\n', 'a', 'a\n', '\n\na\n', 'é漢字😀\r\nakhir', 'a\u2028b\u2029c\n', `${'ü'.repeat(50)}\n${'😀'.repeat(30)}\n\nx`]) {
    fs.writeFileSync(file, text);
    const expected = text.split('\n').map((row) => row.replace(/\r$/, ''));
    if (expected.at(-1) === '') expected.pop();
    for (const size of [1, 2, 3, 7, 64, 1048576]) assert.deepEqual(await Array.fromAsync(readLines(file, size)), expected, JSON.stringify([text, size]));
  }
});

test('V sesi besar yang tertinggal menunggu metrics sync, bukan hook penutupan', (t) => {
  const { talk, file, end, sync, coverage } = setup(t);
  talk(1, 1);
  talk(2, 1, 'x'.repeat(65 * 1048576));
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(file(2), old, old);
  talk(3, 1);
  fs.utimesSync(file(3), old, old);
  end(1);
  assert.equal(coverage().observed, 2);
  assert.match(sync().stdout, /Diperiksa 1 sesi/);
  assert.equal(coverage().delegasi, 3);
});

test('V QA membedakan sesi yang masih berjalan dari angka yang tidak stabil', (t) => {
  const { root, dir, talk } = setup(t);
  const script = path.join(here, '../scripts/qa-growth.mjs');
  const topic = '2026-01-01/rahasia-topik';
  wr(root, `docs/topics/${topic}/topic.md`, '# privat');
  wr(root, '.git/info/exclude', 'lain.cjs\ndocs/\n');
  // Preload meniru proses lain tepat sebelum pembacaan Growth ke-n oleh QA.
  wr(root, 'lain.cjs', `const cp = require('node:child_process'); const fs = require('node:fs'); const run = cp.spawnSync; let seen = 0;
    cp.spawnSync = (...a) => { if (a[1]?.at(-1) === '--json' && ++seen === Number(process.env.KE)) eval(process.env.AKSI); return run(...a); };
    require('node:module').syncBuiltinESMExports();`);
  const qa = (KE, AKSI) => {
    talk(1, 2);
    Object.assign(process.env, { KE: String(KE), AKSI });
    const r = sh('node', ['--require', path.join(root, 'lain.cjs'), script, root], root);
    delete process.env.KE; delete process.env.AKSI;
    assert.doesNotMatch(r.stdout + r.stderr, /rahasia-topik|0{5,}|privat/);
    return r;
  };
  const live = `fs.appendFileSync(${JSON.stringify(path.join(dir, uuid(1) + '.jsonl'))}, fs.readFileSync(${JSON.stringify(path.join(dir, uuid(1) + '.jsonl'))}, 'utf8').replaceAll('-1-', '-7-'))`;
  // U+2028 sah di dalam JSON dan tidak memutus baris, baik di Growth maupun di pembanding.
  talk(5, 1, 'a\u2028b');
  assert.match(qa(99, '').stdout, /PASS +3\/3 delegasi terverifikasi/);
  fs.rmSync(path.join(dir, uuid(5) + '.jsonl'));
  const gone = qa(2, `fs.rmSync(${JSON.stringify(path.join(dir, uuid(1) + '.jsonl'))})`);
  assert.match(gone.stdout, /Hasil · INCONCLUSIVE/);
  const running = qa(2, live);
  assert.match(running.stdout, /WARN +transkrip berubah selama QA/);
  assert.match(running.stdout, /Hasil · INCONCLUSIVE/);
  assert.doesNotMatch(running.stdout, /FAIL/);
  assert.equal(running.status, 1);
  // Transkrip tetap, tetapi angkanya berubah.
  const manual = `run(process.execPath, [${JSON.stringify(path.join(root, '.claude/hooks/harness.mjs'))}, 'metrics', '${topic}', 'review', 'x', 'clean', '--source', 'lucia', '--evidence', 'y'], { cwd: ${JSON.stringify(root)}, env: { ...process.env, CLAUDE_PROJECT_DIR: ${JSON.stringify(root)} } })`;
  const unstable = qa(3, manual);
  assert.match(unstable.stdout, /FAIL +sync kedua mengubah angka · berubah: .*review/);
  assert.match(unstable.stdout, /Hasil · FAIL/);
  // Kerusakan penyimpanan tetap FAIL walau transkrip juga berubah.
  const month = fs.readdirSync(path.join(root, '.claude/state/metrics')).find((f) => /^\d{4}-/.test(f));
  fs.appendFileSync(path.join(root, '.claude/state/metrics', month), 'rusak\n');
  const broken = qa(2, live);
  assert.match(broken.stdout, /FAIL +penyimpanan · rusak 1/);
  assert.match(broken.stdout, /Hasil · FAIL/);
  // Kerusakan atau duplikat yang muncul setelah sync pertama, sampai pembacaan terakhir, juga FAIL.
  const target = path.join(root, '.claude/state/metrics', month);
  const intact = fs.readFileSync(target, 'utf8').replace('rusak\n', '');
  const damage = { 'rusak 1 · duplikat 0': 'rusak\n', 'rusak 0 · duplikat 1': intact.split('\n')[0] + '\n' };
  for (const [label, row] of Object.entries(damage)) for (const read of [3, 4]) for (const extra of ['', `;${live}`]) {
    fs.writeFileSync(target, intact);
    const late = qa(read, `fs.appendFileSync(${JSON.stringify(target)}, ${JSON.stringify(row)})${extra}`);
    assert.match(late.stdout, new RegExp(`FAIL +penyimpanan · ${label}`), `${label} ${read} ${extra.length}`);
    assert.match(late.stdout, /Hasil · FAIL/);
    assert.equal(late.status, 1);
  }
  const clean = (fs.rmSync(target), qa(99, ''));
  assert.equal(clean.status, 0, clean.stdout);
  assert.match(clean.stdout, /target 5\.000 ms · timeout 10\.000 ms/);
});

test('V profil hook hanya mencetak ukuran dan durasi, lalu mengembalikan snapshot', (t) => {
  const { root, talk, sync } = setup(t);
  const script = path.join(here, '../scripts/profile-hook.mjs');
  const store = path.join(root, '.claude/state/metrics');
  const state = () => fs.readdirSync(store).map((f) => [f, fs.readFileSync(path.join(store, f), 'utf8')]);
  talk(1, 2);
  sync();
  const before = state();
  talk(1, 5, 'rahasia');
  talk(2, 1);
  const r = sh('node', [script, root, '2'], root);
  assert.equal(r.status, 0, r.stderr);
  for (const label of ['menyalakan Node', 'inventaris sesi', 'baca dan pisah baris induk', 'parse dan hitung induk', 'transkrip agent', 'simpan snapshot', 'hook penuh']) assert.match(r.stdout, new RegExp(label));
  assert.equal(r.stdout.match(/^Induk /gm).length, 2);
  assert.doesNotMatch(r.stdout + r.stderr, /rahasia|0{5,}|nikola|\.jsonl/);
  assert.deepEqual(state(), before);
  assert.equal(sh('node', [script], root).status, 2);
  wr(root, 'harness.config.json', JSON.stringify({ ...jr(root, 'harness.config.json'), metrics: { auto_import: false } }));
  assert.match(sh('node', [script, root], root).stderr, /Impor otomatis nonaktif/);
});

test('V profil berhenti bila hook atau penyimpanan gagal, dan snapshot tetap dikembalikan', (t) => {
  const { root, talk, sync } = setup(t);
  const script = path.join(here, '../scripts/profile-hook.mjs');
  const store = path.join(root, '.claude/state/metrics');
  const state = () => fs.readdirSync(store).map((f) => [f, fs.readFileSync(path.join(store, f), 'utf8')]);
  talk(1, 2);
  sync();
  const before = state();
  talk(1, 5);
  wr(root, 'lain.cjs', `const cp = require('node:child_process'); const run = cp.spawnSync;
    cp.spawnSync = (...a) => (String(a[1]?.at(-1)).endsWith(process.env.GAGAL) ? { status: null, signal: null, stdout: '', stderr: 'rahasia', ...JSON.parse(process.env.HASIL) } : run(...a));
    require('node:module').syncBuiltinESMExports();`);
  const results = [{ status: 1 }, { signal: 'SIGTERM' }, { error: { code: 'ENOENT', message: 'rahasia' } }];
  for (const [target, result] of [...results.map((r) => ['metrics-auto.mjs', r]), ['', results[0]]]) {
    Object.assign(process.env, { GAGAL: target, HASIL: JSON.stringify(result) });
    const r = sh('node', ['--require', path.join(root, 'lain.cjs'), script, root], root);
    delete process.env.GAGAL; delete process.env.HASIL;
    assert.equal(r.status, 1, JSON.stringify(result));
    assert.doesNotMatch(r.stdout, /hook penuh/);
    assert.match(r.stderr, /Profil terhenti/);
    assert.doesNotMatch(r.stdout + r.stderr, /rahasia|0{5,}|\.jsonl/);
    assert.deepEqual(state(), before);
  }
  // Transkrip yang gagal dibaca juga bukan pengukuran yang sah.
  talk(1, 0);
  fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'), uuid(1) + '.jsonl'), 'bukan json\n');
  const broken = sh('node', [script, root], root);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /Profil terhenti/);
  assert.deepEqual(state(), before);
});
