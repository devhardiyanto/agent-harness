import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/inspect-metrics.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const secret = 'private-fixture-value';

function fixture(t) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'inspect-'));
  t.after(() => fs.rmSync(parent, { force: true, recursive: true }));
  const root = path.join(parent, secret);
  fs.mkdirSync(root);
  const write = (name, text) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
    return file;
  };
  const inspect = (...args) => {
    const result = run(root, ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.ok(!result.stdout.includes(secret));
    return JSON.parse(result.stdout);
  };
  return { root, write, inspect };
}

test('M-0 menghitung sumber lokal tanpa menulis atau mengeluarkan identitas dan isi', (t) => {
  const { root, write, inspect } = fixture(t);
  write('harness.config.json', { services: [secret, 'api'] });
  write('docs/knowledge/' + secret + '/patterns.md', secret);
  write('docs/knowledge/api/summary.md', secret);
  write('docs/memory/f/' + secret + '.md', secret);
  const topic = 'docs/topics/2026-01-01/' + secret + '/';
  write(topic + 'topic.md', '---\r\nstatus: closed\r\nclosed: 2026-01-10\r\n---\r\n' + secret);
  write(topic + 'plan.md', '| nama | tugas | service | agent | status |');
  write(topic + 'summary.md', '---\nkoreksi: 0\n---\n' + secret);
  write(topic + 'agy-review-api.json', { status: 'tuntas', temuan: [secret] });
  write(topic + 'agy-task-api-1.json', { patch: 'agy-task-api-1.patch' });
  write(topic + 'agy-task-api-1.patch', secret);
  write('.claude/state/review.json', { [secret]: { repo: secret } });
  write('.claude/state/memori-dipanggil.json', [{ slug: secret }]);
  const snapshot = () => fs.readdirSync(root, { recursive: true }).sort().map((n) => {
    const file = path.join(root, n);
    return [n, fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null];
  });
  const before = snapshot();
  const r = inspect();
  assert.deepEqual(snapshot(), before);
  assert.equal(r.transcript, null);
  assert.deepEqual(r.topics, { folders: 1, metadata: 1, closed: 1, dated: 1, plans: 1, assignmentTables: 1, summaries: 1, corrections: 1 });
  assert.deepEqual(r.reports, { reviews: 1, completed: 1, findings: 1, tasks: 1, patches: 1 });
  assert.deepEqual(r.knowledge, { registered: 2, summaries: 1, patterns: 1 });
  assert.deepEqual(r.state, { reviews: 1, pendingRecalls: 1, facts: 1 });
});

test('M-0 memeriksa JSONL eksplisit, membedakan hasil tool dan melewati data rusak', (t) => {
  const { write, inspect } = fixture(t);
  const lines = [
    { type: 'user', message: { content: secret }, sessionId: secret, uuid: secret },
    { type: 'assistant', message: { usage: { input_tokens: 12, output_tokens: 0 }, content: [{ type: 'tool_use', name: 'Agent' }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: secret }] }, toolUseResult: { status: 'completed', totalDurationMs: 100 } },
    { type: 'user', isMeta: true, message: { content: secret } },
  ];
  const file = write('secret.jsonl', secret + '\n' + 'x'.repeat(4194305) + '\n' + lines.map((row) => JSON.stringify(row)).join('\r\n'));
  const r = inspect('--transcript', file, '--transcript', file);
  assert.equal(r.state.facts, null);
  assert.equal(r.knowledge.registered, null);
  assert.equal(r.skipped.malformed, 1);
  assert.equal(r.skipped.oversized, 1);
  assert.equal(r.transcript.files, 1);
  assert.equal(r.transcript.events, 4);
  for (const field of ['userCandidates', 'delegations', 'results', 'resultStatuses', 'durations', 'withInputTokens', 'withOutputTokens']) {
    assert.equal(r.transcript[field], 1, field);
  }
});

test('M-0 melewati tautan direktori dan menolak argumen transkrip di balik tautan', (t) => {
  const { root, write, inspect } = fixture(t);
  write('../external/topics/2026-01-01/x/topic.md', secret);
  write('../external/data.jsonl', secret);
  fs.symlinkSync(path.resolve(root, '../external'), path.join(root, 'docs'), process.platform === 'win32' ? 'junction' : 'dir');
  const r = inspect();
  assert.equal(r.topics.folders, 0);
  assert.ok(r.skipped.unsafe > 0);
  const result = run(root, '--transcript', path.join(root, 'docs/data.jsonl'));
  assert.equal(result.status, 1);
  assert.ok(!(result.stderr + result.stdout).includes(secret));
});
