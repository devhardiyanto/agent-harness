// 2.8.0: patokan knowledge per service dan `memori --audit` hanya-baca.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sh, hx, project, commitAll, rd, wr } from './helpers.mjs';
import { nodeText } from '../kernel/.claude/hooks/simpul.mjs';

test('knowledge memakai patokan service dari config, lalu origin/HEAD sebagai cadangan', () => {
  const root = project({ v1: true });
  const svc = path.join(root, 'source-code/api');
  commitAll(svc, 'satu');
  sh('git', ['branch', 'production'], svc);
  wr(svc, 'b.txt', '2');
  commitAll(svc, 'dua');
  sh('git', ['update-ref', 'refs/remotes/origin/main', 'main'], svc);
  sh('git', ['update-ref', 'refs/remotes/origin/production', 'production'], svc);
  sh('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], svc);
  assert.match(hx(root, 'knowledge', 'api').stdout, /\| api \| belum ada \| - \| origin\/main@\w{7} \(origin\/HEAD\) \|/);
  const cfg = JSON.parse(rd(root, 'harness.config.json'));
  cfg.knowledge_check = { ...cfg.knowledge_check, baseline: { api: 'production' } };
  wr(root, 'harness.config.json', JSON.stringify(cfg, null, 2));
  assert.match(hx(root, 'knowledge', 'api').stdout, /origin\/production@\w{7} \(config\)/);
  cfg.knowledge_check.baseline = { api: 'rilis' };
  wr(root, 'harness.config.json', JSON.stringify(cfg, null, 2));
  assert.match(hx(root, 'knowledge', 'api').stdout, /origin\/main@\w{7} \(config rilis tidak ada; origin\/HEAD\)/);
  cfg.knowledge_check.baseline = ['production'];
  wr(root, 'harness.config.json', JSON.stringify(cfg, null, 2));
  const bad = hx(root, 'knowledge', 'api');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /knowledge_check\.baseline harus objek service → branch/);
});

test('memori --audit melaporkan tautan rusak, topik hilang, dan simpul panjang tanpa mengubah berkas', () => {
  const root = project({ v1: true });
  wr(root, 'docs/topics/2026-12-01/ada/topic.md', '---\nstatus: open\n---\n# Ada\n');
  wr(root, 'docs/memory/f/sehat.md', nodeText({ asal: '2026-12-01/ada', ringkas: 'Fakta sehat.', isi: 'Fakta sehat.', links: ['topik:2026-12-01/ada'] }));
  wr(root, 'docs/memory/f/rusak.md', nodeText({ asal: '2026-11-01/hilang', ringkas: 'r'.repeat(120), isi: 'i'.repeat(450), links: ['tidak-ada', 'knowledge:svc-hilang'] }));
  wr(root, 'docs/memory/f/tanpa-ringkas.md', nodeText({ isi: 'Tanpa ringkasan.' }));
  wr(root, 'docs/_legacy/2026-09-01/lama/topic.md', '# Lama\n');
  wr(root, 'docs/memory/f/dari-legacy.md', nodeText({ asal: '2026-09-01/lama', ringkas: 'Fakta lama.', isi: 'Fakta lama.', links: ['topik:2026-09-01/lama'] }));
  for (let i = 1; i <= 7; i++) wr(root, `docs/memory/f/panjang-${i}.md`, nodeText({ ringkas: 'Pendek.', isi: 'p'.repeat(401) }));
  const snapshot = () => fs.readdirSync(path.join(root, 'docs'), { recursive: true }).sort().map((f) => {
    const p = path.join(root, 'docs', f);
    return fs.statSync(p).isFile() ? `${f}:${fs.readFileSync(p, 'utf8')}` : f;
  }).join('\n');
  const before = snapshot();
  const r = hx(root, 'memori', '--audit');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /di atas target \| 8 · panjang-1 → isi 401\/400; .*panjang-7 → isi 401\/400; rusak → ringkas 120\/100, isi 450\/400 \|/, 'semua item tampil');
  assert.doesNotMatch(r.stdout, /…/);
  assert.match(r.stdout, /tanpa ringkas \| 1 · tanpa-ringkas/);
  assert.match(r.stdout, /tautan ke simpul yang tidak ada \| 1 · rusak → tidak-ada/);
  assert.match(r.stdout, /rujukan topik hilang \| 1 · rusak → asal 2026-11-01\/hilang/);
  assert.match(r.stdout, /rujukan knowledge hilang \| 1 · rusak → knowledge:svc-hilang/);
  assert.match(r.stdout, /kapasitas working set \| \d+\/3000 karakter · \d+\/11 simpul/);
  assert.match(r.stdout, /tidak ada berkas yang diubah/);
  assert.equal(snapshot(), before, 'audit tidak menulis apa pun di docs/');
});
