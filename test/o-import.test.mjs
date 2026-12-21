import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { project, hx, wr } from './helpers.mjs';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

const topic = '2026-12-10/contoh';
const sessionId = 'c0ffee00-0102-0304-0506-070809101112';
const timestamp = new Date(Date.now() - 5000).toISOString();
const secret = 'teks-privat-tidak-boleh-keluar';
const rows = (list) => list.map((r) => JSON.stringify({ sessionId, timestamp, ...r })).join('\n');
const tool = (id, name, input) => ({ type: 'tool_use', id, name, input });
const use = (part, usage) => ({ type: 'assistant', message: { id: part.id, content: [part], usage } });
const result = (id, toolUseResult) => ({
  type: 'user', toolUseResult, message: { content: [{ type: 'tool_result', tool_use_id: id, content: secret }] },
});
const start = (id, agentId, role = 'nikola-be') => [
  use(tool(id, 'Agent', { subagent_type: role, prompt: secret })),
  result(id, { agentId, isAsync: true, status: 'async_launched', outputFile: secret, totalTokens: 99999 }),
];
const child = (agentId, list) => rows(list.map((row) => ({ agentId, ...row })));
const sub = (id) => sessionId + '/subagents/agent-' + id + '.jsonl';
const cfg = { metrics: { path_agents: { 'api/ui': 'hana-fe', 'root/ui': 'hana-fe' } }, services_dir: 'src/apps', services: ['api'] };

function fixture(t, list, options = cfg) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'o-test-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const file = path.join(root, sessionId + '.jsonl');
  fs.writeFileSync(file, rows(list));
  return {
    root, file, events: () => readMetrics(root, options).events,
    run: (inspect = false) => collectTranscript(root, options, topic, file, { withSubagents: true, inspect }),
  };
}

test('O-H dua spesialis asinkron, tanpa prompt anak, hitung token per pesan dan pisahkan peluncuran', async (t) => {
  const duplicate = use(tool('dupe', 'Read'), { input_tokens: 5 });
  const { root, run, events } = fixture(t, [
    { type: 'user', uuid: 'user1', message: { content: secret } },
    duplicate, ...start('call1', 'a1', 'lucia-rv'), ...start('call2', 'a2', 'kofi-ops'),
    { type: 'system', subtype: 'task_notification', taskId: 'a1', status: 'completed', duration_ms: 44 },
  ]);
  for (const id of ['a1', 'a2']) wr(root, sub(id), child(id, [
    { type: 'user', uuid: id, message: { content: secret } },
    duplicate, use(tool(id, 'Bash', { command: secret }), { input_tokens: 6, output_tokens: 3 }),
  ]));
  const info = await run(true);
  assert.equal(fs.existsSync(path.join(root, '.claude')), false);
  assert.equal(info.matched, 2);
  assert.equal(info.pending, 1);
  assert.equal(info.counts.task, 1);
  assert.equal(info.counts.message, 1);
  assert.deepEqual(info.activity, { bash: 2, read: 1, write: 0 });
  assert.deepEqual(info.tokens, { input: 17, output: 6 });
  assert.equal(info.duplicates, 4);
  const first = await run();
  await run();
  assert.equal(events().length, first.recorded);
  assert.equal(events().filter((e) => e.type === 'launch').length, 2);
  assert.equal(events().find((e) => e.type === 'task').duration_ms, 44);
  assert.deepEqual(events().filter((e) => e.status === 'bash').map((e) => e.agent).sort(), ['kofi-ops', 'lucia-rv']);
  assert.doesNotMatch(JSON.stringify([info, events()]), new RegExp(secret + '|' + sessionId));
});

test('O-H tautan hilang bisa dilengkapi saat impor ulang, berkas asing dan ID rancu tidak dibaca', async (t) => {
  const { root, run, events } = fixture(t, [
    ...start('a', 'x'), ...start('b', 'x'), ...start('c', '../y'), ...start('d', 'z'), ...start('e', 'q'),
  ]);
  const sample = [use(tool('write1', 'Write'))];
  wr(root, sub('x'), child('x', sample));
  wr(root, sub('q'), child('q', [...sample, { ...sample[0], sessionId: 'asing' }]));
  wr(root, sub('lain'), child('lain', sample));
  const first = await run();
  assert.equal(first.unknown, 4);
  assert.equal(first.missing, 1);
  assert.equal(first.activity.write, 0);
  wr(root, sub('z'), child('z', sample));
  assert.equal((await run()).matched, 1);
  assert.equal(events().filter((e) => e.type === 'link').length, 5);
  assert.equal(events().filter((e) => e.status === 'missing').length, 0);
});

test('O-H direktori anak berupa symlink tidak diikuti', async (t) => {
  const { root, run } = fixture(t, start('a', 'x'));
  wr(root, 'luar/agent-x.jsonl', child('x', [use(tool('read', 'Read'))]));
  fs.mkdirSync(path.join(root, sessionId));
  fs.symlinkSync(path.join(root, 'luar'), path.join(root, sessionId, 'subagents'), 'junction');
  assert.equal((await run()).unknown, 1);
});

for (const layout of ['single', 'multi-repo']) test('O-H atribusi edit ' + layout + ' dengan aturan jalur dan batas root', async (t) => {
  const prefix = layout === 'single' ? '' : 'src/apps/api/';
  const { root, run, events } = fixture(t, start('a', 'child', 'hana-fe'), { ...cfg, layout });
  const files = [prefix + 'ui/page.ts', prefix + 'migrations/a.sql', '../ui/page.ts', 'docs/topics/plan.md'];
  wr(root, sub('child'), child('child', files.flatMap((file_path, i) => [use(tool('e' + i, 'Edit', { file_path })), result('e' + i)])));
  assert.equal((await run()).counts.edit, 2);
  assert.deepEqual(events().filter((e) => e.type === 'edit').map((e) => e.status).sort(), ['matched', 'mismatch']);
});

test('O-H CLI terpasang menginspeksi lalu mengimpor hanya sesi pilihan', (t) => {
  const root = project({ v1: true });
  const home = path.join(root, 'home');
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => { if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = old; });
  const dir = path.join(home, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  wr(root, 'docs/topics/' + topic + '/topic.md', '# Uji');
  wr(dir, sessionId + '.jsonl', rows(start('call', 'x')));
  wr(dir, sub('x'), child('x', [use(tool('r', 'Read'))]));
  const probe = hx(root, 'metrics', 'inspect', '--json');
  assert.equal(probe.status, 0, probe.stderr);
  assert.equal(JSON.parse(probe.stdout).sessions[0].matched, 1);
  assert.equal(readMetrics(root, cfg).events.length, 0);
  const args = ['metrics', topic, '--session', sessionId.slice(0, 8)];
  assert.equal(hx(root, ...args, '--all').status, 1);
  const basic = hx(root, ...args);
  assert.equal(JSON.parse(basic.stdout).recorded, 0);
  for (let n = 0; n < 2; n++) {
    const imp = hx(root, ...args, '--with-subagents');
    assert.equal(imp.status, 0, imp.stderr);
    assert.equal(JSON.parse(imp.stdout).matched, 1);
  }
  const growth = JSON.parse(hx(root, 'growth', '--json').stdout).current.delegation;
  assert.equal(growth.links.matched, 1);
  assert.equal(growth.launches.pending, 1);
  assert.equal(growth.activity.read, 1);
});

test('O-H tugas latar tidak selesai karena teks, notifikasi asing atau hasil gabungan', async (t) => {
  const combined = result('b', { status: 'completed', agentId: 'x' });
  combined.message.content.push(...result('c').message.content);
  const { run, events } = fixture(t, [
    use(tool('a', 'Task', { run_in_background: true })), result('a', { agentId: 'x' }),
    { type: 'task-notification', agentId: 'x', sessionId: 'lain', status: 'completed' },
    use(tool('b', 'Task')), use(tool('c', 'Task')), combined,
  ]);
  const r = await run();
  assert.equal(r.pending, 3);
  assert.equal(r.counts.task, 0);
  assert.equal(events().filter((e) => e.type === 'launch').length, 1);
});
