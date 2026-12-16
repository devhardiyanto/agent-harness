// 2.7.0: guard tulis memori lewat shell/skrip, target simpul, memori bawaan Claude Code, pemakaian dari `ingat`, dan review sebelum push.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sh, hx, project, commitAll, rd, wr } from './helpers.mjs';
import { evaluateBash, evaluateEdit } from '../kernel/.claude/hooks/guard.mjs';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { nodeText } from '../kernel/.claude/hooks/simpul.mjs';

const bashOk = (root, command, cwd = root) => evaluateBash(root, loadConfig(root), { tool_name: 'Bash', cwd, tool_input: { command } }).ok;

test('guard menolak tulis memori lewat shell, fungsi shell, dan skrip', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-shell-'));
  const facts = path.join(root, 'docs/memory/f');
  fs.mkdirSync(facts, { recursive: true });
  assert.equal(bashOk(root, 'sed -i "s/a/b/" docs/memory/f/a.md'), false);
  assert.equal(bashOk(root, 'cd docs/memory/f\nw() { cat > "$1.md"; }\nw baru <<\'X\'\nisi\nX'), false, 'fungsi shell dengan path relatif');
  assert.equal(bashOk(root, 'cat > baru.md', facts), false, 'cwd di folder simpul');
  assert.equal(bashOk(root, "python - <<'EOF'\np='docs/memory/f/a.md'\nopen(p,'w').write('x')\nEOF"), false, 'Python heredoc');
  assert.equal(bashOk(root, 'node -e "require(\'fs\').writeFileSync(\'docs/memory/f/a.md\', \'x\')"'), false, 'Node -e');
  assert.equal(bashOk(root, 'rm docs/memory/f/a.md'), false, 'hapus lewat memori --hapus');
  assert.equal(bashOk(root, 'cp /tmp/x.md ~/.claude/projects/-r/memory/x.md'), false, 'memori bawaan');
  // Membaca, git, dan harness tetap boleh.
  for (const ok of ['cat docs/memory/f/a.md', 'grep -rn kpb docs/memory/f', 'git add docs/memory && git diff -- docs/memory/f',
    'node .claude/hooks/harness.mjs memori --bangun 2>&1 | tail -1', 'ls docs/memory/f > /dev/null', 'cp docs/memory/f/a.md /tmp/a.md',
    "python - <<'EOF'\nprint(open('docs/memory/f/a.md').read())\nEOF", 'rm ~/.claude/projects/-r/memory/lama.md']) {
    assert.equal(bashOk(root, ok), true, ok);
  }
  assert.equal(bashOk(root, "python - <<'EOF'\nopen('docs/topics/x/plan.md','w').write('x')\nEOF"), true, 'skrip di luar memori');
});

test('guard menolak simpul di atas target, kecuali simpul lama yang tidak bertambah panjang', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-target-'));
  const file = path.join(root, 'docs/memory/f/fakta.md');
  const write = (content) => evaluateEdit(root, { tool_name: 'Write', tool_input: { file_path: file, content } });
  assert.equal(write(nodeText({ ringkas: 'Cache dibersihkan setelah ubah setting.', isi: 'Fakta pendek.' })).ok, true);
  assert.match(write(nodeText({ ringkas: 'r'.repeat(101), isi: 'Fakta.' })).reason, /ringkas: 101\/100/);
  assert.match(write(nodeText({ ringkas: 'Pendek.', isi: 'i'.repeat(401) })).reason, /isi simpul 401\/400/);
  wr(root, 'docs/memory/f/fakta.md', nodeText({ ringkas: 'Pendek.', isi: 'i'.repeat(500) }));
  assert.equal(write(nodeText({ ringkas: 'Pendek.', isi: 'j'.repeat(450) })).ok, true, 'memadatkan simpul lama boleh');
  assert.equal(write(nodeText({ ringkas: 'Pendek.', isi: 'j'.repeat(520) })).ok, false, 'menambah panjang ditolak');
  const auto = evaluateEdit(root, { tool_name: 'Write', tool_input: { file_path: path.join(os.homedir(), '.claude/projects/-r/memory/x.md'), content: 'x' } });
  assert.match(auto.reason, /memori bawaan Claude Code/);
});

test('ingat mencatat simpul teratas; topic close menguatkannya sekali', () => {
  const root = project({ v1: true });
  wr(root, 'docs/memory/f/deploy-staging.md', nodeText({ tag: ['deploy'], ringkas: 'Deploy staging dari tag.', isi: 'Deploy staging dari tag -stg.' }));
  wr(root, 'docs/memory/f/sql-prod.md', nodeText({ tag: ['sql'], ringkas: 'SQL prod read only.', isi: 'SQL prod dibungkus READ ONLY.' }));
  assert.match(hx(root, 'ingat', 'deploy').stdout, /deploy-staging/);
  hx(root, 'ingat', 'deploy staging');
  assert.match(hx(root, 'topic', 'new', 'Uji pakai').stdout, /dibuat/);
  const close = hx(root, 'topic', 'close', 'uji-pakai');
  assert.match(close.stdout, /memori dipakai \(kuat \+1, dari ingat\): deploy-staging\n/);
  assert.match(rd(root, 'docs/memory/f/deploy-staging.md'), /kuat: 2/);
  assert.match(rd(root, 'docs/memory/f/sql-prod.md'), /kuat: 1/);
  assert.doesNotMatch(hx(root, 'topic', 'close', 'uji-pakai').stdout, /memori dipakai/, 'catatan dikosongkan');
});

test('push branch kerja service butuh review clean untuk HEAD yang sama', () => {
  const root = project({ v1: true });
  const svc = path.join(root, 'source-code/api');
  commitAll(svc, 'init');
  sh('git', ['checkout', '-qb', 'fix/x'], svc);
  wr(svc, 'a.txt', '1');
  commitAll(svc, 'satu');
  const push = (cmd = 'git push -u origin fix/x') => evaluateBash(root, loadConfig(root), { tool_name: 'Bash', cwd: svc, tool_input: { command: cmd } });
  assert.match(push().reason, /review lucia-rv untuk fix\/x@\w{8} belum tercatat \(T-07\)/);
  assert.equal(push('git push origin v1.2.3-stg').ok, true, 'tag tidak dicek');
  assert.equal(push('git push origin --tags').ok, true);
  assert.equal(bashOk(root, 'git push -u origin feat/docs'), true, 'repo root tidak dicek');
  const rec = hx(root, 'review', 'api', '--clean');
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /review clean dicatat: source-code\/api fix\/x@\w{8}/);
  assert.equal(push().ok, true);
  assert.equal(push('git push').ok, true);
  wr(svc, 'a.txt', '2');
  commitAll(svc, 'dua');
  assert.equal(push().ok, false, 'commit baru setelah review = review ulang');
  assert.equal(hx(root, 'review', 'tidak-ada', '--clean').status, 1);
  assert.equal(hx(root, 'review', 'api').status, 1, 'tanpa --clean');
});

test('doctor memperingatkan sisa memori bawaan Claude Code', () => {
  const root = project({ v1: true });
  const conf = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-conf-'));
  const dir = path.join(conf, 'projects', path.resolve(root).replace(/[^a-zA-Z0-9]/g, '-'), 'memory');
  wr(dir, 'pelajaran.md', 'x');
  process.env.CLAUDE_CONFIG_DIR = conf;
  try {
    assert.match(hx(root, 'doctor').stdout, /memori bawaan Claude Code \| PERINGATAN \| 1 berkas/);
  } finally { delete process.env.CLAUDE_CONFIG_DIR; }
});
