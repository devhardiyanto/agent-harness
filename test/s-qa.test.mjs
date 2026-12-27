import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { here, project, sh, wr } from './helpers.mjs';

const script = path.join(here, '../scripts/qa-growth.mjs');
const session = '12345678-0000-0000-0000-000000000009';

test('S qa-growth menguji root tanpa meninggalkan jejak dan tidak mencetak nama privat', () => {
  const root = project({ v1: true });
  process.env.CLAUDE_CONFIG_DIR = path.join(path.dirname(root), 'config');
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  const timestamp = new Date(Date.now() - 1000).toISOString();
  const line = (row) => JSON.stringify({ timestamp, sessionId: session, ...row }) + '\n';
  const message = (type, part, extra) => line({ type, ...extra, message: { id: type, content: [part] } });
  wr(dir, session + '.jsonl', message('assistant', { type: 'tool_use', id: 't', name: 'Agent', input: { subagent_type: 'scout', prompt: 'privat' } })
    + message('user', { type: 'tool_result', tool_use_id: 't', content: 'privat' }, { toolUseResult: { status: 'completed', agentId: 'a1' } }));
  wr(root, 'docs/topics/2025-01-02/rahasia/topic.md', '---\nstatus: closed\n---\n');
  const store = path.join(root, '.claude/state/metrics');
  const r = sh('node', [script, root], root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Delegasi +0 → +1\n/);
  assert.match(r.stdout, /PASS +1\/1 delegasi terverifikasi/);
  assert.match(r.stdout, /topik tanpa tanggal 1/);
  assert.doesNotMatch(r.stdout, /FAIL|CEK|privat|rahasia|12345678/);
  assert.equal(fs.existsSync(store), false);
  assert.equal(sh('node', [script, root, '--keep'], root).status, 0);
  assert.equal(fs.readdirSync(store).length, 1);
  assert.equal(sh('node', [script, path.dirname(root)], root).status, 1);
  assert.equal(sh('node', [script], root).status, 2);
});
