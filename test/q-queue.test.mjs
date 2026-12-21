import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';

const timestamp = new Date(Date.now() - 10000).toISOString();
const early = new Date(Date.parse(timestamp) - 1000).toISOString();
function launch(id, tool = 't' + id) {
  return [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', id: tool, input: { subagent_type: 'scout' } }] } },
    { type: 'user', toolUseResult: { agentId: id, status: 'async_launched' }, message: { content: [{ type: 'tool_result', tool_use_id: tool }] } },
  ];
}
function queue(id, status = 'completed', operation = 'enqueue', tool = 't' + id) {
  const ref = tool ? '<tool-use-id>' + tool + '</tool-use-id>' : '';
  const content = '<task-notification><task-id>' + id + '</task-id>' + ref + '<status>' + status + '</status><result>privat</result></task-notification>';
  return { type: 'queue-operation', operation, content };
}
async function inspect(t, rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'sesi.jsonl');
  fs.writeFileSync(file, rows.map(row => JSON.stringify({ sessionId: 'parent', timestamp, ...row })).join('\n'));
  const data = await collectTranscript(root, {}, '', file, { inspect: true });
  assert.doesNotMatch(JSON.stringify(data), /privat/);
  assert.ok(!fs.existsSync(path.join(root, '.claude')));
  return data;
}

// Reproduksi sintetis ukuran sampel. Pembagian status di sini hanya untuk pengujian.
for (const [name, calls, verified] of [['Astra', 80, 79], ['Event', 131, 131], ['YHPA', 44, 43]]) {
  test('Q antrean ' + name + ' menghitung satu hasil per tugas', async t => {
    const rows = [];
    for (let i = 0; i < calls; i++) {
      const id = 'agent' + i;
      rows.push(...launch(id));
      if (i === verified) {
        rows.push(name === 'Astra' ? queue(id, 'completed', 'enqueue', '') : queue(id, 'unknown'));
        continue;
      }
      const status = i === 0 ? 'failed' : 'completed';
      const notice = queue(id, status);
      if (i !== 0) rows.push(notice);
      rows.push(queue(id, status, 'remove'), { type: 'api-request-blob', content: queue(id, 'timeout').content });
    }
    const r = await inspect(t, rows);
    assert.equal(r.counts.task, verified);
    assert.equal(r.lifecycle.completed, verified - 1);
    assert.equal(r.lifecycle.failed, 1);
    assert.equal(r.lifecycle.unverified, calls - verified);
    assert.equal(r.counts.message, 0);
    assert.equal(r.pending, calls - verified);
    assert.equal(Object.values(r.unverifiedReasons).reduce((a,b) => a+b), r.pending);
  });
}

test('Q tolak kutipan, operasi asing dan identitas yang tidak sesuai', async t => {
  const q = queue('a');
  const rows = [
    ...launch('a'), { ...q, operation: 'dequeue' }, { ...q, sessionId: 'lain' }, { ...q, timestamp: 'invalid' },
    { ...q, content: 'quote ' + q.content }, { ...q, content: q.content + q.content }, { ...q, content: undefined, status: 'completed', taskId: 'a' },
    { type: 'user', uuid: 'u', message: { content: q.content } }, { ...q, type: 'api-request-blob' },
    ...launch('b'), { ...queue('b'), timestamp: early },
    ...launch('c'), queue('c', 'completed', 'remove', 'ta'),
    ...launch('d'), queue('d', 'completed', 'enqueue', ''),
    ...launch('e'), queue('e'), queue('e', 'timeout', 'remove'), queue('e'),
    ...launch('f'), ...launch('f','tf2'), queue('f'),
    ...launch(undefined, 'tg'),
  ];
  const r = await inspect(t, rows);
  assert.equal(r.counts.task, 0);
  assert.equal(r.lifecycle.unverified, 8);
  assert.deepEqual(r.unverifiedReasons, { missingId: 1, ambiguousId: 2, early: 1, noNotice: 1, conflict: 1, toolMismatch: 1, missingTool: 1 });
});

test('Q notifikasi datang tak berurutan, status aktif dan konflik tidak dihitung selesai', async t => {
  const timeout = queue('a', 'timed_out');
  const rows = [
    { ...timeout, content: [{ type: 'text', text: timeout.content }] }, ...launch('a'),
    ...launch('b'), queue('b', 'running'), queue('b', 'stopped', 'remove'),
    ...launch('c'), queue('c', 'running'),
    ...launch('d'), { ...queue('d'), taskId: 'e' },
    ...launch('e'), { ...queue('e'), content: queue('e').content.replace('<status>', '<status>failed</status><status>') },
  ];
  const r = await inspect(t, rows);
  assert.deepEqual(r.lifecycle, { completed: 0, failed: 0, timeout: 1, cancelled: 1, running: 1, unverified: 2 });
  assert.equal(r.unverifiedReasons.noNotice, 2);
});
