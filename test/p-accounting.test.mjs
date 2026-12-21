import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { readMetrics, recordMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';

const session = 'sesi-privat';
const topic = 'topik-privat';
const at = new Date(Date.now() - 60000).toISOString();
const cfg = { harness_version: '2.11.0', metrics: { enabled: true }, services: ['api'] };
function fixture(t, rows, settings = cfg) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p-accounting-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const file = path.join(root, session + '.jsonl');
  fs.writeFileSync(file, rows.map((row) => JSON.stringify({ sessionId: session, timestamp: at, ...row })).join('\n'));
  const run = (inspect = false) => collectTranscript(root, settings, topic, file, { inspect, withSubagents: true });
  const read = () => readMetrics(root, settings).events;
  return { root, run, read, growth: () => summarize([], read(), { days: 3, sections: [] }).delegation };
}
const part = (id, name, input) => ({ id, name, input, type: 'tool_use' });
const assistant = (id, content, usage) => ({ type: 'assistant', message: { id, content, usage } });
const result = (id, toolUseResult) => ({
  type: 'user', toolUseResult, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: false }] },
});

test('P-C pisahkan duplikat, pertahankan nilai pertama jika bertentangan dan isi cache yang kosong', async (t) => {
  const readTool = part('baca', 'Read');
  const { run, growth, read } = fixture(t, [
    assistant('m', [readTool], { input_tokens: 0, output_tokens: 50 }),
    assistant('m', [readTool], { input_tokens: 0, output_tokens: 50, cache_read_input_tokens: 123, cache_creation_input_tokens: 4 }),
    assistant('m', [], { output_tokens: 99 }),
    assistant('n', [], { cache_read_input_tokens: 10, input_tokens: -10, output_tokens: '30' }),
  ]);
  const probe = await run(true);
  assert.deepEqual(probe.tokens, { input: 0, output: 50 });
  assert.deepEqual(probe.cache, { read: 133, creation: 4 });
  assert.deepEqual(probe.dedup, { message: 1, tool: 1, overlap: 0, conflict: 1 });
  assert.equal(probe.duplicates, 3);
  assert.equal(read().length, 0);
  await run();
  await run();
  assert.equal(read().length, 3);
  assert.deepEqual(growth().cache_read_input_tokens, { samples: 2, total: 133 });
  assert.deepEqual(growth().by_agent[0].cache_creation_input_tokens, { samples: 1, total: 4 });
});

test('P-B peran bawaan, plugin, alias dan metadata kosong dipisah, running memerlukan bukti', async (t) => {
  const roles = ['Explore', 'plugin:privat', 'backend', undefined, 'privat', 'hana-fe'];
  const status = ['completed', 'running', 'async_launched', 'timeout', 'cancelled', 'failed'];
  const { run, growth, read } = fixture(t, roles.flatMap((role, i) => [
    assistant('t' + i, [part('t' + i, 'Agent', { subagent_type: role })]),
    result('t' + i, { status: status[i], isAsync: true, agentId: 'id' + i }),
  ]));
  const res = await run();
  assert.deepEqual(res.identities, { specialist: 1, alias: 1, builtin: 1, plugin: 1, missing: 1, unrecognized: 1 });
  assert.deepEqual(res.lifecycle, { completed: 1, failed: 1, timeout: 1, cancelled: 1, running: 1, unverified: 1 });
  assert.equal(res.agents['nikola-be'], 1);
  assert.deepEqual(growth().identities, res.identities);
  assert.deepEqual(growth().launches, { samples: 6, pending: 2, running: 1, unverified: 1 });
  assert.doesNotMatch(JSON.stringify([read(), res]), /privat/);
});

for (const [dir, services] of [['source-code', 16], ['src/apps', 8], ['repos', 3]]) {
  test('P-D pisahkan alat tulis dan edit sukses dengan ' + services + ' service', async (t) => {
    const settings = { ...cfg, services_dir: dir, services: Array.from({ length: services }, (_, i) => 'svc' + i) };
    const service = dir + '/svc' + (services - 1);
    const paths = [service + '/privat.go', 'docs/topics/privat.md', '.claude/agents/privat.md', 'luar.xyz', '../luar.go', service + '/test.php'];
    const { run, read, growth } = fixture(t, paths.flatMap((file_path, i) => [
      assistant('m' + i, [part('e' + i, 'Edit', { file_path })]), result('e' + i, { status: i === 5 ? 'failed' : 'success' }),
    ]), settings);
    const r = await run();
    assert.equal(r.activity.write, 6);
    assert.deepEqual(r.writes, { source: 2, documentation: 1, metadata: 1, other: 2 });
    assert.equal(r.counts.edit, 1);
    assert.deepEqual(growth().writes, r.writes);
    assert.doesNotMatch(JSON.stringify([read(), r]), /privat/);
  });
}

test('P-G impor ulang melengkapi catatan 2.10.0 tanpa menimpa input atau menggandakan baris', async (t) => {
  const { root, run, read } = fixture(t, [assistant('m', [], { input_tokens: 99, cache_read_input_tokens: 12 })]);
  const old = { topic, at, session, source: 'transcript', agent: 'main', type: 'usage', id: JSON.stringify([session, 'usage', 'm']), input_tokens: 3 };
  assert.ok(recordMetrics(root, { harness_version: '2.10.0' }, [old]));
  assert.equal(read()[0].cache_read_input_tokens, undefined);
  await run();
  await run();
  assert.equal(read().length, 1);
  assert.equal(read()[0].version, '2.10.0');
  assert.equal(read()[0].input_tokens, 3);
  assert.equal(read()[0].cache_read_input_tokens, 12);
  for (const e of [{ category: 'privat' }, { identity: 'privat' }, { cache_read_input_tokens: -10 }]) {
    assert.equal(recordMetrics(root, cfg, [{ ...old, ...e }]), false);
  }
});
