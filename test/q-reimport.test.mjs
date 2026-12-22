import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'q-reimport-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sessionId = 'sesi-q';
  const tool = 'toolu_01';
  const agentId = 'a123';
  const file = path.join(root, sessionId + '.jsonl');
  const children = path.join(root, sessionId, 'subagents');
  fs.mkdirSync(children, { recursive: true });
  const now = Date.now();
  const line = (sec, row) => JSON.stringify({ sessionId, timestamp: new Date(now - sec * 1000).toISOString(), ...row }) + '\n';
  const input = { subagent_type: 'runner', run_in_background: true };
  const call = { type: 'tool_use', name: 'Agent', id: tool, input };
  const parentUsage = { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 4, cache_creation_input_tokens: 2 };
  const childUsage = { input_tokens: 11, output_tokens: 5, cache_read_input_tokens: 13, cache_creation_input_tokens: 6 };
  fs.writeFileSync(file, line(4, {
    type: 'assistant', message: { id: 'induk', content: [call], usage: parentUsage },
  }) + line(3, {
    type: 'user', toolUseResult: { agentId, isAsync: true, status: 'async_launched' },
    message: { content: [{ type: 'tool_result', tool_use_id: tool }] },
  }));
  fs.writeFileSync(path.join(children, 'agent-' + agentId + '.jsonl'), line(2, {
    type: 'assistant', agentId, message: { id: 'anak', content: [], usage: childUsage },
  }));

  const appendNotice = (content, operation = 'enqueue') => {
    fs.appendFileSync(file, line(operation === 'enqueue' ? 1 : 0, { type: 'queue-operation', operation, content }));
  };
  const run = async (pending, accepted = 1 - pending) => {
    const result = await collectTranscript(root, {}, 'contoh', file, { withSubagents: true });
    assert.equal(result.failed, 0);
    assert.equal(result.queueXml.accepted, accepted);
    assert.equal(result.counts.message, 0);
    assert.equal(result.counts.usage, 2);
    assert.deepEqual(result.tokens, { input: 18, output: 8 });
    assert.deepEqual(result.cache, { read: 17, creation: 8 });
    assert.equal(result.pending, pending);
    assert.equal(result.lifecycle.completed, 1 - pending);
    assert.equal(result.counts.task, 1 - pending);
    const { events, invalid, duplicates } = readMetrics(root, {});
    assert.equal(invalid, 0);
    assert.equal(duplicates, 0);
    const { delegation } = summarize([], events, { days: 2, sections: [], now });
    assert.equal(delegation.links.matched, 1);
    assert.equal(delegation.launches.samples, 1);
    assert.equal(delegation.launches.pending, pending);
    assert.equal(delegation.tasks.samples, 1 - pending);
    if (!pending) assert.equal(delegation.tasks.completed, 1);
    assert.deepEqual(delegation.input_tokens, { samples: 2, total: 18 });
    assert.deepEqual(delegation.output_tokens, { samples: 2, total: 8 });
    assert.deepEqual(delegation.cache_read_input_tokens, { samples: 2, total: 17 });
    assert.deepEqual(delegation.cache_creation_input_tokens, { samples: 2, total: 8 });
    assert.doesNotMatch(JSON.stringify({ result, events, delegation }), /privat/);
    const dir = path.join(root, '.claude/state/metrics');
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.jsonl')) assert.doesNotMatch(fs.readFileSync(path.join(dir, name), 'utf8'), /privat/);
    }
    return events;
  };
  return { run, appendNotice, agentId, tool };
}

test('Q-F impor ulang setelah enqueue menyelesaikan satu tugas dan mempertahankan token induk serta anak', async (t) => {
  const { run, appendNotice, agentId, tool } = fixture(t);
  const before = await run(1);
  const content = `<task-notification>
<task-id>${agentId}</task-id>
<tool-use-id>${tool}</tool-use-id>
<status>completed</status>
<usage><total_tokens>9999</total_tokens><duration_ms>2000</duration_ms></usage>
</task-notification>`;
  appendNotice(content);
  const after = await run(0);
  assert.deepEqual(after.filter((e) => e.type !== 'task'), before);
  assert.deepEqual(await run(0), after);
});

test('R-E impor ulang enqueue dan remove berisi note menghitung satu hasil, tanpa menggandakan token atau cache', async (t) => {
  const { run, appendNotice, agentId, tool } = fixture(t);
  const before = await run(1);
  const content = `<task-notification>
<task-id>${agentId}</task-id>
<tool-use-id>${tool}</tool-use-id>
<output-file>/privat/hasil.txt</output-file>
<status>completed</status>
<summary>ringkasan privat</summary>
<note>catatan privat</note>
<result>hasil privat</result>
<usage><total_tokens>9999</total_tokens><tool_uses>3</tool_uses><duration_ms>2000</duration_ms></usage>
</task-notification>`;
  appendNotice(content);
  appendNotice(content, 'remove');
  const after = await run(0, 2);
  assert.deepEqual(after.filter((e) => e.type !== 'task'), before);
  assert.equal(after.find((e) => e.type === 'task').duration_ms, 2000);
  assert.deepEqual(await run(0, 2), after);
});
