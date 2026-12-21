import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

const cfg = {
  harness_version: '2.9.0', services_dir: 'apps', services: ['api', 'web'],
  metrics: { service_agents: { api: 'nikola-be', web: 'hana-fe' } },
};
const sensitive = 'pesan-pribadi-12345';
const timestamp = new Date(Date.now() - 60000).toISOString();
const user = (uuid, content = sensitive) => ({ type: 'user', uuid, message: { role: 'user', content } });
const assistant = (id, content, extra) => ({ type: 'assistant', message: { id, content, ...extra } });
const tool = (id, name, input) => ({ type: 'tool_use', id, name, input });
const output = (id, failed = false) => user('out-' + id, [{ type: 'tool_result', tool_use_id: id, is_error: failed, content: sensitive }]);

function fixture(t, rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'metrik-mb-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'session.jsonl');
  const json = rows.map((row) => typeof row === 'string' ? row : JSON.stringify({ timestamp, sessionId: sensitive, ...row }));
  fs.writeFileSync(file, json.join('\r\n'));
  const run = () => collectTranscript(root, cfg, '2026-01-01/' + sensitive, file);
  return { root, file, run, events: () => readMetrics(root, cfg).events };
}

test('M-B: pisahkan pesan manusia, abaikan hasil tool dan ringkasan, hitung token per message.id sekali', async (t) => {
  const usage = { input_tokens: 31, output_tokens: 8, cache_creation_input_tokens: 999 };
  const { root, run, events } = fixture(t, [
    user('1'), user('2', [{ type: 'text', text: sensitive }]), user('2'), output('x'),
    { ...user('3'), isMeta: true }, { ...user('4'), isSidechain: true }, { ...user('5'), agentId: 'sub' },
    { ...user('6'), isCompactSummary: true }, { ...user('7'), isSynthetic: true }, user('8', '<task-notification>abc'),
    assistant('u', [], { usage }), assistant('u', [], { usage }), assistant('v', []),
    '{', 'null', { ...user('9'), timestamp: 'oops' },
  ]);
  const report = await run();
  assert.equal(report.invalid, 3);
  assert.equal(report.counts.message, 2);
  assert.equal(report.counts.usage, 1);
  assert.equal(report.failed, 0);
  await run();
  assert.equal(events().length, 3);
  const tokens = events().find((e) => e.type === 'usage');
  assert.equal(tokens.input_tokens, 31);
  assert.equal(tokens.output_tokens, 8);
  assert.equal(tokens.at, timestamp);
  const dir = path.join(root, '.claude/state/metrics');
  const disk = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.ok(!JSON.stringify([report, disk]).includes(sensitive));
});

test('M-B: Agent/Task dibedakan menurut hasil terstruktur dan ID percobaan', async (t) => {
  const row = (id, status) => ({ ...output(id, status !== 'completed'), toolUseResult: { status, totalDurationMs: 44 } });
  const { run, events } = fixture(t, [
    assistant('1', ['a', 'b', 'c', 'd', 'e'].map((id) => tool(id, id === 'a' ? 'Task' : 'Agent', { subagent_type: 'scout' }))),
    row('a', 'timeout'), row('b', 'failed'), row('c', 'cancelled'), row('d', 'completed'),
  ]);
  const report = await run();
  assert.equal(report.pending, 1);
  assert.deepEqual(events().map((e) => e.status).sort(), ['cancelled', 'completed', 'failed', 'timeout']);
  assert.equal(new Set(events().map((e) => e.task)).size, 4);
  assert.ok(events().every((e) => e.agent === 'scout' && e.duration_ms === 44));
});

test('M-B: edit sukses di service sesuai konfigurasi, migrasi mengutamakan DBA, agen tak dikenal tetap terpisah', async (t) => {
  const edit = (id, file, agentType, failed = false) => [
    { ...assistant(id, [tool(id, 'Edit', { file_path: file, new_string: sensitive })]), agentType }, output(id, failed),
  ];
  const { run, events } = fixture(t, [
    ...edit('a', 'apps/api/index.ts', 'nikola-be'), ...edit('b', 'apps/web/index.ts', 'nikola-be'),
    ...edit('c', 'apps/api/migrations/1.sql', 'nikola-be'), ...edit('d', 'apps/api/migrations/2.sql', 'freya-dba'),
    ...edit('e', 'apps/api/x.js', undefined), ...edit('f', 'apps/api/x.js', 'nikola-be', true),
    ...edit('g', 'docs/plan.md', 'nikola-be'), ...edit('h', 'apps/web/../../docs/file', 'hana-fe'),
    ...edit('i', 'apps/api/.github/workflows/ci.yml', 'kofi-ops'),
  ]);
  assert.equal((await run()).counts.edit, 6);
  assert.deepEqual(events().map((e) => e.status).sort(), ['matched', 'matched', 'matched', 'mismatch', 'mismatch', 'unknown']);
  assert.equal(events().find((e) => e.status === 'unknown').agent, 'unknown');
});

test('M-B: sumber tak terbaca ditolak tanpa membocorkan path', async (t) => {
  const { root } = fixture(t, []);
  for (const file of [root, path.join(root, sensitive + '.jsonl')]) {
    await assert.rejects(collectTranscript(root, cfg, 'topik', file), (e) => !e.message.includes(sensitive) && /transcript/.test(e.message));
  }
});

test('M-B: hasil tanpa is_error, tugas latar, retensi dan pesan yang tidak lengkap', async (t) => {
  const { run, events } = fixture(t, [
    { ...user('lama'), timestamp: new Date(Date.now() - 100 * 86400000).toISOString() },
    { ...user('besok'), timestamp: new Date(Date.now() + 86400000).toISOString() },
    assistant('start', [tool('a', 'Agent', {}), tool('b', 'Agent', {}), tool('c', 'Agent', {})]),
    user('hasil', [{ type: 'tool_result', tool_use_id: 'a', content: sensitive }]),
    { ...output('b'), toolUseResult: { status: 'async_launched' } },
    user('kosong', [{ type: 'tool_result', tool_use_id: 'c' }]),
  ]);
  const report = await run();
  assert.equal(report.pending, 2);
  assert.equal(events().length, 1);
  assert.equal(events()[0].status, 'completed');
});
