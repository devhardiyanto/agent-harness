import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { project, hx } from './helpers.mjs';
import { dashboard } from '../kernel/.claude/hooks/terminal.mjs';
import { doctorView, knowledgeView, memoryView } from '../kernel/.claude/hooks/dashboard-health.mjs';

const cfg = { harness_version: '2.11.0', services: ['api', 'web', 'jobs'] };
const root = path.resolve('uji');
const plain = { width: 80, color: false };
const plan = [{ kind: 'user', count: 1407, limit: 1500, text: 'isi-rahasia' }];

test('P-E terminal sempit membungkus petunjuk, angka nol berbeda dari data kosong', () => {
  for (const width of [14, 32, 56, 80]) {
    const text = dashboard('Cek', 'Pemeriksaan penggunaan memori', { width, color: false })
      .section('Statistik')
      .bar('Total', 4, 5)
      .bar('Nol', 0, 9)
      .bar('Kosong', 0, 0)
      .note('Cek commit pada service ' + 'z'.repeat(120), 'warn')
      .line('A\nB\x1b[31mC\x1b[0m\u202eD')
      .toString();
    assert.ok(text.split('\n').every((line) => line.length <= width), text);
    assert.doesNotMatch(text, /[\x1b\u202e]/u);
    assert.match(text, /A BC D/);
    assert.match(text, /4\/5 +(?:· )? *80%/);
    assert.match(text, /0\/9 +(?:· )? *0%/);
    assert.match(text, /Kosong\s+—/);
    assert.equal(text.match(/z/g).length, 120);
    if (width >= 56) assert.match(text, /█+░+/);
  }
});

test('P-E warna ANSI hanya untuk TTY yang mendukung warna', () => {
  const uri = new URL('../kernel/.claude/hooks/terminal.mjs', import.meta.url).href;
  for (const tty of [false, true]) {
    for (const setting of ['default', 'NO_COLOR', 'dumb']) {
      const env = { ...process.env, TERM: setting === 'dumb' ? 'dumb' : 'xterm-256color' };
      delete env.NO_COLOR;
      delete env.FORCE_COLOR;
      if (setting === 'NO_COLOR') env.NO_COLOR = '1';
      const src = `
        import { interactive, dashboard } from '${uri}';
        Object.defineProperty(process.stdout,'isTTY',{value:${tty}});
        console.log(JSON.stringify([interactive(), dashboard('Cek').section('Keterangan').note('tes').toString()]));
      `;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', src], { env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const [interactive, output] = JSON.parse(r.stdout);
      assert.equal(interactive, tty && setting !== 'dumb');
      assert.equal(output.includes('\x1b['), tty && setting === 'default');
    }
  }
});

test('P-F doctor menampilkan catatan prioritas, knowledge memisahkan status umur dan cakupan pola', () => {
  const rows = [['node', 'OK', ''], ['gh', 'GAGAL', 'pasang gh'], ['knowledge', 'INFO', 'periksa'], ['profil', 'PERINGATAN', 'hampir penuh']];
  const data = { rows, fresh: 1, present: 3, plan, split: true };
  const summary = doctorView(root, cfg, data, plain);
  assert.match(summary, /1 OK · 1 info · 1 peringatan · 1 gagal/);
  assert.match(summary, /pasang gh/);
  assert.doesNotMatch(summary, /node|isi-rahasia/);
  assert.match(doctorView(root, cfg, { ...data, detail: true }, plain), /node/);
  const services = [
    { svc: 'web', state: 'usang (55 commit)', behind: 55, pending: [] },
    { svc: 'api', state: 'usang (109 commit)', behind: 109, pending: [{ branch: 'feature', sha: 'abc1234', merged: false }] },
    { svc: 'jobs', state: 'ada (umur tidak terbaca)', pending: [] },
  ];
  const text = knowledgeView(root, cfg, services, { available: 2, total: 3, missing: ['jobs'] }, false, plain);
  assert.match(text, /Ringkasan.*3\/3/);
  assert.match(text, /Segar.*0\/3/);
  assert.match(text, /Pola.*2\/3/);
  assert.match(text, /Umur tidak terbaca/);
  assert.match(text, /feature@abc1234/);
  assert.ok(text.indexOf('109 commit') < text.indexOf('55 commit'));
});

test('P-F working set terisi tidak memicu peringatan profil', () => {
  const ws = { total: 64, slugs: ['x'], chars: 3000, limit: 3000, issues: [] };
  const text = memoryView(root, cfg, plan, { ws, arsip: 0, quality: [], synced: false, stale: [] }, plain);
  assert.match(text, /Working set.*3000\/3000/);
  assert.match(text, /USER.md · tersisa 93/);
  assert.match(text, /memori --bangun/);
  assert.doesNotMatch(text, /isi-rahasia|MEMORY.md · tersisa/);
});

test('P-F CLI terpasang mempertahankan tabel saat dipipa dan JSON di TTY', () => {
  const dir = project({ v1: true });
  const uri = pathToFileURL(path.join(dir, '.claude/hooks/harness.mjs')).href;
  function tty(...args) {
    const src = `
      Object.defineProperty(process.stdout,'isTTY',{value:true});
      process.argv=['node','harness.mjs',...${JSON.stringify(args)}];
      await import('${uri}');
    `;
    return spawnSync(process.execPath, ['--input-type=module', '-e', src], {
      cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, NO_COLOR: '1', TERM: 'xterm' }, encoding: 'utf8',
    });
  }
  for (const cmd of ['knowledge', 'memori', 'doctor']) {
    const original = hx(dir, cmd);
    assert.match(original.stdout, /^\| /);
    const r = tty(cmd);
    assert.equal(r.status, original.status, r.stderr);
    assert.match(r.stdout, /Agent Harness · /);
    assert.doesNotMatch(r.stdout, /\x1b/);
  }
  const result = JSON.parse(tty('doctor', '--json').stdout);
  assert.ok(Array.isArray(result));
  assert.deepEqual(Object.keys(result[0]), ['cek', 'hasil', 'catatan']);
  assert.match(tty('knowledge', '--detail').stdout, /BASELINE/);
});

test('P-G terminal Windows dengan stdout berupa pipa dapat meminta grafik tanpa ANSI', () => {
  const uri = new URL('../kernel/.claude/hooks/terminal.mjs', import.meta.url).href;
  const code = `
    import { interactive, dashboard } from '${uri}';
    if (interactive()) console.log(dashboard('Cek').bar('Grafik',2,5).toString());
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8', env: { ...process.env, HARNESS_DASHBOARD: '1', TERM: 'xterm' },
  });
  assert.match(result.stdout, /█+░+/);
  assert.doesNotMatch(result.stdout, /\x1b/);
});
