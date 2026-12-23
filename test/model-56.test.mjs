import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commitAll, install, jr, project, rd, wr } from './helpers.mjs';
import { readFm } from '../kernel/.claude/hooks/topics.mjs';
import { mergeSettings } from '../scripts/installer/settings.mjs';

const settings = '.claude/settings.json';
const agents = [
  ['claude-sonnet-5-6', 'high', ['nikola-be', 'hana-fe', 'freya-dba', 'kofi-ops', 'soren-qa']],
  ['claude-opus-5-6', 'medium', ['iris-au', 'lucia-rv']],
  ['haiku', undefined, ['runner', 'scout']],
];

function checkAgents(root) {
  for (const [model, effort, names] of agents) {
    for (const name of names) {
      const fm = readFm(rd(root, `.claude/agents/${name}.md`));
      assert.equal(fm.model, model, name);
      assert.equal(fm.effort, effort, name);
    }
  }
}

for (const family of ['opus', 'sonnet']) {
  test(`update ${family} 5.5 ke 5.6 mempertahankan effort pilihan pengguna`, async (t) => {
    const root = project({ v1: true });
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const st = jr(root, settings);
    if (family === 'opus') {
      await t.test('instalasi baru memakai Opus 5.6 dan routing sembilan agent sesuai peran', () => {
        assert.equal(st.model, 'claude-opus-5-6');
        assert.equal(st.effortLevel, 'medium');
        checkAgents(root);
      });
    }
    wr(root, settings, JSON.stringify({ ...st, model: `claude-${family}-5-5`, effortLevel: 'low' }));
    commitAll(root, 'preferensi model');
    const result = install(root, '--update', '--force', '--yes');
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = jr(root, settings);
    assert.equal(after.model, `claude-${family}-5-6`);
    assert.equal(after.effortLevel, 'low');
    checkAgents(root);
  });
}

test('update hanya mengganti ID 5.5 yang persis, tanpa mengganti alias atau ID kustom', (t) => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'model-56-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  for (const model of ['opus', 'sonnet', 'haiku', 'claude-opus-5-4', 'claude-opus-5-5[1m]', 'claude-sonnet-5-5-custom', 'custom/claude-opus-5-5']) {
    wr(target, settings, JSON.stringify({ model, effortLevel: 'high' }));
    const defaults = { model: 'claude-opus-5-6', effortLevel: 'medium' };
    const after = mergeSettings(defaults, { target, hadV1: true, layout: 'single', warnings: [] });
    assert.equal(after.model, model);
    assert.equal(after.effortLevel, 'high');
  }
});
