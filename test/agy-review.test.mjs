import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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

test('base review memakai ref lokal, remote, lalu default remote jika base tidak diberikan', (t) => {
  const { root, repo, topic, cfg } = fixture(t);
  const git = (...args) => {
    const result = sh('git', args, repo);
    assert.equal(result.status, 0, result.stderr);
  };
  const run = (base) => review(root, cfg, {
    topic, svc: 'api', base, bin: 'fixture-agy',
    spawn: () => output({ temuan: [] }),
  });

  git('update-ref', 'refs/remotes/origin/main', 'main');
  git('update-ref', 'refs/remotes/origin/staging', 'main');
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/staging');
  assert.equal(run().rec.base, 'main');
  git('branch', '-D', 'main');
  assert.equal(run().rec.base, 'origin/main');
  git('update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal(run().rec.base, 'origin/staging');
  assert.equal(jr(topic.dir, 'agy-review-api.json').base, 'origin/staging');
  git('update-ref', 'refs/remotes/origin/production', 'refs/remotes/origin/staging');
  const preferred = { ...cfg, knowledge_check: { ...cfg.knowledge_check, baseline: { api: 'production' } } };
  const byConfig = review(root, preferred, { topic, svc: 'api', bin: 'fixture-agy', spawn: () => output({ temuan: [] }) });
  assert.equal(byConfig.rec.base, 'origin/production', 'patokan service dipakai bila --base kosong');
  assert.equal(review(root, preferred, { topic, svc: 'api', base: 'origin/staging', bin: 'fixture-agy', spawn: () => output({ temuan: [] }) }).rec.base, 'origin/staging');

  const invalid = (base) => review(root, cfg, {
    topic, svc: 'api', base, bin: 'fixture-agy',
    spawn: () => assert.fail('CLI dipanggil meski base tidak valid'),
  });
  assert.deepEqual(invalid('x'), {
    ok: false,
    reason: 'base bukan referensi commit yang valid; dicoba: x, origin/x',
  });
  git('update-ref', '-d', 'refs/remotes/origin/staging');
  assert.match(invalid().reason, /dicoba: main, origin\/main, origin\/staging$/);
});

test('output terstruktur didahulukan dan awalan lokasi dibuang', (t) => {
  const { root, topic, cfg } = fixture(t);
  const findings = [{ severity: 'MINOR', lokasi: 'kode/src/math.js:3', temuan: 'Contoh.' }];
  const result = review(root, cfg, {
    topic, svc: 'api', bin: 'fixture-agy',
    spawn(_exe, _argv, options) {
      assert.equal(options.windowsHide, true);
      return { status: 0, stdout: JSON.stringify({
        response: 'Teks bebas.',
        structured_output: { temuan: findings },
      }) };
    },
  });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.rec.status, 'tuntas');
  assert.deepEqual(jr(topic.dir, 'agy-review-api.json').temuan, [
    { ...findings[0], lokasi: 'src/math.js:3' },
  ]);
});

test('CLI memilih topik dengan kata biasa atau id dan menolak kueri seri', (t) => {
  const { root, cfg } = fixture(t);
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, services: ['api'] }));
  const selected = '2026-11-10/skema-whitelabel-whatsapp';
  wr(root, `docs/topics/${selected}/topic.md`, '# Skema whitelabel whatsapp\n');
  wr(root, 'docs/topics/2026-11-09/panduan-whatsapp/topic.md', '# Panduan whatsapp\n');
  const log = path.join(root, 'agy-invocations');
  const bin = path.join(root, 'fixture-agy.cjs');
  wr(root, 'fixture-agy.cjs', `
    require('node:fs').appendFileSync(${JSON.stringify(log)}, 'dipanggil\\n');
    console.log(JSON.stringify({ structured_output: { temuan: [] } }));
  `);
  const script = fileURLToPath(new URL('../kernel/.claude/hooks/harness.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, 'agy-review', ...args], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, HARNESS_AGY_BIN: bin },
  });
  const fallback = run('whitelabel', 'whatsapp', 'api');
  assert.equal(fallback.status, 0, fallback.stderr);
  assert.match(fallback.stdout.split('\n')[0], /base: main → .*skema-whitelabel-whatsapp/);

  const exact = run(selected, 'api', '--base', 'main', '--audit');
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(jr(root, `docs/topics/${selected}/agy-audit-api.json`).mode, 'audit');

  const tied = run('tentang', 'whatsapp', 'api');
  assert.equal(tied.status, 1);
  assert.match(tied.stderr, /topik ambigu/);
  assert.match(tied.stderr, /\| skor \| lokasi \| status \| judul \|/);
  assert.match(tied.stderr, /panduan-whatsapp/);
  assert.match(tied.stderr, /skema-whitelabel-whatsapp/);
  const empty = run('tanpahasil', 'api');
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /tidak ada topik yang cocok/);
  assert.match(run('whatsapp', 'salah').stderr, /Service: api/);
  assert.equal(rd(root, 'agy-invocations'), 'dipanggil\ndipanggil\n');
});
