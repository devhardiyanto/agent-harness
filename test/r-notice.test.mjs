import assert from 'node:assert/strict';
import test from 'node:test';
import { parseNotice, applyNotices } from '../kernel/.claude/hooks/metrics-lifecycle.mjs';

const fields = {
  'task-id': 'a1', 'tool-use-id': 't1', 'output-file': 'privat', status: 'completed',
  summary: 'privat', note: 'privat', result: 'privat', usage: '<duration_ms>71</duration_ms>',
};
const full = Object.keys(fields);
function xml(keys = full, values = {}) {
  return '<task-notification>\n' + keys.map(k => `<${k}>${values[k] ?? fields[k]}</${k}>`).join('\n') + '\n</task-notification>';
}
const read = (content, stats, extra) => parseNotice({ type: 'queue-operation', operation: 'enqueue', sessionId: 's', content, ...extra }, 's', 1000, stats);

test('R lima bentuk notifikasi antrean, ID alat tetap wajib saat korelasi', () => {
  const short = full.slice(0, 5);
  const withoutTool = full.filter(k => k !== 'tool-use-id');
  assert.equal(read(xml(short)).status, 'completed');
  assert.equal(read(xml()).duration_ms, 71);
  assert.equal(read(xml([...short, 'note'])).status, 'completed');
  assert.equal(read(xml(['task-id', 'output-file', 'summary', 'note'])), undefined);
  const call = { key: '["s","t1"]', id: 'a1', session: 's', launched: new Date(0).toISOString() };
  applyNotices(new Map([[call.key, call]]), [read(xml(withoutTool))]);
  assert.equal(call.reason, 'missingTool');
  assert.equal(call.ended, undefined);
});

test('R note tidak dapat menentukan identitas, status, atau durasi', () => {
  const note = '<task-id>privat</task-id><status>failed</status><duration_ms>999</duration_ms>';
  const notice = read(xml(full, { note }));
  assert.equal(notice.id, 'a1');
  assert.equal(notice.status, 'completed');
  assert.equal(notice.duration_ms, 71);
  assert.doesNotMatch(JSON.stringify(notice), /privat/);
  for (const keys of [full.filter(k => k !== 'status'), full.filter(k => k !== 'task-id'), ['task-id', 'note', 'status']]) {
    assert.equal(read(xml(keys, { note })), undefined);
  }
  assert.equal(read(xml(full, { note: xml() })), undefined);
  assert.equal(read(xml([...full, 'note'])), undefined);
});

test('R Diagnosis menghitung alasan per record XML, tanpa isi dan tanpa pesan biasa', () => {
  const stats = { accepted: 0, structure: 0, duplicate: 0, identity: 0, status: 0, metadata: 0 };
  read(xml(), stats);
  read(xml([...full, 'extra']), stats);
  read(xml([...full, 'status']), stats);
  read(xml(full, { 'task-id': '../privat' }), stats);
  read(xml(full, { status: 'privat' }), stats);
  read(xml(), stats, { message: {} });
  read('teks biasa', stats);
  read(xml(), stats, { type: 'api-request-blob' });
  assert.deepEqual(stats, { accepted: 1, structure: 1, duplicate: 1, identity: 1, status: 1, metadata: 1 });
});
