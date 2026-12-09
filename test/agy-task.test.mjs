import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { args, checkModels, modelFor } from '../kernel/.claude/hooks/agy.mjs';
import { task } from '../kernel/.claude/hooks/agy-task.mjs';
import { commitAll, gitRepo, jr, rd, sh, wr } from './helpers.mjs';

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-task-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'source-code/api');
  gitRepo(repo);
  wr(repo, 'src/ada.js', 'export const nilai = 1;\n');
  wr(repo, 'src/hapus.js', 'export const hapus = true;\n');
  wr(repo, 'src/.env', 'fixture\n');
  wr(repo, 'src/rahasia.txt', 'token = "' + 'rahasia-tiruan' + '"\n');
  wr(repo, 'src/biner', Buffer.from([255, 254, 1]));
  wr(repo, 'src/node_modules/temp.js', 'fixture\n');
  wr(repo, 'src/tautan', 'fixture tautan Git\n');
  const staged = sh('git', ['add', '--all'], repo);
  assert.equal(staged.status, 0, staged.stderr);
  const blob = sh('git', ['hash-object', 'src/tautan'], repo).stdout.trim();
  const symlink = sh('git', ['update-index', '--cacheinfo', `120000,${blob},src/tautan`], repo);
  assert.equal(symlink.status, 0, symlink.stderr);
  const committed = sh('git', ['commit', '-qm', 'awal'], repo);
  assert.equal(committed.status, 0, committed.stderr);
  wr(repo, 'src/ada.js', 'export const nilai = 2;\n');
  wr(repo, 'src/belum-terlacak.js', 'fixture\n');
  const id = '2026-11-10/uji-tugas';
  const topic = { dir: path.join(root, 'docs/topics', id) };
  wr(topic.dir, 'topic.md', '# Uji tugas\n');
  const cfg = {
    layout: 'multi-repo', services_dir: 'source-code', services: ['api'],
    second_opinion: { agy: true, model: 'model-umum', model_task: 'model-tugas', allow_paths: { api: ['src/**'] } },
  };
  return { root, repo, cfg, topic, id };
}

const instruction = 'Ubah src/ada.js:1 dan ikuti pola berkas tersebut.';
const ok = { status: 0, stdout: JSON.stringify({ response: 'Draf siap.', denied_actions: [] }) };

test('agy-task mengemas perubahan salinan sebagai patch yang dapat diterapkan', (t) => {
  const { root, repo, topic, cfg } = fixture(t);
  const statusBefore = sh('git', ['status', '--porcelain'], repo).stdout;
  let workspace;
  const r = task(root, cfg, { topic, svc: 'api', instruction, bin: 'fixture-agy',
    spawn(_bin, argv, options) {
      workspace = options.cwd;
      assert.equal(path.relative(root, workspace).startsWith('..'), true);
      assert.equal(argv.includes('--json-schema'), false);
      assert.equal(argv[argv.indexOf('--model') + 1], 'model-tugas');
      assert.match(argv.at(-1), /src\/ada\.js:1/);
      assert.equal(rd(workspace, 'src/ada.js'), 'export const nilai = 2;\n');
      for (const file of ['.git', 'src/.env', 'src/rahasia.txt', 'src/biner', 'src/node_modules', 'src/belum-terlacak.js', 'src/tautan']) {
        assert.equal(fs.existsSync(path.join(workspace, file)), false, file);
      }
      wr(workspace, 'src/ada.js', 'export const nilai = 3;\n');
      wr(workspace, 'src/baru dengan spasi.js', 'export const baru = true;\n');
      fs.rmSync(path.join(workspace, 'src/hapus.js'));
      return ok;
    },
  });
  assert.equal(r.rec.status, 'tuntas', r.rec.alasan);
  assert.equal(r.rec.ringkasan, 'Draf siap.');
  assert.equal(r.rec.patch, 'agy-task-api-1.patch');
  assert.deepEqual(jr(topic.dir, 'agy-task-api-1.json'), r.rec);
  const patch = fs.readFileSync(r.patchFile, 'utf8');
  assert.match(patch, /a\/src\/ada\.js/);
  assert.match(patch, /b\/src\/baru dengan spasi\.js/);
  assert.match(patch, /a\/src\/hapus\.js/);
  const applied = sh('git', ['apply', '--check', r.patchFile], repo);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(sh('git', ['status', '--porcelain'], repo).stdout, statusBefore);
  assert.equal(rd(repo, 'src/ada.js'), 'export const nilai = 2;\n');
  assert.equal(fs.existsSync(path.join(repo, 'src/baru dengan spasi.js')), false);
  assert.equal(fs.existsSync(path.dirname(workspace)), false);
});

test('agy-task mencatat exit gagal dan timeout tanpa menerbitkan perubahan parsial', (t) => {
  const { root, topic, cfg } = fixture(t);
  const scenarios = [
    [{ status: 1, stdout: ok.stdout }, /exit 1/],
    [{ status: null, error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) }, /batas waktu/],
    [ok, /hasil yang tidak diizinkan/],
  ];
  for (const [[reply, reason], n] of scenarios.map((item, index) => [item, index + 1])) {
    let workspace;
    const r = task(root, cfg, { topic, svc: 'api', instruction,
      spawn(_bin, _argv, options) {
        workspace = options.cwd;
        wr(workspace, 'src/.env', 'fixture hasil yang tidak boleh diekspor\n');
        return reply;
      },
    });
    assert.equal(r.rec.status, 'gagal');
    assert.match(r.rec.alasan, reason);
    assert.equal(r.rec.patch, null);
    assert.equal(fs.existsSync(path.join(topic.dir, `agy-task-api-${n}.patch`)), false);
    assert.equal(jr(topic.dir, `agy-task-api-${n}.json`).status, 'gagal');
    assert.equal(fs.existsSync(path.dirname(workspace)), false);
  }
});

test('agy-task melalui CLI aktif hanya saat dikonfigurasi dan guard menolak agy langsung', async (t) => {
  const { root, topic, id, cfg } = fixture(t);
  const script = fileURLToPath(new URL('../kernel/.claude/hooks/harness.mjs', import.meta.url));
  const bin = path.join(root, 'fixture-agy.cjs');
  wr(root, 'fixture-agy.cjs', `
    require('node:fs').writeFileSync('src/tambahan.js', 'export const tambahan = true;\\n');
    console.log(${JSON.stringify(ok.stdout)});
  `);
  const cli = ['agy-task', id, 'api', instruction];
  const run = () => spawnSync(process.execPath, [script, ...cli], {
    cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, HARNESS_AGY_BIN: bin },
  });
  assert.equal(run().status, 2);
  assert.equal(fs.existsSync(path.join(topic.dir, 'agy-task-api-1.json')), false);
  wr(root, 'harness.config.json', JSON.stringify(cfg));
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /agy task api: tuntas/);
  assert.equal(jr(topic.dir, 'agy-task-api-1.json').patch, 'agy-task-api-1.patch');
  const { evaluateBash } = await import('../kernel/.claude/hooks/guard.mjs');
  const allowed = (command) => evaluateBash(root, { deny_commands: [] }, { tool_input: { command }, cwd: root }).ok;
  assert.equal(allowed('agy -p "kerjakan tugas"'), false);
  assert.equal(allowed('node .claude/hooks/harness.mjs agy-task contoh api "tugas mekanis"'), true);
});

test('model task memakai model umum sebagai fallback dan diperiksa bersama model lain', () => {
  const cfg = { second_opinion: { model: 'umum', model_audit: 'audit', model_task: 'tugas' } };
  assert.equal(modelFor({ second_opinion: { model: 'umum' } }, 'task'), 'umum');
  assert.deepEqual(args(cfg, null, 'instruksi', 'task').slice(-4), ['--model', 'tugas', '-p', 'instruksi']);
  assert.deepEqual(checkModels(cfg, 'umum\naudit'), ['model_task "tugas" tidak ada di agy models']);
});

test('ringkasan agy-task menyimpan rujukan service tanpa akar salinan', (t) => {
  const { root, cfg, topic } = fixture(t);
  const response = [
    '[perubahan](file:///C:/Users/profil%20lokal/AppData/Local/Temp/harness-agy-task-AB12/salinan/src/ada.js#L1-L5)',
    'Juga /tmp/harness-agy-task-CD34/salinan/src/hapus.js:1.',
    String.raw`Terakhir C:\Users\profil lokal\Temp\harness-agy-task-EF56\salinan\src\baru.js:2.`,
  ].join('\n');
  const r = task(root, cfg, { topic, svc: 'api', instruction,
    spawn: () => ({ status: 0, stdout: JSON.stringify({ response }) }),
  });
  assert.equal(r.rec.status, 'tuntas', r.rec.alasan);
  assert.equal(jr(topic.dir, 'agy-task-api-1.json').ringkasan,
    '[perubahan](src/ada.js#L1-L5)\nJuga src/hapus.js:1.\nTerakhir src/baru.js:2.');
});
