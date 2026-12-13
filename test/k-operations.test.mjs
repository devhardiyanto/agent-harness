import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { project, gitRepo, sh, hx, here, wr, rd } from './helpers.mjs';

test('P3-04 scan berhenti pada root terpasang walau apps berisi repo terpasang', () => {
  const root = project({ v1: true });
  const service = path.join(root, 'apps', 'api');
  gitRepo(service);
  wr(root, 'harness.config.json', JSON.stringify({ services_dir: 'apps', services: ['api'] }));
  wr(service, '.claude/harness.version', rd(root, '.claude/harness.version'));
  const result = sh('node', [path.join(here, '../scripts/update-all.mjs'), '--scan', path.dirname(root)], root);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(root), result.stdout);
  assert.ok(!result.stdout.includes(service), result.stdout);
});

test('P3-06 arsip berulang menjaga kedua salinan dan memberi pesan jelas', () => {
  const root = project({ v1: true });
  const src = '.claude/skills/contoh/SKILL.md';
  const doc = '---\nasal: belajar\n---\n';
  const archive = () => hx(root, 'growth', '--arsip', 'contoh');
  wr(root, src, doc + 'awal');
  assert.equal(archive().status, 0);
  wr(root, src, doc + 'baru');
  const result = archive();
  assert.equal(result.status, 1);
  assert.equal(rd(root, 'docs/_legacy/_lama/skills/contoh/SKILL.md'), doc + 'awal');
  assert.equal(rd(root, src), doc + 'baru');
  assert.match(result.stderr, /arsip.*contoh.*sudah ada/i);
  assert.doesNotMatch(result.stderr, /Error:|\bat file:/);
});
