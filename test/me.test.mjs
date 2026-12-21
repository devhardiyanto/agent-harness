import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hx, project, rd, wr } from './helpers.mjs';
import * as knowledge from '../kernel/.claude/hooks/knowledge.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'me-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  return root;
}

test('M-E cakupan pola menghitung service unik dengan dokumen berisi pola', (t) => {
  const root = fixture(t);
  wr(root, 'docs/knowledge/api/patterns.md', '# Penanganan galat\nPakai pengubah respons di src/http.ts:8.');
  wr(root, 'docs/knowledge/web/patterns.md', ' \n\t');
  wr(root, 'docs/knowledge/job/patterns.md', '---\r\nservice: job\r\n---\r\n');
  wr(root, 'docs/knowledge/ui/summary.md', '# Ringkasan\n');
  const cfg = { services: ['api', 'web', 'job', 'ui', 'api'] };
  assert.deepEqual(knowledge.patternCoverage(root, cfg), { total: 4, available: 1, missing: ['web', 'job', 'ui'] });
  assert.deepEqual(knowledge.patternCoverage(root, { services: [] }), { total: 0, available: 0, missing: [] });
  assert.ok(!fs.existsSync(path.join(root, 'docs/knowledge/ui/patterns.md')));
});

test('M-E abaikan symlink, direktori dan nama service yang keluar dari knowledge', (t) => {
  const root = fixture(t);
  wr(root, 'docs/luar/patterns.md', 'Jangan dihitung.');
  const base = path.join(root, 'docs/knowledge');
  fs.mkdirSync(path.join(base, 'lokal/patterns.md'), { recursive: true });
  fs.symlinkSync(path.join(root, 'docs/luar'), path.join(base, 'tautan'), process.platform === 'win32' ? 'junction' : 'dir');
  const services = ['tautan', 'lokal', '../luar'];
  if (process.platform !== 'win32') {
    fs.mkdirSync(path.join(base, 'berkas'));
    fs.symlinkSync(path.join(root, 'docs/luar/patterns.md'), path.join(base, 'berkas/patterns.md'));
    services.push('berkas');
  }
  assert.deepEqual(knowledge.patternCoverage(root, { services }), { total: services.length, available: 0, missing: services });
});

test('M-E knowledge membatasi peringatan pola sesuai service yang diminta', (t) => {
  const root = project({ v1: true });
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  wr(root, 'docs/knowledge/api/patterns.md', 'Gunakan validasi masukan.');
  wr(root, 'docs/knowledge/web/summary.md', '# Ringkasan');
  const all = hx(root, 'knowledge');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /patterns\.md belum tersedia: web\b/);
  const api = hx(root, 'knowledge', 'api');
  assert.equal(api.status, 0, api.stderr);
  assert.doesNotMatch(api.stdout, /patterns\.md belum tersedia/);
  const web = hx(root, 'knowledge', 'web');
  assert.equal(web.status, 0, web.stderr);
  assert.match(web.stdout, /patterns\.md belum tersedia: web\b/);
  const relevant = (name) => rd(root, '.claude/agents/' + name + '.md');
  for (const name of ['nikola-be', 'hana-fe', 'freya-dba', 'kofi-ops']) {
    assert.match(relevant(name), /pola: patterns\.md:<baris>/, name);
  }
  assert.match(relevant('lucia-rv'), /penyimpangan.*temuan/i);
  assert.match(rd(root, '.claude/rules/belajar.md'), /B-05\..*patterns\.md/);
  assert.match(rd(root, '.claude/skills/bootstrap/SKILL.md'), /Ringkas.*hanya `summary\.md`/);
});
