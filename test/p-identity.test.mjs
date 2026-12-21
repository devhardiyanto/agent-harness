import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyRole, role } from '../kernel/.claude/hooks/metrics-identity.mjs';

test('P-B kenali spesialis dan lima nama lama yang tercatat di 2.0.4', () => {
  const old = { backend: 'nikola-be', frontend: 'hana-fe', devops: 'kofi-ops', dba: 'freya-dba', reviewer: 'lucia-rv' };
  for (const [name, agent] of Object.entries(old)) {
    assert.deepEqual(classifyRole(' ' + name.toUpperCase()), { agent, kind: 'alias' });
    assert.equal(role(name), agent);
  }
  for (const agent of [...Object.values(old), 'runner', 'iris-au', 'scout']) {
    assert.deepEqual(classifyRole(agent.toUpperCase() + ' '), { agent, kind: 'specialist' });
  }
  for (const name of ['main', 'agy']) {
    assert.equal(role(name), name);
    assert.equal(classifyRole(name).agent, 'unknown');
  }
});

test('P-B kategori unknown tidak menebak spesialis atau membocorkan nama kustom', () => {
  const cases = {
    builtin: ['Explore', 'Plan', 'general-purpose', 'claude-code-guide', 'statusline-setup', 'Bash'],
    plugin: ['rahasia:lucia-rv', 'privat:backend', 'custom:group:scout'],
    missing: [null, undefined, '  '],
    unrecognized: ['unknown', 'review', 'explorer', 'implementer', 'nama-rahasia', 'constructor', '__proto__', 'Kofi-ops', 'x:y/z', 2, { name: 'scout' }],
  };
  for (const [kind, values] of Object.entries(cases)) {
    for (const name of values) {
      assert.deepEqual(classifyRole(name), { agent: 'unknown', kind });
      assert.equal(role(name), 'unknown');
    }
  }
});
