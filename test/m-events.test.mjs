import test from 'node:test';
import assert from 'node:assert/strict';
import { project, hx, wr, jr } from './helpers.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

const topic = '2026-01-01/demo';
function fixture() {
  const root = project({ v1: true });
  wr(root, 'docs/topics/' + topic + '/topic.md', '---\nstatus: open\n---\n# Demo');
  return { root, rows: () => readMetrics(root, jr(root, 'harness.config.json')).events };
}

test('metrics memerlukan topik unik dan bukti, data identik dihitung sekali', () => {
  const { root, rows } = fixture();
  const log = (...flags) => hx(root, 'metrics', topic, 'task', 't1', 'timeout', '--agent', 'scout', ...flags);
  assert.equal(log().status, 1);
  for (let n = 0; n < 2; n++) assert.equal(log('--evidence', 'plan.md:22').status, 0);
  assert.deepEqual(rows().map((row) => row.status), ['timeout']);
  assert.ok(!JSON.stringify(rows()).includes('plan.md'));
  wr(root, 'harness.config.json', '{"metrics":{"enabled":false}}');
  assert.equal(log('--evidence', 'plan.md:24').status, 1);
  assert.equal(hx(root, 'growth').status, 0);
  wr(root, 'harness.config.json', '{"metrics":{"auto_import":false}}');
  assert.equal(log('--evidence', 'plan.md:24').status, 0);
  wr(root, 'harness.config.json', '{"metrics":{"auto_import":"false"}}');
  assert.equal(hx(root, 'growth').status, 2);
  wr(root, 'harness.config.json', '{"metrics":{"service_agents":{"api":"lain"}}}');
  assert.equal(hx(root, 'growth').status, 2);
});

test('review mengaitkan ID temuan dengan putusan dan bukti tanpa teks mentah', async () => {
  const { root, rows } = fixture();
  const { recordOpinion, recordDraft, recordClean } = await import('../kernel/.claude/hooks/metrics-review.mjs');
  const cfg = jr(root, 'harness.config.json');
  const rec = { status: 'tuntas', temuan: [{ temuan: 'teks privat' }] };
  const run = recordOpinion(root, cfg, topic, { ok: true, rec });
  const decide = (...args) => hx(root, 'metrics', topic, 'finding', run + '-1', 'confirmed', ...args);
  assert.equal(decide('--source', 'agy').status, 1);
  assert.equal(decide('--source', 'agy', '--evidence', 'plan.md:12').status, 0);
  recordClean(root, cfg, topic, 'abc');
  recordDraft(root, cfg, topic, { ok: true, rec, file: 'agy-task-api-1.json', patchFile: 'contoh.patch' });
  const list = rows();
  const findings = list.filter((e) => e.type === 'finding');
  assert.equal(findings.length, 2);
  assert.equal(findings[0].task, findings[1].task);
  assert.equal(list.filter((e) => e.type === 'review').length, 2);
  assert.equal(list.filter((e) => e.type === 'patch').length, 1);
  assert.ok(!JSON.stringify(list).includes('teks privat'));
});

test('ingat menyimpan hit dan miss lintas penutupan tanpa menganggap fakta benar', () => {
  const { root, rows } = fixture();
  wr(root, 'docs/memory/f/contoh.md', 'hurufunik.');
  for (const q of ['hurufunik', 'tidakditemukan']) assert.equal(hx(root, 'ingat', '--topic', topic, q).status, 0);
  assert.equal(hx(root, 'topic', 'close', topic).status, 0);
  assert.deepEqual(rows().filter((e) => e.type === 'recall').map((e) => e.status), ['found', 'missed']);
  assert.ok(!JSON.stringify(rows()).includes('hurufunik'));
  assert.ok(!rows().some((e) => e.type === 'fact'));
  assert.equal(hx(root, 'metrics', topic, 'fact', 'satu', 'correct', '--evidence', 'plan.md:8').status, 0);
  assert.ok(rows().some((e) => e.type === 'fact' && e.status === 'correct'));
});

test('opsi topik tidak boleh menjadi target review. Tolak duplikasi sebelum mengizinkan push', async () => {
  const { root } = fixture();
  const { commitAll, sh } = await import('./helpers.mjs');
  const { reviewed } = await import('../kernel/.claude/hooks/review.mjs');
  const { join } = await import('node:path');
  const sha = {};
  for (const svc of ['api', 'web']) {
    const dir = join(root, 'source-code', svc);
    commitAll(dir, svc);
    sha[svc] = sh('git', ['rev-parse', 'HEAD'], dir).stdout.trim();
  }
  wr(root, 'docs/topics/2026-01-02/api/topic.md', '# api');
  for (const args of [['--topic', 'api'], ['--topic', 'api', '--topic', 'api', 'web'], ['api', 'web'], ['api', '--topic']]) {
    assert.equal(hx(root, 'review', '--clean', ...args).status, 1);
  }
  assert.equal(hx(root, 'review', '--topic', 'api', 'web', '--clean').status, 0);
  assert.equal(reviewed(root, sha.api), false);
  assert.equal(reviewed(root, sha.web), true);
});

test('dua spesialis pada tugas sama tetap terhitung dan keputusan draf memperbarui status', async () => {
  const { root } = fixture();
  const { recordDraft } = await import('../kernel/.claude/hooks/metrics-review.mjs');
  recordDraft(root, jr(root, 'harness.config.json'), topic, { ok: true, rec: { status: 'tuntas' }, file: 'draft.json', patchFile: 'draft.patch' });
  const mark = (...args) => hx(root, 'metrics', topic, ...args, '--evidence', 'plan.md:8');
  assert.equal(mark('patch', 'draft', 'modified').status, 0);
  for (const role of ['nikola-be', 'hana-fe']) assert.equal(mark('task', 'task1', 'completed', '--agent', role).status, 0);
  const result = JSON.parse(hx(root, 'growth', '--json').stdout).current;
  assert.equal(result.delegation.tasks.completed, 2);
  assert.equal(result.drafts.samples, 1);
  assert.equal(result.drafts.modified, 1);
});
