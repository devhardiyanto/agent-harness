// Uji installer end-to-end pada project contoh. Jalankan: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// CLI `claude` palsu agar tes tidak bergantung pada mesin (runner CI tidak punya claude).
const shim = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-shim-'));
fs.writeFileSync(path.join(shim, 'claude'), '#!/bin/sh\necho "2.1.354 (Claude Code)"\n', { mode: 0o755 });
fs.writeFileSync(path.join(shim, 'claude.cmd'), '@echo 2.1.354 (Claude Code)\r\n');
process.env.PATH = shim + path.delimiter + process.env.PATH;

const installer = path.join(here, '..', 'install.mjs');
const sh = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8' });
const install = (dir, ...a) => sh('node', [installer, dir, '--repo', 'devhardiyanto/agent-harness', ...a], dir);
const hx = (dir, ...a) => spawnSync('node', [path.join(dir, '.claude/hooks/harness.mjs'), ...a], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, encoding: 'utf8' });
const hook = (dir, script, payload) => spawnSync('node', [path.join(dir, '.claude/hooks', script)], { input: JSON.stringify({ session_id: 's', cwd: dir, ...payload }), env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, encoding: 'utf8' });

function gitRepo(dir, branch = 'main') {
  fs.mkdirSync(dir, { recursive: true });
  sh('git', ['init', '-q', '-b', branch], dir);
  sh('git', ['config', 'user.name', 't'], dir); sh('git', ['config', 'user.email', 't@t.t'], dir); sh('git', ['config', 'commit.gpgsign', 'false'], dir);
}
function existingProject() {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ins-')), 'proj');
  gitRepo(root);
  for (const d of ['.claude/agents', '.claude/hooks', 'docs/knowledge', 'docs/other', 'scripts', 'ops']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const w = (p, c = 'x') => fs.writeFileSync(path.join(root, p), c);
  w('CLAUDE.md'); w('AGENTS.md'); w('.claude/settings.json', '{}'); w('.claude/settings.local.json', '{"keep":1}'); w('.claude/agents/x.md');
  w('docs/knowledge/a.md'); w('docs/other/note.md', 'keep'); w('scripts/check-git-gate.sh'); w('scripts/my-deploy.sh', 'keep'); w('ops/README.md');
  w('.mcp.json', '{"mcpServers":{"plane":{}}}'); w('.gitignore', 'node_modules/\nsource-code/\n');
  for (const s of ['shop-api', 'shop-web']) { gitRepo(path.join(root, 'source-code', s)); fs.writeFileSync(path.join(root, 'source-code', s, 'package.json'), '{}'); }
  sh('git', ['add', '-A'], root); sh('git', ['commit', '-qm', 'init'], root);
  return root;
}

test('dry-run tidak mengubah apa pun', () => {
  const root = existingProject();
  const before = sh('git', ['status', '--porcelain'], root).stdout + fs.readdirSync(root).join();
  const r = install(root, '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DIBUANG/);
  assert.equal(sh('git', ['status', '--porcelain'], root).stdout + fs.readdirSync(root).join(), before);
  assert.equal(fs.existsSync(path.join(root, '.harness-staging')), false);
});
test('tanpa --yes dan tanpa TTY: berhenti', () => {
  const root = existingProject();
  const r = install(root);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--yes/);
});
test('existing: ganti perangkat, tag cadangan, branch, agent lokal dipertahankan', () => {
  const root = existingProject();
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(sh('git', ['tag'], root).stdout, /harness-pre-v1-/);
  assert.equal(sh('git', ['branch', '--show-current'], root).stdout.trim(), 'harness-v1');
  assert.equal(sh('git', ['status', '--porcelain'], root).stdout.trim(), '');
  assert.equal(fs.readFileSync(path.join(root, '.claude/agents/x.md'), 'utf8'), 'x');
  assert.equal(fs.existsSync(path.join(root, '.claude/agents/scout.md')), true);
  assert.equal(fs.readFileSync(path.join(root, 'docs/other/note.md'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(path.join(root, 'scripts/my-deploy.sh'), 'utf8'), 'keep');
  assert.equal(fs.existsSync(path.join(root, 'scripts/check-git-gate.sh')), false);
  assert.equal(fs.readFileSync(path.join(root, '.claude/settings.local.json'), 'utf8'), '{"keep":1}');
  assert.equal(fs.existsSync(path.join(root, '.harness-staging')), false);
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'harness.config.json'), 'utf8'));
  assert.deepEqual(cfg.services, ['shop-api', 'shop-web']);
  assert.equal(cfg.plane, undefined, 'Plane dicabut (1.23.0, D37)');
  const st = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
  assert.equal(st.enabledPlugins, undefined, 'plugin global: tidak didaftarkan di settings project');
  assert.equal(st.extraKnownMarketplaces, undefined);
  assert.equal(hx(root, 'doctor').status, 0, hx(root, 'doctor').stdout);
  // tag benar-benar berisi harness lama
  assert.match(sh('git', ['show', `${sh('git', ['tag'], root).stdout.trim()}:.claude/agents/x.md`], root).stdout, /x/);
});
test('hasil instalasi: tanpa gerbang alur, guard keamanan aktif (2.0)', () => {
  const root = existingProject();
  assert.equal(install(root, '--yes').status, 0);
  const st = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(Object.keys(st.hooks), ['PreToolUse', 'SessionEnd']);
  assert.deepEqual(st.hooks.SessionEnd, [{ hooks: [{
    type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/metrics-auto.mjs'], timeout: 10,
  }] }]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'harness.config.json'), 'utf8')).metrics.auto_import, true);
  const end = hook(root, 'metrics-auto.mjs', { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' });
  assert.equal(end.status, 0, end.stderr);
  assert.equal(end.stdout + end.stderr, '');
  const file = path.join(root, 'source-code/shop-api/src/a.ts');
  assert.equal(hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: file, old_string: 'a', new_string: 'b' } }).status, 0);
  assert.equal(hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, 'source-code/shop-api/.env'), content: 'x' } }).status, 2);
  const svc = path.join(root, 'source-code/shop-api');
  assert.equal(hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: svc, tool_input: { command: 'git commit -m x' } }).status, 2);
  for (const f of ['gate.mjs', 'prompt.mjs', 'stop.mjs', 'guard-bash.mjs']) assert.equal(fs.existsSync(path.join(root, '.claude/hooks', f)), false, f);
});
test('idempoten: pasang ulang (ganti penuh) pada project ber-harness v1', () => {
  const root = existingProject();
  assert.equal(install(root, '--yes').status, 0);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(hx(root, 'doctor').status, 0);
  assert.equal(sh('git', ['status', '--porcelain'], root).stdout.trim(), '');
  assert.match(sh('git', ['branch'], root).stdout, /harness-v1-/);
});
test('perubahan tracked belum commit: ditolak', () => {
  const root = existingProject();
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'diubah');
  const r = install(root, '--yes');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /belum di-commit/);
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), 'diubah');
});
test('project baru tanpa git: cadangan tidak perlu, service terdeteksi', () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ins-')), 'baru');
  for (const s of ['alpha', 'beta']) { gitRepo(path.join(root, 'source-code', s)); fs.writeFileSync(path.join(root, 'source-code', s, 'go.mod'), 'module x'); }
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /mode \| new/);
  assert.equal(hx(root, 'doctor').status, 0);
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'harness.config.json'), 'utf8'));
  assert.deepEqual(cfg.services, ['alpha', 'beta']);
  assert.match(fs.readFileSync(path.join(root, 'docs/_map.md'), 'utf8'), /alpha \| go/);
});
test('project baru ber-git tanpa commit: tanpa tag, tetap jalan', () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ins-')), 'baru2');
  gitRepo(root); gitRepo(path.join(root, 'source-code', 'svc'));
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(sh('git', ['tag'], root).stdout.trim(), '');
});
test('layout single: terpasang tanpa services', () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ins-')), 'mono');
  gitRepo(root); fs.writeFileSync(path.join(root, 'package.json'), '{}');
  assert.equal(install(root, '--yes', '--no-commit').status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'harness.config.json'), 'utf8')).layout, 'single');
});
test('folder installer sendiri ditolak', () => {
  const r = sh('node', [installer, path.join(here, '..'), '--yes'], here);
  assert.notEqual(r.status, 0);
});

// ---------- sisa modul lama & pasang ulang di atas v1 ----------
test('tidak ada modul executor yang dipasang, Plane dicabut (1.23.0); tidak ada .gitattributes baru', () => {
  const root = existingProject();
  assert.equal(install(root, '--yes').status, 0);
  assert.equal(fs.existsSync(path.join(root, '.gitattributes')), false);
  assert.equal(fs.existsSync(path.join(root, 'scripts/executor')), false);
  assert.equal(fs.existsSync(path.join(root, '.agents')), false);
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'harness.config.json'), 'utf8'));
  assert.equal(cfg.executor, undefined); assert.equal(cfg.plane, undefined);
});

test('pasang ulang di atas v1: sisa executor/plane dibiarkan, dilaporkan, dan datanya tidak hilang', () => {
  const root = existingProject();
  assert.equal(install(root, '--yes').status, 0);
  // meniru project yang dulu memasang modul executor dan mengisi blok config-nya
  fs.mkdirSync(path.join(root, 'scripts/executor'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/executor/executor.py'), 'milik user');
  fs.mkdirSync(path.join(root, '.agents/agents/implementer'), { recursive: true });
  fs.writeFileSync(path.join(root, '.agents/agents/implementer/agent.md'), 'milik user');
  const cp = path.join(root, 'harness.config.json');
  const cfg = JSON.parse(fs.readFileSync(cp, 'utf8'));
  cfg.executor = { enabled: true, sandbox: false }; cfg.plane = { enabled: false, project_id: 'p1', workspace: 'w' };
  fs.writeFileSync(cp, JSON.stringify(cfg, null, 2));
  sh('git', ['add', '-A'], root); sh('git', ['commit', '-qm', 'sisa modul lama'], root);
  const dry = install(root, '--dry-run');
  assert.match(dry.stdout, /DIBIARKAN[^|]*\| scripts\/executor/);
  assert.match(dry.stdout, /DIBIARKAN[^|]*\| \.agents/);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(path.join(root, 'scripts/executor/executor.py'), 'utf8'), 'milik user');
  assert.equal(fs.readFileSync(path.join(root, '.agents/agents/implementer/agent.md'), 'utf8'), 'milik user');
  const after = JSON.parse(fs.readFileSync(cp, 'utf8'));
  assert.equal(after.executor, undefined, '2.0: kunci config 1.x dibuang');
  assert.equal(after.plane, undefined);
  assert.match(r.stdout, /Catatan: sisa modul lama/);
  assert.equal(hx(root, 'doctor').status, 0);
});

test('pasang ulang di atas v1: work item, knowledge, peta, dan checks dipertahankan', () => {
  const root = existingProject();
  assert.equal(install(root, '--yes').status, 0);
  // data user setelah pemasangan pertama
  fs.mkdirSync(path.join(root, 'docs/work/2026-01-01-x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/work/2026-01-01-x/plan.md'), '---\ntitle: x\nstatus: done\nservices: [shop-api]\n---\n');
  fs.mkdirSync(path.join(root, 'docs/knowledge/shop-api'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/knowledge/shop-api/summary.md'), 'ringkasan hasil onboard');
  fs.mkdirSync(path.join(root, 'docs/discussion'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/discussion/catatan.md'), 'diskusi penting');
  fs.writeFileSync(path.join(root, 'docs/_map.md'), '# peta hasil onboard\n');
  const cp = path.join(root, 'harness.config.json');
  const cfg = JSON.parse(fs.readFileSync(cp, 'utf8'));
  cfg.checks = { 'shop-api': { lint: null, test: 'npm test' } };
  cfg.git = { default_account: 'akun-a', services: { 'shop-web': 'akun-b' } };
  fs.writeFileSync(cp, JSON.stringify(cfg, null, 2));
  sh('git', ['add', '-A'], root); sh('git', ['commit', '-qm', 'data user'], root);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(path.join(root, 'docs/work/2026-01-01-x/plan.md'), 'utf8').includes('status: done'), true);
  assert.equal(fs.readFileSync(path.join(root, 'docs/knowledge/shop-api/summary.md'), 'utf8'), 'ringkasan hasil onboard');
  assert.equal(fs.readFileSync(path.join(root, 'docs/discussion/catatan.md'), 'utf8'), 'diskusi penting');
  assert.equal(fs.readFileSync(path.join(root, 'docs/_map.md'), 'utf8'), '# peta hasil onboard\n');
  const after = JSON.parse(fs.readFileSync(cp, 'utf8'));
  assert.equal(after.checks, undefined, '2.0: checks 1.x dibuang');
  assert.equal(after.git.default_account, 'akun-a');
  assert.equal(after.git.services['shop-web'], 'akun-b');
  assert.ok(fs.existsSync(path.join(root, 'docs/topics')));
  // akun contoh tidak login di gh mesin test: hanya baris itu yang boleh GAGAL
  assert.doesNotMatch(hx(root, 'doctor').stdout.replace(/gh login untuk akun service \| GAGAL[^\n]*/, ''), /GAGAL/);
});

test('backup/ di root diabaikan otomatis; file lain yang belum di-track TIDAK ikut ter-commit', () => {
  const root = existingProject();
  fs.mkdirSync(path.join(root, 'backup'));
  fs.writeFileSync(path.join(root, 'backup', 'dump.sql'), 'rahasia');
  fs.writeFileSync(path.join(root, 'scratch.txt'), 'catatan pribadi');
  const dry = install(root, '--dry-run');
  assert.match(dry.stdout, /DIABAIKAN[^|]*\| backup/);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(sh('git', ['ls-files', 'backup', 'scratch.txt'], root).stdout.trim(), '', 'backup/ dan scratch.txt tidak boleh ter-track');
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\/backup\/$/m);
  assert.equal(sh('git', ['status', '--porcelain'], root).stdout.trim(), '?? scratch.txt');
  assert.equal(fs.readFileSync(path.join(root, 'backup', 'dump.sql'), 'utf8'), 'rahasia');
  // harness-nya sendiri tetap ter-commit
  assert.match(sh('git', ['ls-files', 'AGENTS.md', 'harness.config.json'], root).stdout, /AGENTS\.md[\s\S]*harness\.config\.json/);
});
test('--ignore: beberapa nama, dan --no-auto-ignore mematikan deteksi backup/', () => {
  const root = existingProject();
  fs.mkdirSync(path.join(root, 'arsip')); fs.writeFileSync(path.join(root, 'arsip', 'a.txt'), 'x');
  fs.mkdirSync(path.join(root, 'backup')); fs.writeFileSync(path.join(root, 'backup', 'b.txt'), 'x');
  const r = install(root, '--yes', '--ignore', 'arsip', '--no-auto-ignore');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const gi = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(gi, /^\/arsip\/$/m);
  assert.doesNotMatch(gi, /^\/backup\/$/m);
});
test('--ignore menolak path berbahaya atau direktori milik harness', () => {
  const root = existingProject();
  for (const bad of ['../x', 'a/b', 'docs', 'source-code', '*.zip']) {
    const r = install(root, '--dry-run', '--ignore', bad);
    assert.notEqual(r.status, 0, bad);
    assert.match(r.stderr, /--ignore/);
  }
});
