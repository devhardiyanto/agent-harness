import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { project, wr, hx, commitAll } from './helpers.mjs';
import { runGit } from '../kernel/.claude/hooks/lib.mjs';

test('R-06 runGit menjaga cwd, env, batas buffer dan status gagal', () => {
  const root = project();
  const args = ['config', '--get', 'test.value'];
  const env = { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'test.value', GIT_CONFIG_VALUE_0: 'contoh' };
  assert.deepEqual(runGit(root, args, { env }), { status: 0, stdout: 'contoh\n', stderr: '' });
  wr(root, 'large.txt', 'a'.repeat(2 ** 21));
  commitAll(root);
  const show = ['show', 'HEAD:large.txt'];
  assert.ok(runGit(root, show, { maxBuffer: 1024 }).stdout.length < 2 ** 21);
  assert.equal(runGit(root, show, { maxBuffer: 2 ** 22 }).stdout.length, 2 ** 21);
  assert.equal(runGit(root, ['rev-parse', '--is-inside-work-tree']).stdout.trim(), 'true');
  const failed = runGit(root, ['rev-parse', '--verify', 'refs/heads/missing']);
  assert.notEqual(failed.status, 0);
  assert.ok(failed.stderr);
});

test('R-08 agy-review memilih topik unik, agy-task hanya menerima kecocokan persis', (t) => {
  const root = project({ v1: true });
  const api = path.join(root, 'source-code/api');
  commitAll(api);
  wr(api, 'package.json', '{"version":"1.0.0"}');
  wr(root, 'harness.config.json', JSON.stringify({ services: ['api'], second_opinion: { agy: true } }));
  for (const name of ['fitur-kursi', 'fitur-meja']) wr(root, 'docs/topics/2026-01-01/' + name + '/topic.md', '# ' + name);
  const old = process.env.HARNESS_AGY_BIN;
  t.after(() => {
    if (old === undefined) delete process.env.HARNESS_AGY_BIN;
    else process.env.HARNESS_AGY_BIN = old;
  });
  process.env.HARNESS_AGY_BIN = path.join(root, 'stub.cjs');
  wr(root, 'stub.cjs', 'console.log(JSON.stringify({structured_output:{temuan:[]}}))');
  for (const [query, code, message] of [
    ['fitur-kursi', 0, /tuntas .*fitur-kursi\/agy-review-api.json/],
    ['kursi', 0, /tuntas .*fitur-kursi\/agy-review-api.json/],
    ['fitur', 1, /topik ambigu; pilih tanggal\/slug yang tepat: fitur/],
    ['hilang', 1, /tidak ada topik yang cocok: hilang/],
    ['2026-01-02/fitur-kursi', 1, /topik tidak ditemukan atau ambigu/],
  ]) {
    const result = hx(root, 'agy-review', query, 'api');
    assert.equal(result.status, code, result.stderr + result.stdout);
    assert.match(code ? result.stderr : result.stdout, message);
  }
  const task = hx(root, 'agy-task', 'kursi', 'api', 'contoh');
  assert.equal(task.status, 1);
  assert.match(task.stderr, /topik kursi tidak ditemukan atau ambigu/);
});
