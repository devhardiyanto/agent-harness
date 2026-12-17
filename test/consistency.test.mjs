import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { here, sh, hx, project, gitRepo, commitAll, rd, wr, jr, install } from './helpers.mjs';
import { newTopic, closeTopic, useTopic, findTopic } from '../kernel/.claude/hooks/topics.mjs';
import { helperFor, plan } from '../kernel/.claude/hooks/gitauth.mjs';

const config = 'harness.config.json';
function configure(root, changes) {
  wr(root, config, JSON.stringify({ ...jr(root, config), ...changes }));
}
test('update mengenali apps/api, mengabaikan folder bawaan dan menjaga rule khusus', () => {
  const root = project({ v1: true });
  configure(root, { services_dir: 'apps' });
  fs.renameSync(path.join(root, 'source-code'), path.join(root, 'apps'));
  gitRepo(path.join(root, 'apps/baru'));
  gitRepo(path.join(root, 'source-code/salah'));
  wr(root, '.claude/rules/svc-web.md', 'aturan khusus');
  sh('git', ['add', '-u'], root);
  sh('git', ['commit', '-qm', 'konfigurasi'], root);
  const r = install(root, '--yes', '--update', '--force');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(jr(root, config).services.sort(), ['api', 'baru', 'web']);
  for (const name of ['api', 'baru']) assert.ok(rd(root, `.claude/rules/svc-${name}.md`).includes(`"apps/${name}/**"`));
  assert.equal(rd(root, '.claude/rules/svc-web.md'), 'aturan khusus');
  assert.match(rd(root, '.gitignore'), /^\/apps\/$/m);
});

test('doctor dan installer mendiagnosis konfigurasi tanpa menimpanya', () => {
  const root = project({ v1: true });
  for (const [value, field] of [['{', 'harness.config.json'], ['{"services_dir":1}', 'services_dir'],
    ['{"services":[{}]}', 'services'], ['{"second_opinion":{"agy":"false"}}', 'second_opinion.agy']]) {
    wr(root, config, value);
    const r = hx(root, 'doctor', '--json');
    assert.equal(r.status, 2, r.stderr);
    assert.ok(JSON.parse(r.stdout).some((row) => row.hasil === 'GAGAL' && row.catatan.includes(field)));
    assert.notEqual(install(root, '--update', '--force', '--yes', '--allow-dirty').status, 0);
    assert.equal(rd(root, config), value);
  }
});

test('slug ganda memerlukan tanggal, buka ulang membersihkan indeks dan tanggal tutup', () => {
  const root = project({ v1: true });
  for (const date of ['2026-01-01', '2026-01-02']) newTopic(root, 'sama', { date });
  configure(root, { second_opinion: { agy: true } });
  for (const args of [['topic', 'use', 'sama'], ['topic', 'close', 'sama'], ['agy-review', 'sama', 'api'], ['agy-task', 'sama', 'api', 'contoh']]) {
    assert.match(hx(root, ...args).stderr, /ambigu/);
  }
  const id = '2026-01-01/sama';
  const index = 'docs/memory/INDEX.md';
  assert.ok(closeTopic(root, id, { date: '2026-01-03' }).ok);
  assert.ok(useTopic(root, id).reopened);
  assert.doesNotMatch(rd(root, index), /sama/);
  assert.doesNotMatch(rd(root, 'docs/topics/' + id + '/topic.md'), /^closed:/m);
  closeTopic(root, id, { date: '2026-01-04' });
  assert.match(rd(root, index), /2026-01-04/);
  assert.equal(findTopic(root, '2026-01-02/sama').status, 'open');
});

test('status HTTPS mengikuti helper yang benar-benar dikonfigurasi', () => {
  const root = project();
  const dir = path.join(root, 'source-code/api');
  const cfg = { services_dir: 'source-code', services: ['api'], git: { default_account: 'contoh' } };
  const status = () => plan(root, cfg)[0].status;
  const key = 'credential.https://github.com.helper';
  sh('git', ['remote', 'add', 'origin', 'https://github.com/org/api.git'], dir);
  sh('git', ['config', 'harness.account', 'contoh'], dir);
  assert.equal(status(), 'belum terpasang');
  for (const value of ['', helperFor('contoh')]) sh('git', ['config', '--add', key, value], dir);
  assert.equal(status(), 'terpasang');
  sh('git', ['config', '--add', key, ''], dir);
  assert.equal(status(), 'belum terpasang');
});

test('knowledge menampilkan baseline sejak bootstrap dan menjaga umur tak diketahui di cache', () => {
  const root = project({ v1: true });
  commitAll(path.join(root, 'source-code/api'));
  assert.match(hx(root, 'knowledge', 'api').stdout, /belum ada .* main@\w{7} \(cadangan\) /);
  wr(root, 'docs/knowledge/api/summary.md', '# Tanpa commit');
  hx(root, 'knowledge');
  hx(root, 'knowledge', 'web');
  assert.equal(jr(root, '.claude/state/knowledge.json').api, 'unknown');
  assert.match(hx(root, 'doctor').stdout, /umur tidak terbaca: api/);
});

test('growth mengurutkan menurut tanggal penutupan dan tidak menganggap kosong sebagai nol', () => {
  const root = project({ v1: true });
  for (const [day, closed, count] of [['01', '06', '4'], ['02', '04', '2'], ['03', '05', '']]) {
    const date = '2026-01-' + day;
    const topic = newTopic(root, 'uji', { date });
    wr(topic.dir, 'summary.md', `---\nkoreksi: ${count}\n---\n`);
    closeTopic(root, date + '/uji', { date: '2026-01-' + closed });
  }
  assert.match(hx(root, 'growth').stdout, /4, 2 · rata-rata 3\.0/);
});

test('review membedakan gagal, tidak tuntas dan nol temuan', () => {
  const root = project({ v1: true });
  const api = path.join(root, 'source-code/api');
  commitAll(api);
  wr(api, 'package.json', '{"scripts":{}}');
  const topic = newTopic(root, 'uji');
  configure(root, { second_opinion: { agy: true } });
  const run = (body, ...flags) => {
    wr(root, 'fake.cjs', body);
    return spawnSync(process.execPath, [path.join(root, '.claude/hooks/harness.mjs'), 'agy-review', 'uji', 'api', ...flags],
      { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, HARNESS_AGY_BIN: path.join(root, 'fake.cjs') } });
  };
  assert.equal(run('process.exit(1)').status, 1);
  assert.equal(run('').status, 1);
  for (const item of [null, {}, { severity: 'OTHER', lokasi: 'a:1', temuan: 'x' }]) {
    const result = run(`console.log(JSON.stringify({structured_output:{temuan:[${JSON.stringify(item)}]}}))`);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(jr(topic.dir, 'agy-review-api.json').status, 'tidak tuntas');
  }
  assert.equal(run('console.log(JSON.stringify({structured_output:{temuan:[]}}))').status, 0);
  assert.equal(run('process.exit(1)', '--legacy-exit').status, 0);
});

test('--no-pull melewati installer dan tetap menyinkronkan root', () => {
  const root = project({ v1: true });
  const base = path.dirname(root);
  const origin = path.join(base, 'origin.git');
  const git = (...args) => {
    const result = sh('git', args, root);
    assert.equal(result.status, 0, result.stderr);
  };
  git('branch', '-M', 'main');
  git('clone', '--bare', root, origin);
  git('remote', 'add', 'origin', origin);
  wr(root, 'remote.md', 'sinkron\n');
  git('add', 'remote.md');
  git('commit', '-m', 'uji sinkronisasi');
  git('push', 'origin', 'main');
  git('reset', '--keep', 'HEAD~1');
  const result = hx(root, 'update', '--no-pull', '--no-plugin');
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /--no-pull melewati pull installer/);
  assert.equal(rd(root, 'remote.md').trim(), 'sinkron');
});

test('panduan review mencakup staged, unstaged, commit dan daftar file baru', () => {
  const root = project();
  const guide = rd(here, '../kernel/.claude/agents/lucia-rv.md');
  wr(root, 'README.md', 'regresi staged\n');
  sh('git', ['add', 'README.md'], root);
  assert.equal(sh('git', ['diff'], root).stdout, '');
  assert.match(sh('git', ['diff', '--cached'], root).stdout, /regresi staged/);
  wr(root, 'baru.txt', 'file baru');
  assert.match(sh('git', ['ls-files', '--others', '--exclude-standard'], root).stdout, /baru.txt/);
  for (const command of ['git diff <base>...HEAD', 'git diff --cached', 'git diff', 'git ls-files --others --exclude-standard']) {
    assert.ok(guide.includes('`' + command + '`'), command);
  }
  assert.match(guide, /dilewati/);
});
