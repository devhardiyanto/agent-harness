import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { collect, review } from '../kernel/.claude/hooks/agy.mjs';
import { evaluateEdit } from '../kernel/.claude/hooks/guard.mjs';
import { apply } from '../kernel/.claude/hooks/remap.mjs';
import { archive, nodeText, use } from '../kernel/.claude/hooks/simpul.mjs';
import { commitAll, gitRepo, install, jr, rd, sh, wr } from './helpers.mjs';

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-hardening-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return fs.realpathSync(dir);
};

test('guard menolak stdin dan skema payload yang tidak valid', (t) => {
  const root = tmp(t);
  const run = (input) => spawnSync(process.execPath, [
    fileURLToPath(new URL('../kernel/.claude/hooks/guard.mjs', import.meta.url)),
  ], { cwd: root, input });
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'echo valid' } };
  for (const input of ['', '{', '[]', 'null', '{}', JSON.stringify({ ...payload, tool_input: [] }),
    JSON.stringify({ ...payload, tool_input: { command: 12 } })]) {
    assert.equal(run(input).status, 2, input);
  }
  assert.equal(run(JSON.stringify(payload)).status, 0);
});

test('guard memeriksa path tujuan melalui tautan direktori', (t) => {
  const root = tmp(t);
  const hidden = path.join(root, '.secrets');
  fs.mkdirSync(hidden);
  fs.symlinkSync(hidden, path.join(root, 'alias'), 'junction');
  assert.equal(evaluateEdit(root, { tool_input: { file_path: 'alias/baru.txt' } }).ok, false);
});

test('agy menyaring diff lama, batas service, dan file yang berubah', (t) => {
  const root = tmp(t);
  const svc = path.join(root, 'source-code/api');
  gitRepo(svc);
  const marker = 'ghp_' + 'x'.repeat(30);
  wr(svc, 'src/deleted-token.txt', marker);
  wr(svc, 'src/file with spaces.txt', 'sebelum');
  commitAll(svc);
  sh('git', ['switch', '-c', 'review'], svc);
  fs.rmSync(path.join(svc, 'src/deleted-token.txt'));
  wr(svc, 'src/file with spaces.txt', 'sesudah');
  wr(svc, 'private/notes.txt', 'internal');
  commitAll(svc);
  const cfg = { layout: 'multi-repo', services_dir: 'source-code', second_opinion: { allow_paths: { api: ['src/**'] } } };
  const c = collect(root, cfg, 'api');
  assert.equal(c.ok, true, c.reason);
  assert.deepEqual(c.files.map((f) => f.rel), ['src/file with spaces.txt']);
  assert.doesNotMatch(c.diff, /deleted-token|private\/notes|ghp_/);
  wr(root, 'docs/topic/topic.md', marker);
  const unexpectedSpawn = () => assert.fail('topik sensitif harus diblokir sebelum memanggil agy');
  const topic = { dir: path.join(root, 'docs/topic') };
  assert.equal(review(root, cfg, { topic, svc: 'api', spawn: unexpectedSpawn }).ok, false);
  wr(root, 'docs/topic/topic.md', 'tujuan aman');
  const spawn = () => ({ status: 1, stdout: JSON.stringify({ response: '{"temuan":[]}' }) });
  assert.equal(review(root, cfg, { topic, svc: 'api', spawn }).rec.status, 'gagal');
});

test('remap mengembalikan perubahan saat indeks gagal dan mencatat konflik nama', (t) => {
  const root = tmp(t);
  const first = { src: 'docs/old.md', to: 'docs/_legacy/new.md', legacy: true, date: '2026-01-01' };
  const second = { src: 'docs/drop.md', remove: true };
  wr(root, first.src, 'lama');
  wr(root, first.to, 'sudah ada');
  wr(root, second.src, 'sampah');
  fs.mkdirSync(path.join(root, 'docs/_legacy/INDEX.md'));
  assert.throws(() => apply(root, { moves: [first, second] }), /INDEX\.md/);
  assert.equal(rd(root, first.src), 'lama');
  assert.equal(rd(root, second.src), 'sampah');
  assert.equal(fs.existsSync(path.join(root, 'docs/_legacy/new-2.md')), false);
  fs.rmdirSync(path.join(root, 'docs/_legacy/INDEX.md'));
  apply(root, { moves: [first, second] });
  assert.equal(rd(root, 'docs/_legacy/new-2.md'), 'lama');
  assert.match(rd(root, 'docs/_legacy/INDEX.md'), /new-2\.md/);
});

test('simpul menolak path bertingkat dan arsip yang sudah ada', (t) => {
  const root = tmp(t);
  const text = nodeText({ isi: 'fakta' });
  wr(root, 'docs/memory/lain.md', text);
  wr(root, 'docs/memory/f/fakta.md', text);
  wr(root, 'docs/memory/_arsip/fakta.md', 'arsip lama');
  assert.equal(use(root, {}, '../lain').ok, false);
  assert.equal(archive(root, {}, 'fakta').ok, false);
  assert.equal(rd(root, 'docs/memory/_arsip/fakta.md'), 'arsip lama');
  assert.equal(rd(root, 'docs/memory/f/fakta.md'), text);
});

test('installer membatasi penghapusan dan commit tanpa mengambil data user', (t) => {
  const root = tmp(t);
  gitRepo(root);
  wr(root, 'README.md', 'awal');
  wr(root, '.gitignore', '/.claude/hooks/knowledge.mjs\n');
  commitAll(root);
  const initial = install(root, '--yes', '--in-place');
  assert.equal(initial.status, 0, initial.stderr);
  assert.equal(sh('git', ['cat-file', '-e', 'HEAD:.claude/hooks/guard.mjs'], root).status, 0, initial.stdout);
  assert.notEqual(sh('git', ['cat-file', '-e', 'HEAD:.claude/hooks/knowledge.mjs'], root).status, 0);
  assert.ok(fs.existsSync(path.join(root, '.claude/hooks/knowledge.mjs')));
  const manifest = '.claude/harness.manifest.json';
  const owned = jr(root, manifest);
  owned.files.push('docs/topics/catatan.md', '.claude/hooks/../../keep.txt', '.claude/rules/obsolete.md');
  wr(root, manifest, JSON.stringify(owned));
  wr(root, '.claude/rules/obsolete.md', 'lama');
  commitAll(root, 'manifest lama');
  const before = sh('git', ['rev-parse', 'HEAD'], root).stdout;
  wr(root, 'keep.txt', 'staged');
  wr(root, 'docs/topics/catatan.md', 'belum di-stage');
  assert.equal(sh('git', ['add', '--', 'keep.txt'], root).status, 0);
  const result = install(root, '--update', '--force', '--yes', '--in-place', '--allow-dirty');
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(sh('git', ['rev-parse', 'HEAD'], root).stdout, before, result.stdout);
  const committed = sh('git', ['show', '--format=', '--name-only', 'HEAD'], root).stdout;
  assert.match(committed, /obsolete\.md/);
  assert.doesNotMatch(committed, /keep\.txt|catatan\.md/);
  assert.equal(rd(root, 'keep.txt'), 'staged');
  assert.equal(rd(root, 'docs/topics/catatan.md'), 'belum di-stage');
  assert.match(sh('git', ['diff', '--cached', '--name-only'], root).stdout, /keep\.txt/);
  assert.equal(fs.existsSync(path.join(root, '.claude/rules/obsolete.md')), false);
});
