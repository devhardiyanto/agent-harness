import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hook, hx, project, wr } from './helpers.mjs';
import { checkedConfig } from '../kernel/.claude/hooks/config-check.mjs';
import { DEFAULT_CONFIG, loadConfig } from '../kernel/.claude/hooks/lib.mjs';

const file = 'harness.config.json';
const run = (root, command, session_id) => hook(root, 'guard.mjs', {
  session_id, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command },
});

test('P2-02: JSON rusak tetap memblokir pola bawaan dan memperingatkan sekali per sesi', () => {
  const root = project({ v1: true });
  wr(root, file, '{"deny_commands":["private-value"],}');
  const denied = run(root, 'npm publish', 'a');
  assert.equal(denied.status, 2);
  assert.match(denied.stderr, /DIBLOKIR/);
  assert.match(denied.stderr, /harness\.config\.json/);
  assert.doesNotMatch(denied.stderr, /private-value/);
  assert.equal(run(root, 'echo ok', 'a').stdout, '');
  const allowed = run(root, 'echo ok', 'b');
  assert.equal(allowed.status, 0);
  assert.match(JSON.parse(allowed.stdout).systemMessage, /harness\.config\.json/);
  assert.equal(run(root, 'echo ok', 'b').stdout, '');
  assert.ok(loadConfig(root).configError);
});

test('P2-02: status line menandai JSON rusak, config valid dan absen tetap tanpa peringatan', () => {
  const root = project({ v1: true });
  wr(root, file, '{');
  assert.match(hook(root, 'statusline.mjs', {}).stdout, /config rusak/);
  wr(root, file, '{"deny_commands":["contoh"]}');
  assert.equal(run(root, 'contoh', 'a').status, 2);
  for (const absent of [false, true]) {
    if (absent) fs.unlinkSync(path.join(root, file));
    assert.doesNotMatch(hook(root, 'statusline.mjs', {}).stdout, /config rusak/);
    assert.equal(run(root, 'echo ok', 'c').stdout, '');
  }
});

test('P3-01: skema parsial memeriksa tipe dan rentang pengaturan', () => {
  const root = project({ v1: true });
  wr(root, file, JSON.stringify(DEFAULT_CONFIG));
  assert.deepEqual(checkedConfig(root), DEFAULT_CONFIG);
  const positive = 'harus bilangan bulat positif';
  for (const [key, invalid, valid, message] of [
    ['tui.max_width', 'abc', 80, positive],
    ['tui.theme', 'lain', 'mono', 'kapsul'],
    ['tui.background', 0, 'light', 'dark'],
    ['tui.statusline', 'false', false, 'boolean'],
    ['learn.fact_unused_days', -1, 1, positive],
    ['learn.skill_unused_days', 1.5, 60, positive],
    ['learn.memory_chars', 0, 3000, positive],
    ['learn.user_chars', null, 1500, positive],
    ['knowledge_check.stale_commits', '30', 30, positive],
  ]) {
    const [section, field] = key.split('.');
    const config = (value) => ({ [section]: { [field]: value, extra: 'ok' } });
    wr(root, file, JSON.stringify(config(invalid)));
    assert.throws(() => checkedConfig(root), (e) => e.message.includes(key) && e.message.includes(message), key);
    wr(root, file, JSON.stringify(config(valid)));
    assert.deepEqual(checkedConfig(root), config(valid));
  }
  wr(root, file, '{"tui":{"max_width":"abc"}}');
  const r = hx(root, 'doctor', '--json');
  assert.equal(r.status, 2);
  assert.ok(JSON.parse(r.stdout).some((row) => row.hasil === 'GAGAL' && row.catatan.includes(positive)));
});
