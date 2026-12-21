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

const notice = (r, offset = 0) => lifecycle.parseNotice(r, session, Date.parse(timestamp) + offset);
const fresh = (keyValue = key) => {
  const call = { key: keyValue, session, at: timestamp };
  lifecycle.finish(call, { agentId: 'a123', status: 'async_launched' }, {}, timestamp);
  return call;
};
function run(call, list) {
  lifecycle.applyNotices(new Map([[key, call]]), list.filter(Boolean));
  return call;
}

test('P-A abaikan instruksi pengguna, hasil tool dan teks yang hanya mengutip notifikasi', () => {
  const payload = meta();
  for (const row of [
    { ...payload, isMeta: false }, { ...payload, isMeta: 'true' }, { ...payload, type: 'assistant' },
    { ...payload, toolUseResult: {} }, { ...payload, message: { role: 'assistant', content: xml() } },
    { ...payload, sessionId: 'lain' }, { ...payload, sessionId: undefined },
    meta('contoh ' + xml()), meta(xml() + xml()), meta(xml('status-asing')),
    meta([{ type: 'tool_result', content: xml() }]), meta([{ type: 'text', text: xml() }, { type: 'text', text: 'halo' }]),
    meta(xml().replace('<status>', '<status>failed</status><status>')),
    meta(xml().replace('<status>completed</status>', '').replace('</result>', '</result><status>completed</status>')),
    meta(xml().replace('<status>completed</status>', '').replace('</summary>', '</summary><status>completed</status>')),
    { ...payload, agentId: 'a123', agent_id: 'lain' },
    meta(xml().replace('a123', '../dir')), { ...payload, tool_use_id: 'asing' }, { ...payload, task_id: 'asing' },
  ]) assert.equal(notice(row), undefined);
  assert.equal(notice(payload, NaN), undefined);
});

test('P-A status hanya untuk ID tunggal, tool dan sesi cocok setelah peluncuran', () => {
  const call = fresh();
  run(call, [
    notice(meta(), -1),
    { ...notice(meta()), session: 'lain' },
    notice(meta(xml().replace('a123', 'a456'))),
    notice(meta(xml().replace('toolu_01', 'toolu_02'))),
  ]);
  assert.equal(call.status, undefined);
  const key2 = JSON.stringify([session, 'toolu_02']);
  const second = fresh(key2);
  lifecycle.applyNotices(new Map([[key, call], [key2, second]]), [notice(meta())]);
  assert.equal(call.status, undefined);
  assert.equal(second.status, undefined);
  run(call, [notice(meta([{ type: 'text', text: xml() }]))]);
  assert.equal(call.status, 'completed');
  assert.equal(call.duration_ms, 777);
  const clash = fresh();
  lifecycle.finish(clash, { agentId: 'a123', agent_id: 'lain', status: 'completed' }, {}, timestamp);
  assert.equal(clash.conflict, true);
  assert.equal(clash.ended, undefined);
  const noLaunch = { key, session, id: 'a123', at: timestamp };
  run(noLaunch, [notice(meta())]);
  assert.equal(noLaunch.ended, undefined);
});

test('P-A running memerlukan bukti dan hasil akhir yang bertentangan tetap belum terverifikasi', () => {
  const call = fresh();
  assert.ok(!call.running);
  run(call, [notice(meta(xml('running')))]);
  assert.equal(call.running, true);
  run(call, [notice(meta(xml('timeout')), 1)]);
  assert.equal(call.running, false);
  assert.equal(call.status, 'timeout');
  run(call, [notice(meta(xml('completed')), 2)]);
  assert.equal(call.conflict, true);
  assert.equal(call.ended, undefined);
  assert.equal(call.duration_ms, undefined);
  for (const [raw, status] of [['failed', 'failed'], ['stopped', 'cancelled'], ['timed_out', 'timeout'], ['success', 'completed']]) {
    const result = run(fresh(), [notice(meta(xml(raw).replace('<tool-use-id>toolu_01</tool-use-id>', '')))]);
    assert.equal(result.status, status);
  }
});
