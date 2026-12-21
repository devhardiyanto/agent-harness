import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';
import { summarize } from '../kernel/.claude/hooks/metrics-report.mjs';

test('Q-F impor ulang setelah enqueue menyelesaikan satu tugas dan mempertahankan token induk serta anak', async (t) => {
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
  fs.writeFileSync(file, line(4, {
    type: 'assistant', message: { id: 'induk', content: [call], usage: { input_tokens: 7, output_tokens: 3 } },
  }) + line(3, {
    type: 'user', toolUseResult: { agentId, isAsync: true, status: 'async_launched' },
    message: { content: [{ type: 'tool_result', tool_use_id: tool }] },
  }));
  fs.writeFileSync(path.join(children, 'agent-' + agentId + '.jsonl'), line(2, {
    type: 'assistant', agentId, message: { id: 'anak', content: [], usage: { input_tokens: 11, output_tokens: 5 } },
  }));

  const run = async (pending) => {
    const result = await collectTranscript(root, {}, 'contoh', file, { withSubagents: true });
    assert.equal(result.failed, 0);
    assert.equal(result.pending, pending);
    assert.equal(result.lifecycle.completed, 1 - pending);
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
    return events;
  };

  const before = await run(1);
  const content = `<task-notification>
<task-id>${agentId}</task-id>
<tool-use-id>${tool}</tool-use-id>
<status>completed</status>
<usage><total_tokens>9999</total_tokens><duration_ms>2000</duration_ms></usage>
</task-notification>`;
  fs.appendFileSync(file, line(1, { type: 'queue-operation', operation: 'enqueue', content }));
  const after = await run(0);
  assert.deepEqual(after.filter((e) => e.type !== 'task'), before);
  assert.deepEqual(await run(0), after);
});
