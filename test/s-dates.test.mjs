import assert from 'node:assert/strict';
import test from 'node:test';
import { commitAll, hx, project, rd, wr } from './helpers.mjs';

const closed = '---\nstatus: closed\n---\n# contoh\n';
const summary = (id) => `docs/topics/${id}/summary.md`;

test('S topic dates hanya mengusulkan tanggal berbukti dan menulis setelah --apply', () => {
  const root = project({ v1: true });
  const add = (id) => wr(root, `docs/topics/${id}/topic.md`, closed);
  for (const slug of ['indeks', 'rangkuman', 'git', 'kosong']) add('2025-01-02/' + slug);
  add('2025-03-01/mundur');
  wr(root, 'docs/memory/INDEX.md', '| ditutup | topik | judul |\n|---|---|---|\n| 2025-01-05 | docs/topics/2025-01-02/indeks | x |\n| 2025-01-05 | docs/topics/2025-03-01/mundur | x |\n');
  wr(root, summary('2025-01-02/rangkuman'), '---\nclosed: 2025-01-06\n---\n');
  commitAll(root);
  wr(root, summary('2025-01-02/git'), 'x');
  commitAll(root);
  // Migrasi massal bukan bukti tanggal penutupan.
  for (const n of [1, 2, 3, 4]) { add('2025-02-01/massal' + n); wr(root, summary('2025-02-01/massal' + n), 'x'); }
  commitAll(root);
  const run = (...a) => { const r = hx(root, 'topic', 'dates', ...a); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const plan = run();
  assert.match(plan, /indeks.*2025-01-05.*INDEX\.md/);
  assert.match(plan, /rangkuman.*2025-01-06.*summary\.md/);
  assert.match(plan, /\/git .*\d{4}-\d\d-\d\d.*git: summary\.md dibuat/);
  for (const slug of ['kosong', 'mundur', 'massal1', 'massal4']) assert.match(plan, new RegExp(slug + '.*—.*tidak ada bukti'));
  assert.equal(rd(root, 'docs/topics/2025-01-02/indeks/topic.md'), closed);
  assert.match(run('--apply'), /Ditulis: 3 topik/);
  assert.equal(rd(root, 'docs/topics/2025-01-02/indeks/topic.md'), closed.replace('closed\n---', 'closed\nclosed: 2025-01-05\n---'));
  assert.equal(rd(root, 'docs/topics/2025-01-02/kosong/topic.md'), closed);
  assert.doesNotMatch(run(), /indeks|rangkuman/);
});
