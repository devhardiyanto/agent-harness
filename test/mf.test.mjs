import test from 'node:test';
import assert from 'node:assert/strict';
import { project, wr, hx, jr } from './helpers.mjs';
import { today } from '../kernel/.claude/hooks/lib.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';
import { metricHash, recordMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

const time = new Date(2026, 4, 15, 15);
const topic = '2026-01-01/contoh';
const row = (type, status, task, source = 'manual', agent = 'unknown') => ({
  type, status, task, agent, source, topic: metricHash(topic), at: time.toISOString(), version: '2.9.0',
});
const report = (events, extra = {}) => summarize([], events, { days: 7, sections: [], now: time, ...extra });

test('M-F nol sampel, edit lintas service dan percobaan berbeda untuk tugas berulang', () => {
  assert.equal(report([]).delegation.edits.percent, null);
  assert.equal(report([]).review.agy.findings.percent, null);
  const events = ['matched', 'mismatch', 'unknown'].map((s) => row('edit', s, s));
  events.push(row('task', 'timeout', 't1'), row('task', 'retry', 't1'), row('task', 'completed', 't1'));
  const d = report(events).delegation;
  assert.equal(d.edits.percent, 50);
  assert.equal(d.edits.unknown, 1);
  assert.equal(d.tasks.timeout, 1);
  assert.equal(d.tasks.samples, 3);
  assert.equal(d.input_tokens.total, null);
});

test('M-F putusan terakhir per temuan, draf dan fakta. Pisahkan sumber dan data yang belum diverifikasi', () => {
  const r = report([
    row('finding', 'unverified', 'a', 'agy'), row('finding', 'confirmed', 'a', 'agy'),
    row('finding', 'rejected', 'b', 'agy'), row('finding', 'unverified', 'c', 'agy'),
    row('finding', 'rejected', 'a', 'lucia'), row('review', 'failed', 'd', 'agy'),
    row('escape', 'confirmed', 'sha-issue', 'lucia'),
    row('patch', 'generated', 'p', 'agy'), row('patch', 'modified', 'p', 'agy'), row('patch', 'discarded', 'q', 'agy'),
    row('fact', 'missed', 'f1'), row('fact', 'correct', 'f2'), row('fact', 'unverified', 'f3'),
    row('recall', 'found', 'r'), row('pattern', 'matched', 'pattern1'),
  ]);
  assert.equal(r.review.agy.findings.percent, 50);
  assert.equal(r.review.agy.findings.unverified, 1);
  assert.equal(r.review.agy.runs.failed, 1);
  assert.equal(r.review.lucia.findings.percent, 0);
  assert.equal(r.review.lucia.escapes.confirmed, 1);
  assert.equal(r.drafts.acceptance_percent, 50);
  assert.equal(r.drafts.generated, 0);
  assert.equal(r.memory.facts.percent, 50);
  assert.equal(r.memory.recalls.hit_percent, 100);
  assert.equal(r.patterns.percent, 100);
});

test('M-F filter agent dan periode lokal tidak tumpang tindih', () => {
  const events = [row('task', 'timeout', 'a', 'manual', 'scout'), row('task', 'failed', 'b')];
  events.push({ ...events[0], at: new Date(2026, 4, 8, 12).toISOString(), status: 'completed' });
  const r = report(events, { agent: 'scout' });
  assert.equal(r.events, 1);
  assert.equal(r.delegation.tasks.timeout, 1);
  assert.equal(report(events, { offset: 7 }).delegation.tasks.completed, 1);
});

test('M-F CLI terpasang memisahkan pesan teramati, intervensi dan koreksi. JSON hanya agregat', () => {
  const root = project({ v1: true });
  const dir = 'docs/topics/' + topic;
  wr(root, dir + '/topic.md', `---\nstatus: closed\nclosed: ${today()}\n---\n# Topik privat`);
  wr(root, dir + '/summary.md', '---\nkoreksi: 0\n---\n');
  wr(root, 'docs/topics/2026-01-01/lama/topic.md', '---\nstatus: closed\n---\n');
  const cfg = jr(root, 'harness.config.json');
  assert.ok(recordMetrics(root, cfg, ['a', 'b', 'c'].map((id) => ({ topic, type: 'message', id, source: 'transcript' }))));
  const json = (...args) => {
    const result = hx(root, 'growth', '--json', ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /Topik privat|contoh|plan.md/);
    return JSON.parse(result.stdout);
  };
  const t = json('--days', '7').current.topics;
  assert.equal(t.undated_all, 1);
  assert.equal(t.interventions.observed_mean, 2);
  assert.equal(t.interventions.mean, null);
  assert.equal(t.corrections.mean, 0);
  assert.equal(hx(root, 'metrics', topic, 'interventions', '4', '--evidence', 'plan.md:12').status, 0);
  const comparison = json('--compare');
  assert.equal(comparison.current.topics.interventions.above_target, 1);
  assert.equal(comparison.previous.topics.closed, 0);
  for (const section of ['review', 'memory', 'knowledge']) {
    assert.equal(json('--' + section).current.delegation, undefined);
  }
  assert.equal(json('--agent', 'scout').current.events, 0);
  for (const args of [['--days', '0'], ['--days', '46', '--compare'], ['--agent', 'invalid'], ['--arsip', 'x', '--json']]) {
    assert.equal(hx(root, 'growth', ...args).status, 1);
  }
});

test('target delegasi perlu cukup sampel terklasifikasi. Nilai tepat 90 persen lulus', () => {
  const events = Array.from({ length: 9 }, (_, i) => row('edit', 'matched', String(i)));
  assert.equal(report(events).delegation.edits.goal, 'belum cukup data');
  events.push(row('edit', 'mismatch', 'beda'));
  assert.equal(report(events).delegation.edits.goal, 'tercapai');
  events.push(row('edit', 'unknown', 'lain'));
  assert.equal(report(events).delegation.edits.goal, 'belum cukup data');
});

test('M-F impor CLI dua kali tetap satu pesan dan token tidak bocor ke output', () => {
  const root = project({ v1: true });
  wr(root, 'docs/topics/' + topic + '/topic.md', '# Contoh');
  const timestamp = new Date().toISOString();
  const rows = [
    { type: 'user', uuid: 'satu', timestamp, message: { content: 'pesan rahasia' } },
    { type: 'assistant', timestamp, message: { id: 'dua', content: [], usage: { input_tokens: 25 } } },
  ];
  wr(root, 'data.jsonl', rows.map((r) => JSON.stringify(r)).join('\n'));
  for (let i = 0; i < 2; i++) {
    const r = hx(root, 'metrics', topic, '--transcript', 'data.jsonl');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /pesan rahasia/);
  }
  const result = JSON.parse(hx(root, 'growth', '--json').stdout);
  assert.equal(result.current.events, 2);
  assert.equal(result.current.delegation.input_tokens.total, 25);
  assert.equal(result.current.delegation.output_tokens.total, null);
});
