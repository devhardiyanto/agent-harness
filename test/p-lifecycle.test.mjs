import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import * as lifecycle from '../kernel/.claude/hooks/metrics-lifecycle.mjs';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';

const session = 'sesi';
const toolId = 'toolu_01';
const key = JSON.stringify([session, toolId]);
const timestamp = new Date(Date.now() - 10000).toISOString();
const xml = (status = 'completed') => `<task-notification>
<task-id>a123</task-id>
<tool-use-id>toolu_01</tool-use-id>
<output-file>/contoh/privat</output-file>
<status>${status}</status>
<summary>privat</summary>
<result>privat</result>
<usage><total_tokens>123</total_tokens><duration_ms>777</duration_ms></usage>
</task-notification>`;
const meta = (text = xml()) => ({ type: 'user', isMeta: true, sessionId: session, message: { role: 'user', content: text } });

test('P-A impor tugas asinkron dari metadata XML, tanpa menyalin isi atau menjumlahkan token hasil', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p-lifecycle-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'sesi.jsonl');
  const rows = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', id: toolId, input: { run_in_background: true } }] } },
    { type: 'user', toolUseResult: { isAsync: true, agentId: 'a123' }, message: { content: [{ type: 'tool_result', tool_use_id: toolId }] } },
    meta(), meta(),
  ];
  fs.writeFileSync(file, rows.map((row) => JSON.stringify({ timestamp, sessionId: session, ...row })).join('\n'));
  const report = await collectTranscript(root, {}, 'contoh', file, { inspect: true });
  assert.equal(report.counts.task, 1);
  assert.equal(report.pending, 0);
  assert.equal(report.counts.message, 0);
  assert.equal(report.counts.usage, 0);
  assert.doesNotMatch(JSON.stringify(report), /privat/);
  assert.equal(fs.existsSync(path.join(root, '.claude')), false);
});
