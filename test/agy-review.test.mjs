import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { review } from '../kernel/.claude/hooks/agy.mjs';
import { commitAll, gitRepo, jr, rd, sh, wr } from './helpers.mjs';

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-review-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'source-code/api');
  gitRepo(repo);
  wr(repo, 'src/math.js', 'export const add = (a, b) => a + b;\n');
  wr(repo, 'internal.txt', 'fixture internal lama\n');
  commitAll(repo);
  assert.equal(sh('git', ['switch', '-c', 'review'], repo).status, 0);
  wr(repo, 'src/math.js', 'export const add = (a, b) => a - b;\n');
  commitAll(repo);
  wr(repo, 'internal.txt', 'fixture internal baru\n');
  const topic = { dir: path.join(root, 'docs/topics/example') };
  wr(topic.dir, 'topic.md', '# Periksa fungsi penjumlahan\n');
  const cfg = {
    layout: 'multi-repo',
    services_dir: 'source-code',
    second_opinion: {
      agy: true,
      allow_paths: { api: ['src/**'] },
      model: 'review-model',
      model_audit: 'audit-model',
      timeout_s: 5,
    },
  };
  return { root, repo, topic, cfg };
}

const output = (response, denied_actions = []) => ({
  status: 0,
  stdout: JSON.stringify({ response: JSON.stringify(response), denied_actions }),
});

test('agy-review audit menyerahkan snapshot terbatas dan menyimpan laporan', (t) => {
  const { root, repo, topic, cfg } = fixture(t);
  const findings = [{ severity: 'MAJOR', lokasi: 'src/math.js:1', temuan: 'Penjumlahan berubah menjadi pengurangan.' }];
  let workspace;
  const result = review(root, cfg, {
    topic, svc: 'api', mode: 'audit', bin: 'fixture-agy',
    spawn(exe, argv, opts) {
      workspace = opts.cwd;
      assert.equal(exe, 'fixture-agy');
      assert.notEqual(fs.realpathSync(workspace), fs.realpathSync(repo));
      assert.equal(opts.timeout, 65_000);
      assert.equal(argv[argv.indexOf('--model') + 1], 'audit-model');
      const schema = JSON.parse(fs.readFileSync(argv[argv.indexOf('--json-schema') + 1], 'utf8'));
      assert.deepEqual(schema.required, ['temuan']);
      assert.match(rd(workspace, 'diff.patch'), /a - b/);
      assert.doesNotMatch(rd(workspace, 'diff.patch'), /internal/);
      assert.equal(rd(workspace, 'kode/src/math.js'), rd(repo, 'src/math.js'));
      assert.equal(rd(workspace, 'topic.md'), rd(topic.dir, 'topic.md'));
      assert.equal(fs.existsSync(path.join(workspace, 'kode/internal.txt')), false);
      return output({ temuan: findings });
    },
  });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.rec.status, 'tuntas');
  assert.equal(result.rec.model, 'audit-model');
  assert.deepEqual(result.rec.temuan, findings);
  assert.deepEqual(jr(topic.dir, 'agy-audit-api.json'), result.rec);
  assert.equal(fs.existsSync(path.dirname(workspace)), false);
});

test('agy-review melaporkan penolakan dan perubahan di workspace sementara', (t) => {
  const { root, repo, topic, cfg } = fixture(t);
  let workspace;
  const result = review(root, cfg, {
    topic, svc: 'api', bin: 'fixture-agy',
    spawn(_exe, _argv, opts) {
      workspace = opts.cwd;
      wr(workspace, 'kode/src/math.js', 'perubahan CLI tiruan\n');
      return output({ temuan: [] }, [{ action: 'Shell' }]);
    },
  });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.rec.status, 'tidak tuntas');
  assert.deepEqual(result.rec.ditolak_agy, ['Shell']);
  assert.deepEqual(result.rec.mencoba_menulis, ['kode/src/math.js']);
  assert.match(rd(repo, 'src/math.js'), /a - b/);
  assert.equal(fs.existsSync(path.dirname(workspace)), false);
});

test('agy-review membersihkan workspace saat CLI gagal dimulai atau timeout', (t) => {
  const { root, topic, cfg } = fixture(t);
  for (const code of ['ENOENT', 'ETIMEDOUT']) {
    let workspace;
    const result = review(root, cfg, {
      topic, svc: 'api', bin: 'fixture-agy',
      spawn(_exe, _argv, opts) {
        workspace = opts.cwd;
        return { error: Object.assign(new Error(code), { code }) };
      },
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, code === 'ENOENT' ? /tidak ditemukan/ : /ETIMEDOUT/);
    assert.equal(fs.existsSync(path.dirname(workspace)), false);
    assert.equal(fs.existsSync(path.join(topic.dir, 'agy-review-api.json')), false);
  }
});
