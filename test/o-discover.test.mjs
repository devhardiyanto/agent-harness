import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inspectSessions, resolveSession } from '../kernel/.claude/hooks/metrics-discover.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sesi-'));
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
    fs.rmSync(home, { force: true, recursive: true });
  });
  const root = path.join(home, 'contoh project');
  const dir = path.join(home, 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  const opened = [];
  function add(name, time = 0) {
    const file = path.resolve(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'isi-pribadi');
    fs.utimesSync(file, 1000 + time, 1000 + time);
    return file;
  }
  async function inspect(file) {
    opened.push(file);
    return {
      calls: 2, matched: 1, missing: 1, unknown: 0, subagents: 1, agents: { scout: 2 }, lines: 8, invalid: 0, skipped: 1, duplicates: 0, pending: 1,
      counts: { task: 1, message: 1, edit: 0, usage: 1 }, activity: { bash: 3, read: 2, write: 0 }, tokens: { input: 9, output: 2 },
    };
  }
  const run = (...args) => inspectSessions(root, {}, args, inspect);
  return { root, dir, add, run, opened };
}

test('O-A: deteksi sesi hanya di project aktif, terbaru dahulu, tanpa menulis state', async (t) => {
  const { root, add, run, opened } = fixture(t);
  assert.match(await run(), /Belum ada sesi/);
  add('../project-lain/x.jsonl', 99);
  add('sesi/subagents/agent-x.jsonl', 99);
  add('x.log', 99);
  const files = Array.from({ length: 6 }, (_, i) => add('nama-pribadi-' + i + '.jsonl', i));
  const json = await run('--json');
  assert.doesNotMatch(json, /pribadi|project|\.jsonl/);
  const data = JSON.parse(json);
  assert.equal(data.total, 6);
  assert.deepEqual(opened, files.slice(1).reverse());
  assert.equal(resolveSession(root, data.sessions[0].session), files.at(-1));
  const text = await run('--limit', '1');
  assert.match(text, /1\/6 sesi/);
  assert.match(text, /Bash 3/);
  assert.match(text, /Token masuk 9/);
  assert.match(text, /scout 2/);
  assert.match(text, /--session .* --with-subagents/);
  assert.equal(fs.existsSync(root), false);
});

test('O-A: pemilih sesi harus unik meski batas tampilan menyembunyikan benturan', async (t) => {
  const { root, run, add, opened } = fixture(t);
  const input = add('deafbeef-1234-4567-abcd-000000000000.jsonl', 5);
  const data = JSON.parse(await run('--json', '--session', 'DEAFBEEF'));
  assert.equal(data.sessions[0].session, 'deafbeef');
  assert.deepEqual(opened, [input]);
  add('deafbeef-1234-4567-abcd-000000000001.jsonl');
  assert.throws(() => resolveSession(root, 'deafbeef'), /ambigu/);
  assert.match(await run('--transcript', input), /--transcript .* --with-subagents/);
  assert.equal(opened.at(-1), input);
});

test('O-A: opsi rancu ditolak dan kesalahan baca tidak membocorkan identitas sesi', async (t) => {
  const { root, add, run, opened } = fixture(t);
  const file = add('nama-pribadi.jsonl');
  for (const args of [
    ['--limit', '0'], ['--limit', '51'], ['--limit', '1.5'], ['--json', '--json'], ['--transcript'],
    ['--session', '../x'], ['--transcript', file, '--limit', '3'], ['--session', 'aaaaaaaa', '--transcript', file], ['--other'],
  ]) await assert.rejects(run(...args), /Pakai metrics inspect/);
  assert.equal(opened.length, 0);
  const fail = () => { throw new Error(file); };
  const list = await inspectSessions(root, {}, ['--json'], fail);
  assert.doesNotMatch(list, /pribadi/);
  assert.equal(JSON.parse(list).failed, 1);
  await assert.rejects(inspectSessions(root, {}, ['--transcript', file], fail), (e) => !e.message.includes('pribadi'));
});

test('O-A: penelusuran otomatis tidak mengikuti direktori project tertaut', async (t) => {
  const { dir, add, opened, run } = fixture(t);
  const file = add('../lain/x.jsonl');
  fs.symlinkSync(path.dirname(file), dir, 'junction');
  await assert.rejects(run(), /symlink/);
  assert.equal(opened.length, 0);
});
