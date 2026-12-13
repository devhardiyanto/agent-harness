import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { hx, hook, project, wr, jr } from './helpers.mjs';
import { render } from '../kernel/.claude/hooks/statusline.mjs';

test('status line 2.0.2: kapsul, konteks + token, batas, +/- baris, badge ponytail', async () => {
  const { statusData, render: r, level } = await import('../kernel/.claude/hooks/statusline.mjs');
  const root = project({ v1: true });
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  const payload = { model: { display_name: 'Opus 5.5' }, effort: { level: 'medium' },
    context_window: { used_percentage: 72.4, context_window_size: 200000, current_usage: { input_tokens: 4000, cache_creation_input_tokens: 0, cache_read_input_tokens: 140000 } },
    rate_limits: { five_hour: { used_percentage: 88, resets_at: 1764079200 }, seven_day: { used_percentage: 30 } },
    cost: { total_lines_added: 310, total_lines_removed: 88 } };
  let d = statusData(root, payload, { CLAUDE_CONFIG_DIR: cfgDir });
  assert.deepEqual(d.ctx, { pct: 72, tokens: 144000, size: 200000 });
  assert.equal(d.ponytail, null);
  const mono = r(d, { theme: 'mono' });
  assert.match(mono, /^\[proj\] belum ada topik · Opus 5\.5 · medium\n\[konteks 72% !\] 144k\/200k · 5j 88% !! \(reset \d\d:\d\d\) · 7h 30%$/, 'U2 b: tanpa topik, +/- tidak tampil; 2.2.1 (7): penanda ! dan !! per batas');
  fs.writeFileSync(path.join(cfgDir, '.ponytail-active'), 'ultra\n');
  d = statusData(root, payload, { CLAUDE_CONFIG_DIR: cfgDir });
  assert.equal(d.ponytail, 'ultra');
  const k = r(d, { theme: 'kapsul' });
  assert.match(k, /\x1b\[48;5;23;38;5;255;1mproj/, 'root = kapsul (latar 23, kontras 6.9:1)');
  assert.match(k, /\x1b\[48;5;178;38;5;16;1mkonteks 72% !/, '72% = kuning');
  assert.match(k, /\x1b\[38;5;167m5j 88% !!/, 'batas kritis berwarna sendiri');
  assert.match(k, /\x1b\[38;5;245m7h 30%/, 'batas aman tidak ikut merah');
  assert.match(r(d, { theme: 'kapsul', background: 'light' }), /\x1b\[38;5;160m5j 88% !!/, 'tui.background light');
  assert.match(k, /ponytail:ultra/);
  fs.writeFileSync(path.join(cfgDir, '.ponytail-active'), 'off');
  assert.equal(statusData(root, payload, { CLAUDE_CONFIG_DIR: cfgDir }).ponytail, null);
  assert.deepEqual([level(59), level(60), level(84), level(85)], ['ok', 'warn', 'warn', 'bad']);
  // tanpa used_percentage: dihitung dari token / ukuran; lebar sempit memotong segmen, bukan galat
  const d2 = statusData(root, { context_window: { total_input_tokens: 50000, context_window_size: 200000 } }, { CLAUDE_CONFIG_DIR: cfgDir });
  assert.equal(d2.ctx.pct, 25);
  assert.equal(r(d, { theme: 'mono', max: 20 }).split('\n')[0], '[proj]');
  // 2.2.1 (5): lebar sempit membuang segmen berprioritas rendah dulu; topik dipersingkat, batas kritis + reset tetap
  const dn = { ...d, topic: 'integrasi-pembayaran-tahap-3-di-shop-share-api', services: ['a', 'b'], lines: { add: 12, del: 3 } };
  const n40 = r(dn, { theme: 'mono', max: 40 }).split('\n');
  assert.match(n40[0], /^\[proj\] \[integrasi-pembayaran-tah[^\]]*…\]$/);
  assert.ok(n40[0].length <= 40 && n40[1].length <= 40, n40.join('|'));
  assert.match(n40[1], /^\[konteks 72% !\] 5j 88% !! \(reset \d\d:\d\d\)$/);
  assert.match(r(dn, { theme: 'mono', max: 200 }), /\+12 −3$/, '+/- satu segmen');
  assert.equal(jr(root, '.claude/settings.json').statusLine.refreshInterval, undefined, 'D4: tanpa refreshInterval');
  assert.equal(jr(root, 'harness.config.json').tui.theme, 'kapsul');
});

test('status line 2.0.3: topik per sesi dari transcript, bertahap, abaikan teks chat dan tabel remap', async () => {
  const { sessionTopic } = await import('../kernel/.claude/hooks/topics.mjs');
  const root = project({ v1: true });
  for (const t of ['2026-11-20/lama', '2026-11-25/baru', '2026-11-25/kedua']) fs.mkdirSync(path.join(root, 'docs/topics', t), { recursive: true });
  const tr = path.join(root, 't.jsonl');
  const line = (content, role = 'assistant') => JSON.stringify({ type: role, message: { role, content } }) + '\n';
  const P = { session_id: 'abc', transcript_path: tr };
  fs.writeFileSync(tr, line([{ type: 'text', text: 'lihat docs/topics/2026-11-20/lama/topic.md' }]));
  assert.equal(sessionTopic(root, P), null, 'sesi baru: teks chat bukan bukti');
  fs.appendFileSync(tr, line([{ type: 'tool_result', content: '| baru | docs/topics/2026-11-20/lama |' }], 'user'));
  assert.equal(sessionTopic(root, P), null, 'keluaran tool selain topic new diabaikan');
  fs.appendFileSync(tr, line([{ type: 'tool_use', name: 'Write', input: { file_path: 'D:\\dev\\event\\docs\\topics\\2026-11-25\\baru\\topic.md' } }]));
  assert.equal(sessionTopic(root, P).slug, 'baru', 'path Windows di input tool');
  fs.appendFileSync(tr, '{"partial":');
  assert.equal(sessionTopic(root, P).slug, 'baru', 'baris belum lengkap ditunda');
  fs.appendFileSync(tr, '1}\n' + line([{ type: 'tool_use', name: 'Bash', input: { command: 'cat docs/topics/2026-11-25/kedua/plan.md' } }]));
  assert.equal(sessionTopic(root, P).slug, 'kedua', 'yang terakhir disentuh menang');
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, '.claude/state/topic-abc.json'), 'utf8')).offset > 0, 'posisi baca disimpan');
  assert.equal(sessionTopic(root, { session_id: 'lain', transcript_path: path.join(root, 'tidak-ada.jsonl') }), null);
  assert.equal(sessionTopic(root, { transcript_path: tr }), null, 'tanpa session_id');
  const { statusData, render } = await import('../kernel/.claude/hooks/statusline.mjs');
  const d = statusData(root, { cost: { total_lines_added: 0, total_lines_removed: 0 }, model: { display_name: 'M' }, effort: { level: 'low' } }, { CLAUDE_CONFIG_DIR: root });
  assert.equal(d.lines, null, '+0 −0 disembunyikan');
  d.ponytail = 'full';
  assert.match(render(d, { theme: 'kapsul' }), /M · low\x1b\[0m · \x1b\[38;5;245mponytail:full/, 'pemisah · sebelum badge');
});

test('2.1.1: konteks terhadap jendela auto-compact', async () => {
  const { statusData, parseWindow, compactWindow } = await import('../kernel/.claude/hooks/statusline.mjs');
  assert.deepEqual(['400k', '1M', 400, 400000, '500', 'auto', 'x'].map(parseWindow), [400000, 1e6, 400000, 400000, 500000, null, null]);
  const root = project({ v1: true });
  const home = path.join(root, 'home'); fs.mkdirSync(home);
  const P = { model: { id: 'claude-opus-5-5[1m]' }, context_window: { total_input_tokens: 208800, context_window_size: 1000000, used_percentage: 21 } };
  assert.equal(statusData(root, P, { CLAUDE_CONFIG_DIR: home }).ctx.pct, 21, 'tanpa setelan: jendela model');
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ autoCompactWindow: 600000, modelSettings: { 'claude-opus-5-5': { autoCompactWindow: '400k' } } }));
  let d = statusData(root, P, { CLAUDE_CONFIG_DIR: home });
  assert.deepEqual([d.ctx.pct, d.ctx.size], [52, 400000], 'modelSettings per model menang atas top-level');
  assert.equal(compactWindow(root, 'claude-sonnet-5-5', { CLAUDE_CONFIG_DIR: home }), 600000);
  wr(root, '.claude/settings.local.json', JSON.stringify({ autoCompactWindow: 'auto' }));
  assert.equal(statusData(root, P, { CLAUDE_CONFIG_DIR: home }).ctx.pct, 21, 'file lebih tinggi "auto" = jendela model');
  d = statusData(root, P, { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' });
  assert.equal(d.ctx.size, 300000, 'env menang');
});

test('2.2.2: token konteks persis (input + output respons terakhir)', async () => {
  const { statusData, render, kfmt } = await import('../kernel/.claude/hooks/statusline.mjs');
  const root = project({ v1: true });
  const env = { CLAUDE_CONFIG_DIR: path.join(root, 'tidak-ada') };
  assert.deepEqual([999, 1000, 144000, 469212, 200000, 1e6, 1250000].map(kfmt), ['999', '1k', '144k', '469.2k', '200k', '1M', '1.25M']);
  const d = statusData(root, { context_window: { total_input_tokens: 468000, total_output_tokens: 1200, context_window_size: 1000000, used_percentage: 46 } }, env);
  assert.deepEqual(d.ctx, { pct: 47, tokens: 469200, size: 1000000 }, 'persen dari token yang sama, bukan used_percentage');
  assert.match(render(d, { theme: 'mono' }), /\[konteks 47%\] 469\.2k\/1M/);
  const c = statusData(root, { context_window: { total_input_tokens: 0, total_output_tokens: 0, context_window_size: 1000000, used_percentage: 47, current_usage: null } }, env);
  assert.equal(c.ctx, null, 'sesudah /compact: konteks ?');
  const u = statusData(root, { context_window: { context_window_size: 200000, current_usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 99990, output_tokens: 500 } } }, env);
  assert.equal(u.ctx.tokens, 100500);
});

test('2.0.6: CLI, guard, status line sempit', () => {
  const root = project({ v1: true });
  const c = hx(root, 'topic', 'close');
  assert.notEqual(c.status, 0); assert.match(c.stderr, /topic close <tanggal\/slug>/);
  const bash = (command, cwd = root) => hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } }).status;
  assert.equal(bash('cd source-code/api; git commit -m x'), 2, 'cd ...; juga dikenali');
  assert.equal(bash('gh pr merge 12 --merge'), 2, 'merge PR = keputusan user');
  const s = spawnSync('node', [path.join(root, '.claude/hooks/statusline.mjs')], { input: '{}', env: { ...process.env, CLAUDE_PROJECT_DIR: root, NO_COLOR: '1', COLUMNS: '10' }, encoding: 'utf8' });
  assert.match(s.stdout, /^\[proj\]\n/, 'terminal sempit tetap mencetak root');
});

// ---------- 2.1.0: harness yang tumbuh ----------

test('2.2.4: status line tetap tampil dari subfolder dan saat galat', () => {
  const root = project({ v1: true });
  const sub = path.join(root, 'source-code', 'api', 'src'); fs.mkdirSync(sub, { recursive: true });
  const cmd = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8')).statusLine.command;
  const env = { ...process.env, NO_COLOR: '1' }; delete env.CLAUDE_PROJECT_DIR;
  const input = JSON.stringify({ session_id: 'z1', workspace: { project_dir: root }, context_window: { used_percentage: 10 } });
  const run = () => spawnSync('bash', ['-c', cmd], { cwd: sub, input, env, encoding: 'utf8' });
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^\[proj\]/, 'skrip ditemukan dari source-code/<svc>/src');
});

test('2.2.4: galat status line menampilkan hasil terakhir sesi yang sama', async () => {
  const { statusOutput } = await import('../kernel/.claude/hooks/statusline.mjs');
  const root = project({ v1: true });
  fs.mkdirSync(path.join(root, '.claude/state'), { recursive: true });
  const boom = () => { throw new Error('x'); };
  assert.equal(statusOutput(root, 's1', () => 'baris ok').out, 'baris ok\n');
  const r = statusOutput(root, 's1', boom);
  assert.equal(r.out, 'baris ok\n', 'bukan baris kosong');
  assert.ok(r.err);
  assert.match(statusOutput(root, 's2', boom).out, /status line galat/, 'sesi lain tidak memakai hasil sesi ini');
});


test('2.2.5: reset batas 7 hari menyebut hari', async () => {
  const { render, resetText } = await import('../kernel/.claude/hooks/statusline.mjs');
  const t = Math.floor(new Date(2026, 10, 30, 6, 0).getTime() / 1000); // Senin 30 Nov 2026, 06:00 waktu lokal
  assert.equal(resetText('7h', t), 'Sen 06:00');
  assert.equal(resetText('5j', t), '06:00');
  const d = { root: 'proj', topic: null, model: null, limits: [{ label: '5j', pct: 89, reset: t }, { label: '7h', pct: 87, reset: t }], ctx: null, lines: null };
  assert.match(render(d, { theme: 'mono' }), /5j 89% !! \(reset 06:00\) · 7h 87% !! \(reset Sen 06:00\)/);
});
