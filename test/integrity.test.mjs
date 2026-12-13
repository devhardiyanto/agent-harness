import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { commitAll, gitRepo, here, install, jr, rd, sh, wr } from './helpers.mjs';
import { DEFAULT_CONFIG, today } from '../kernel/.claude/hooks/lib.mjs';
import { nodeText, splitPlan, splitApply, use } from '../kernel/.claude/hooks/simpul.mjs';
import { doctorStatus, updateRoot } from '../scripts/harness-update.mjs';

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integritas-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function git(root, ...args) {
  const r = sh('git', args, root);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function repo(t) {
  const root = temp(t);
  gitRepo(root);
  wr(root, '.gitignore', '/ops/private.md\n/.claude/hooks/guard.mjs\n');
  commitAll(root);
  return root;
}

test('instalasi menjaga file lokal di folder lama, termasuk ignored', (t) => {
  const root = repo(t);
  for (const f of ['ops/local.md', 'ops/private.md', '.claude/agents/sendiri.md']) wr(root, f, 'lokal');
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr);
  for (const f of ['ops/local.md', 'ops/private.md', '.claude/agents/sendiri.md']) {
    assert.equal(rd(root, f), 'lokal');
    assert.equal(git(root, 'ls-files', '--', f), '');
  }
});

for (const update of [false, true]) test(`benturan lokal sebelum mutasi (update=${update})`, (t) => {
  const root = repo(t);
  if (update) assert.equal(install(root, '--yes').status, 0);
  const file = '.claude/hooks/guard.mjs';
  wr(root, file, 'perubahan lokal');
  wr(root, 'ops/local.md', 'tetap');
  const args = update ? ['--update', '--force'] : [];
  const before = git(root, 'show-ref');
  const dry = install(root, '--dry-run', ...args);
  const real = install(root, '--yes', ...args);
  assert.match(dry.stdout, /guard\.mjs/);
  assert.notEqual(real.status, 0);
  assert.equal(rd(root, file), 'perubahan lokal');
  assert.equal(git(root, 'show-ref'), before);
  assert.ok(!fs.existsSync(path.join(root, '.harness-staging')));
});

test('pakai mempertahankan metadata asing, komentar, teks bebas dan CRLF', (t) => {
  const root = temp(t);
  const f = 'docs/memory/f/abc.md';
  const raw = '---\r\n# catatan\r\nextra: a\r\nkuat: 2\r\ndipakai: 2000-01-01\r\n---\r\nFakta.  \r\nTerkait: contoh';
  wr(root, f, raw);
  assert.equal(use(root, DEFAULT_CONFIG, 'abc').ok, true);
  assert.equal(rd(root, f), raw.replace('kuat: 2', 'kuat: 3').replace('2000-01-01', today()));
});

for (const size of [1000, 1001, 1021]) test(`pecah memvalidasi ukuran akhir ${size} sebelum publikasi`, (t) => {
  const root = temp(t);
  const file = 'docs/memory/MEMORY.md';
  const overhead = nodeText({ asal: 'MEMORY.md', isi: '' }).length;
  const text = '- fakta kecil\n- ' + 'x'.repeat(size - overhead) + '\n';
  wr(root, file, text);
  const plan = splitPlan(root, DEFAULT_CONFIG);
  if (size === 1000) {
    assert.ok(plan.ok);
    splitApply(root, DEFAULT_CONFIG, plan);
    assert.equal(rd(root, `docs/memory/f/${plan.rows[1].slug}.md`).length, size);
  } else {
    assert.equal(plan.ok, false);
    assert.match(plan.reason, /1000/);
    assert.equal(rd(root, file), text);
    assert.ok(!fs.existsSync(path.join(root, 'docs/memory/f')));
  }
});

function oldRoot(t, missing = false) {
  const root = temp(t);
  gitRepo(root);
  assert.equal(install(root, '--yes', '--in-place').status, 0);
  const config = jr(root, 'harness.config.json');
  if (missing) config.services = ['hilang'];
  config.update.autoPush = true;
  wr(root, 'harness.config.json', JSON.stringify(config));
  wr(root, '.claude/harness.version', JSON.stringify({ version: '2.6.2' }));
  commitAll(root);
  const remote = temp(t);
  git(root, 'clone', '--bare', root, remote);
  git(root, 'remote', 'add', 'origin', remote);
  return { root, remote, head: git(root, 'rev-parse', 'HEAD') };
}

for (const failure of ['doctor', 'commit', 'push']) test(`update gagal pada ${failure} dan remote tetap`, (t) => {
  const { root, remote, head } = oldRoot(t, failure === 'doctor');
  if (failure !== 'doctor') {
    const hook = failure === 'commit' ? path.join(root, '.git/hooks/pre-commit') : path.join(remote, 'hooks/pre-receive');
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  const result = updateRoot(root, { pull: false });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.match(result.error, new RegExp(failure, 'i'));
  assert.equal(git(remote, 'rev-parse', 'main'), head);
  assert.equal(git(root, 'rev-parse', 'HEAD') === head, failure === 'commit');
});

test('--all melaporkan kegagalan dan tetap memproses root berikutnya', (t) => {
  const a = oldRoot(t, true);
  const b = oldRoot(t);
  const home = temp(t);
  wr(home, 'projects.json', JSON.stringify({ projects: [a.root, b.root] }));
  const r = spawnSync(process.execPath, [path.join(here, '../scripts/harness-update.mjs'), '--all', '--no-plugin', '--no-pull'], {
    encoding: 'utf8', env: { ...process.env, HARNESS_HOME: home },
  });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /doctor: GAGAL/);
  assert.notEqual(git(b.remote, 'rev-parse', 'main'), b.head);
  assert.equal(git(a.remote, 'rev-parse', 'main'), a.head);
});

test('doctor harus berhasil dengan laporan valid tanpa baris gagal', () => {
  for (const stdout of ['', 'rusak', '{}', '[]', '[{}]', '[{"cek":"git","hasil":"GAGAL"}]']) {
    assert.match(doctorStatus({ status: 0, stdout }), /^GAGAL/);
  }
  const stdout = '[{"cek":"git","hasil":"OK"}]';
  assert.match(doctorStatus({ status: null, stdout }), /^GAGAL/);
  assert.equal(doctorStatus({ status: 0, stdout }), 'OK');
});

test('rollback kedua berhenti sebelum menjalankan revert lagi', (t) => {
  const { root } = oldRoot(t);
  assert.ok(updateRoot(root, { pull: false }).ok);
  assert.ok(updateRoot(root, { rollback: true }).ok);
  const head = git(root, 'rev-parse', 'HEAD');
  assert.match(updateRoot(root, { rollback: true }).error, /sudah dibatalkan/);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
});

test('benturan file untracked dan komponen tracked di luar manifest berhenti sebelum tag', (t) => {
  const root = repo(t);
  wr(root, 'AGENTS.md', 'lokal');
  assert.match(install(root, '--yes').stderr, /benturan.*AGENTS.md/);
  assert.equal(rd(root, 'AGENTS.md'), 'lokal');
  fs.unlinkSync(path.join(root, 'AGENTS.md'));
  assert.equal(install(root, '--yes').status, 0);
  const manifest = '.claude/harness.manifest.json';
  const previous = jr(root, manifest);
  const file = '.claude/agents/scout.md';
  previous.files = previous.files.filter((f) => f !== file);
  wr(root, manifest, JSON.stringify(previous));
  wr(root, file, 'milik pengguna');
  commitAll(root);
  const before = git(root, 'show-ref');
  assert.match(install(root, '--yes', '--update', '--force').stderr, /benturan.*scout.md/);
  assert.equal(git(root, 'show-ref'), before);
  assert.equal(rd(root, file), 'milik pengguna');
});
