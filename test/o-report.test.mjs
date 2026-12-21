import test from 'node:test';
import assert from 'node:assert/strict';
import { project, wr, hx, jr } from './helpers.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';
import { recordMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

const now = new Date(2026, 4, 15, 15);
function report(events, extra = {}) {
  const at = now.toISOString();
  const rows = events.map((e) => ({ at, topic: 'privat', session: 's1', source: 'transcript', ...e }));
  return summarize([], rows, { now, sections: [], days: 1, ...extra }).delegation;
}

test('O-G pisahkan kecocokan transkrip, atribusi alat dan kesesuaian edit', () => {
  const events = [
    { type: 'link', agent: 'lucia-rv', status: 'matched', task: 'a' },
    { type: 'link', agent: 'kofi-ops', status: 'missing', task: 'b' },
    { type: 'link', agent: 'unknown', status: 'unknown', task: 'c' },
    { type: 'activity', agent: 'lucia-rv', status: 'bash' },
    { type: 'activity', agent: 'main', status: 'read' },
    { type: 'activity', agent: 'unknown', status: 'write' },
    { type: 'edit', agent: 'unknown', status: 'unknown' },
    { type: 'edit', agent: 'kofi-ops', status: 'mismatch' },
    { type: 'usage', agent: 'main', input_tokens: 50, output_tokens: 0 },
    { type: 'usage', agent: 'lucia-rv', input_tokens: 100 },
  ];
  const d = report(events);
  assert.equal(d.links.percent, 33.33);
  assert.equal(d.activity.attributed_percent, 66.67);
  assert.equal(d.edits.classified_percent, 50);
  assert.equal(d.edits.percent, 0);
  assert.equal(d.input_tokens.total, 150);
  assert.deepEqual(d.by_agent.map((a) => a.agent), ['kofi-ops', 'lucia-rv', 'main', 'unknown']);
  assert.equal(d.by_agent[1].activity.bash, 1);
  assert.equal(d.by_agent[1].output_tokens.total, null);
  assert.equal(d.by_agent[2].output_tokens.total, 0);
  assert.equal(d.by_agent[3].edits.percent, null);
  assert.equal(report(events, { agent: 'main' }).input_tokens.total, 50);
  assert.equal(report(events, { agent: 'unknown' }).links.matched, 0);
  assert.equal(report([], {}).links.percent, null);
});

test('O-G tampilkan peluncuran tanpa hasil terpisah dari tugas yang terbukti selesai', () => {
  const start = { type: 'launch', task: 'a', agent: 'scout', status: 'pending' };
  const end = { ...start, type: 'task', status: 'completed', duration_ms: 1700 };
  const d = report([start, end, { ...start, session: 's2' }, { ...start, agent: 'kofi-ops' }, { ...start, topic: 'beda' }]);
  assert.deepEqual(d.launches, { samples: 4, pending: 3, running: 0, unverified: 3 });
  assert.equal(d.tasks.samples, 1);
  assert.equal(d.duration_ms.total, 1700);
  assert.equal(d.by_agent[0].duration_ms.total, null);
  assert.equal(d.by_agent[1].completed, 1);
  assert.equal(d.by_agent[1].launches.pending, 2);
});

test('O-G doctor dan growth membedakan kosong, aktif, rusak dan nonaktif tanpa memaparkan catatan', () => {
  const root = project({ v1: true });
  const cfg = jr(root, 'harness.config.json');
  const health = () => {
    const row = JSON.parse(hx(root, 'doctor', '--json').stdout).find((x) => x.cek === 'metrik lokal');
    assert.doesNotMatch(row.catatan, /privat/);
    return row;
  };
  assert.match(health().catatan, /belum ada catatan/);
  assert.match(hx(root, 'growth').stdout, /metrics inspect/);
  const event = { type: 'activity', id: 'x', topic: 'privat', status: 'bash', agent: 'main', source: 'transcript' };
  assert.ok(recordMetrics(root, cfg, [event]));
  assert.equal(health().hasil, 'OK');
  const cli = hx(root, 'growth', '--json');
  assert.doesNotMatch(cli.stdout, /privat/);
  const json = JSON.parse(cli.stdout);
  assert.equal(json.installed_version, cfg.harness_version);
  assert.equal(json.current.delegation.by_agent[0].activity.bash, 1);
  assert.match(hx(root, 'growth', '--agent', 'main').stdout, /\| main \| 1 \|/);
  wr(root, '.claude/state/metrics/2000-01.jsonl', 'privat\n');
  assert.equal(health().hasil, 'PERINGATAN');
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, metrics: { enabled: false } }));
  assert.match(health().catatan, /nonaktif/);
});
