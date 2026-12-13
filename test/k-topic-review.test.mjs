import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseFindings } from '../kernel/.claude/hooks/agy.mjs';
import { closeTopic, setFm, useTopic } from '../kernel/.claude/hooks/topics.mjs';
import { commitAll, hx, jr, project, rd, wr } from './helpers.mjs';

const id = '2026-12-01/review';
const dir = `docs/topics/${id}`;
const file = `${dir}/topic.md`;

for (const [name, eol] of [['CRLF', '\r\n'], ['LF', '\n']]) {
  test(`P3-03 tutup dan buka ulang mempertahankan ${name} serta isi topik`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'topic-eol-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const body = ['# Uji', 'closed: contoh isi', ''].join(eol);
    const open = ['---', 'status: open', '---', body].join(eol);
    wr(root, file, open);
    assert.equal(closeTopic(root, id, { date: '2026-12-02' }).ok, true);
    assert.equal(rd(root, file), ['---', 'status: closed', 'closed: 2026-12-02', '---', body].join(eol));
    assert.equal(useTopic(root, id).reopened, true);
    assert.equal(rd(root, file), open);
    assert.equal(setFm(body, 'status', 'open'), open);
  });
}

const umum = { severity: 'MINOR', temuan: 'Catatan umum.' };
const khusus = { severity: 'MAJOR', temuan: 'Periksa fungsi.', lokasi: 'src/main.js:2' };
const expected = [{ ...umum, lokasi: '(umum)' }, khusus];

test('P3-05 parser hanya mengganti string lokasi kosong', () => {
  for (const lokasi of ['', ' \t ']) {
    assert.deepEqual(parseFindings(JSON.stringify({ temuan: [{ ...umum, lokasi }, khusus] })), expected);
  }
  for (const lokasi of [undefined, null, 2, []]) {
    assert.equal(parseFindings(JSON.stringify({ temuan: [{ ...umum, lokasi }, khusus] })), null);
  }
  assert.equal(parseFindings(JSON.stringify({ temuan: [{ ...umum, lokasi: '', temuan: '' }] })), null);
});

test('P3-05 agy-review menyimpan temuan umum dan berlokasi, tetap menolak lokasi tidak valid', (t) => {
  const root = project({ v1: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'source-code/api');
  commitAll(repo);
  wr(repo, 'package.json', '{"version":"1.0.0"}');
  wr(root, file, '# Review\n');
  const cfg = jr(root, 'harness.config.json');
  wr(root, 'harness.config.json', JSON.stringify({ ...cfg, second_opinion: { agy: true } }));
  const old = process.env.HARNESS_AGY_BIN;
  t.after(() => {
    if (old === undefined) delete process.env.HARNESS_AGY_BIN;
    else process.env.HARNESS_AGY_BIN = old;
  });
  process.env.HARNESS_AGY_BIN = path.join(root, 'fake.cjs');
  const check = (output, code) => {
    wr(root, 'fake.cjs', `console.log(JSON.stringify(${JSON.stringify(output)}));`);
    const result = hx(root, 'agy-review', id, 'api');
    assert.equal(result.status, code, result.stderr + result.stdout);
    const report = jr(root, `${dir}/agy-review-api.json`);
    assert.equal(report.status, code === 0 ? 'tuntas' : 'tidak tuntas');
    assert.deepEqual(report.temuan, code === 0 ? expected : []);
  };
  const valid = { temuan: [{ ...umum, lokasi: '' }, { ...khusus, lokasi: 'kode/src/main.js:2' }] };
  check({ structured_output: valid }, 0);
  check({ response: JSON.stringify(valid) }, 0);
  for (const lokasi of [undefined, 2]) {
    check({ structured_output: { temuan: [{ ...umum, lokasi }] }, response: JSON.stringify(valid) }, 2);
  }
});
