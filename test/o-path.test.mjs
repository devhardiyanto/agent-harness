import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { expectedRole } from '../kernel/.claude/hooks/metrics-path.mjs';
import { checkedConfig } from '../kernel/.claude/hooks/config-check.mjs';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';

const paths = {
  'api/ui': 'hana-fe',
  'api/ui Dockerfile': 'kofi-ops',
  'api/ui/deploy': 'kofi-ops',
  'api/ui/deploy/internal': 'nikola-be',
  'api/ui/migrations/file.sql': 'hana-fe',
  'api/.github/workflows/check.yml': 'nikola-be',
  'api/src/(pages)/[id]': 'hana-fe',
};

test('O-F: jalur paling spesifik menang, terbatas pada service dan segmen utuh', () => {
  const cfg = { metrics: { service_agents: { api: 'nikola-be' }, path_agents: paths } };
  const role = (name) => expectedRole(cfg, 'api', name);
  assert.equal(role('ui/page.ts'), 'hana-fe');
  assert.equal(role('ui/deploy/Dockerfile'), 'kofi-ops');
  assert.equal(role('ui/deploy/internal/handler.ts'), 'nikola-be');
  assert.equal(role('ui Dockerfile'), 'kofi-ops');
  assert.equal(role('ui-kit/page.ts'), 'nikola-be');
  assert.equal(role('ui/migrations/file.sql'), 'freya-dba');
  assert.equal(role('.github/workflows/check.yml'), 'kofi-ops');
  assert.equal(role('src/(pages)/[id]/index.ts'), 'hana-fe');
  assert.equal(expectedRole(cfg, 'web', 'ui/page.ts'), 'unknown');
  assert.equal(expectedRole(cfg, 'constructor', 'index.ts'), 'unknown');
  assert.equal(expectedRole({}, 'api', 'index.ts'), 'unknown');
});

test('O-F: konfigurasi lama tetap valid, hanya terima path relatif literal dan peran spesialis', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'o-path-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function read(mapping) {
    fs.writeFileSync(path.join(root, 'harness.config.json'), JSON.stringify({ metrics: { path_agents: mapping } }));
    return loadConfig(root, checkedConfig(root)).metrics.path_agents;
  }
  assert.deepEqual(read(), {});
  assert.deepEqual(read(paths), paths);
  for (const key of ['api', '/api/ui', 'api/', 'api/ui/', 'api/../ui', 'api/./ui', 'api/ui//pages', 'api/ui\\file', 'api/C:/tmp', 'api/*']) {
    assert.throws(() => read({ [key]: 'hana-fe' }), /metrics\.path_agents/);
  }
  for (const data of [[], null, { 'api/ui': 'runner' }]) {
    assert.throws(() => read(data), /metrics\.path_agents/);
  }
});
