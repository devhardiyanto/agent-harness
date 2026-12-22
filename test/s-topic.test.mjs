import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newTopicProof } from '../kernel/.claude/hooks/metrics-topic.mjs';

const first = '2026-12-22/contoh';
const second = '2026-12-23/lain';
const pathTo = (id) => 'docs/topics/' + id + '/topic.md';
const message = (type, part) => ({ type, sessionId: 'uji', message: { role: type, content: [part] } });
const read = (file = pathTo(first), id = 'a') => message('assistant', { type: 'tool_use', name: 'Read', input: { file_path: file }, id });
const run = (command, id = 'a') => message('assistant', { type: 'tool_use', name: 'Bash', input: { command }, id });
const answer = (content = 'ok', id = 'a', error = false) => message('user', { type: 'tool_result', tool_use_id: id, content, is_error: error });
const use = run('node .claude/hooks/harness.mjs topic use contoh');
const output = 'dipakai: docs/topics/' + first + '/  (dibuka lagi)';
const recorded = { status: 'recorded', topic: first };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const topic of [first, second]) {
    const dir = path.join(root, 'docs/topics', topic);
    fs.mkdirSync(dir, { recursive: true });
    for (const doc of ['topic.md', 'plan.md']) fs.writeFileSync(path.join(dir, doc), '');
  }
  function proof(...rows) {
    const session = newTopicProof(root, 'uji');
    rows.forEach(session.observe);
    return session.result();
  }
  return { root, proof };
}

test('S-B: pasangan topic new/use dari induk, termasuk buka ulang dan blok teks', (t) => {
  const { proof } = fixture(t);
  assert.deepEqual(proof(use, answer([{ type: 'text', text: output }])), recorded);
  const create = run('node .claude/hooks/harness.mjs topic new "Contoh"');
  for (const tag of ['dibuat', 'sudah ada']) assert.deepEqual(proof(create, answer(tag + ': docs/topics/' + first + '/\n')), recorded);
  assert.equal(proof(use, answer(output, 'b')).status, 'unlinked');
  assert.equal(proof(use, answer(output, 'a', true)).status, 'unlinked');
  assert.equal(proof(run('echo ' + output), answer(output)).status, 'unlinked');
  // Agent sering menggabungkan perintah atau memakai jalur lengkap. Keluaran harness tetap menentukan topiknya.
  for (const cmd of ['cd /d/dev/contoh && node .claude/hooks/harness.mjs topic use contoh | tail -3', 'ls\nnode "/d/dev/x y/.claude/hooks/harness.mjs" topic use contoh; ls',
    'node D:\\dev\\contoh\\.claude\\hooks\\harness.mjs topic close contoh']) {
    assert.deepEqual(proof(run(cmd), answer('lain\n' + output.replace('dipakai', cmd.includes('close') ? 'ditutup' : 'dipakai') + '\nlain')), recorded, cmd);
  }
  assert.equal(proof(run('node .claude/hooks/harness.mjs topic use contoh'), answer('topik tidak ada')).status, 'unlinked');
  const both = output + '\n' + output.replace(first, second);
  assert.equal(proof(run('node .claude/hooks/harness.mjs topic use a; node .claude/hooks/harness.mjs topic use b'), answer(both)).status, 'ambiguous');
  // Lampiran dan tulis lewat shell di folder topik juga bukti kerja.
  const attach = message('assistant', { type: 'tool_use', name: 'Write', input: { file_path: 'docs/topics/' + first + '/lampiran/bukti.md' }, id: 'a' });
  assert.deepEqual(proof(attach, answer()), recorded);
  assert.deepEqual(proof(run('cat > ' + pathTo(first) + ' <<EOF\nx\nEOF'), answer()), recorded);
  assert.equal(proof(run('cat > ' + pathTo(first)), answer('', 'a', true)).status, 'unlinked');
});

test('S-B: bukti lokal, abaikan percakapan, hasil tanpa pasangan, dan jalur di luar root', (t) => {
  const { root, proof } = fixture(t);
  const chat = message('user', { type: 'text', text: pathTo(second) });
  assert.deepEqual(proof(chat, read(path.join(root, pathTo(first))), answer()), recorded);
  assert.deepEqual(proof(read('docs\\topics\\2026-12-22\\contoh\\plan.md'), answer()), recorded);
  assert.equal(proof(chat, answer(output)).status, 'unlinked');
  assert.equal(proof(read()).status, 'unlinked');
  assert.equal(proof(read(), answer('', 'a', true)).status, 'unlinked');
  assert.equal(proof(read('../' + pathTo(first)), answer()).status, 'unlinked');
  assert.equal(proof({ ...read(), cwd: path.join(root, 'service') }, answer()).status, 'unlinked');
  assert.equal(proof({ ...read(), isSidechain: true }, answer()).status, 'unlinked');
  fs.unlinkSync(path.join(root, pathTo(first)));
  assert.equal(proof(use, answer(output)).status, 'unlinked');
});

test('S-B: seluruh riwayat ikut dinilai, tidak memilih topik terakhir atau menyeberangi sesi', (t) => {
  const { proof } = fixture(t);
  assert.deepEqual(proof(read(), answer(), read(), answer()), recorded);
  const other = read(pathTo(second), 'b');
  assert.equal(proof(read(), answer(), other, answer('ok', 'b')).status, 'ambiguous');
  // Membaca topik lama sebagai rujukan tidak mengubah topik kerja. Menulis atau memakainya mengubah.
  assert.deepEqual(proof(use, answer(output), run('cat ' + pathTo(second) + ' 2>/dev/null', 'b')), recorded);
  assert.deepEqual(proof(use, answer(output), other, answer('ok', 'b')), recorded);
  assert.equal(proof(use, answer(output), run('echo x >> ' + pathTo(second), 'b')).status, 'ambiguous');
  const edit = message('assistant', { type: 'tool_use', name: 'Edit', input: { file_path: pathTo(second), new_string: pathTo(first) }, id: 'b' });
  assert.equal(proof(use, answer(output), edit, answer('ok', 'b')).status, 'ambiguous');
  assert.deepEqual(proof(run('node .claude/hooks/harness.mjs topic use contoh 2>&1'), answer(output)), recorded);
  assert.equal(proof(read(), answer(), run('node .claude/hooks/harness.mjs topic close ' + second, 'b')).status, 'ambiguous');
  assert.equal(proof(read(), { ...answer(), sessionId: 'lain' }).status, 'failed');
  assert.equal(proof(read(), { ...answer(), sessionId: undefined }).status, 'failed');
  assert.equal(proof(read(), read(pathTo(second)), answer()).status, 'failed');
});
