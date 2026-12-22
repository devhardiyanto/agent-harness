// S2: harness.version, install --update, doctor, dan jaminan data user selamat. Jalankan: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sh, install, hx, project, gitRepo, commitAll, rd, wr, jr, here } from './helpers.mjs';

const VERSION = fs.readFileSync(path.join(here, '..', 'VERSION'), 'utf8').trim();

function userData(root) {
  wr(root, 'docs/discussion/catatan.md', 'diskusi penting');
  wr(root, 'docs/work/2026-01-01-x/plan.md', '---\ntitle: x\nstatus: done\nservices: [api]\n---\n');
  wr(root, 'docs/knowledge/api/summary.md', 'ringkasan hasil onboard');
  wr(root, 'docs/_map.md', '# peta hasil onboard\n');
  wr(root, '.claude/rules/aturan-saya.md', 'aturan buatan user');
  wr(root, '.claude/agents/agent-saya.md', 'agent buatan user');
  const cfg = jr(root, 'harness.config.json');
  cfg.root_branch = 'production'; cfg.protected_branches = ['production', 'main']; cfg.checks = { api: { test: 'npm test' } };
  wr(root, 'harness.config.json', JSON.stringify(cfg, null, 2));
  commitAll(root, 'data user');
}
const intact = (root) => {
  assert.equal(rd(root, 'docs/discussion/catatan.md'), 'diskusi penting');
  assert.ok(rd(root, 'docs/work/2026-01-01-x/plan.md').includes('status: done'));
  assert.equal(rd(root, 'docs/knowledge/api/summary.md'), 'ringkasan hasil onboard');
  assert.equal(rd(root, 'docs/_map.md'), '# peta hasil onboard\n');
  assert.equal(rd(root, '.claude/rules/aturan-saya.md'), 'aturan buatan user');
  assert.equal(rd(root, '.claude/agents/agent-saya.md'), 'agent buatan user');
  const cfg = jr(root, 'harness.config.json');
  assert.equal(cfg.root_branch, 'production', 'root_branch user tidak direset ke main');
  assert.deepEqual(cfg.protected_branches, ['production', 'main']);
  assert.equal(cfg.checks, undefined, '2.0: checks 1.x dibuang');
};

test('pasang menulis harness.version dan manifest; doctor melaporkan versi', () => {
  const root = project({ v1: true });
  const v = jr(root, '.claude/harness.version');
  assert.equal(v.version, VERSION);
  const m = jr(root, '.claude/harness.manifest.json');
  assert.ok(m.files.includes('.claude/hooks/guard.mjs') && m.files.includes('.claude/rules/svc-api.md'));
  assert.ok(m.files.includes('.claude/hooks/metrics-auto.mjs'));
  const d = hx(root, 'doctor');
  assert.equal(d.status, 0, d.stdout);
  assert.match(d.stdout, /harness\.version \| OK/);
});

test('doctor: config dan versi terpasang tidak sama → GAGAL dengan petunjuk update', () => {
  const root = project({ v1: true });
  const cfg = jr(root, 'harness.config.json'); cfg.harness_version = '0.0.1';
  wr(root, 'harness.config.json', JSON.stringify(cfg));
  const d = hx(root, 'doctor');
  assert.equal(d.status, 2);
  assert.match(d.stdout, /versi config = versi terpasang \| GAGAL/);
});

test('--update tanpa harness terpasang: ditolak dan tidak mengubah apa pun', () => {
  const root = project();
  const r = install(root, '--update', '--yes');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--update butuh harness terpasang/);
  assert.equal(fs.existsSync(path.join(root, '.claude')), false);
});

test('--update pada versi yang sama: tidak ada perubahan; --force memasang ulang', () => {
  const root = project({ v1: true });
  const head = sh('git', ['rev-parse', 'HEAD'], root).stdout;
  const r = install(root, '--update', '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Sudah terbaru/);
  assert.equal(sh('git', ['rev-parse', 'HEAD'], root).stdout, head);
  assert.doesNotMatch(sh('git', ['branch'], root).stdout, /harness-update/);
  const f = install(root, '--update', '--yes', '--force');
  assert.equal(f.status, 0, f.stderr + f.stdout);
  assert.match(sh('git', ['branch'], root).stdout, /harness-update/);
});

test('--update menurunkan versi: ditolak tanpa --force', () => {
  const root = project({ v1: true });
  const v = jr(root, '.claude/harness.version'); v.version = '9.0.0';
  wr(root, '.claude/harness.version', JSON.stringify(v));
  commitAll(root, 'versi baru');
  const r = install(root, '--update', '--yes');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /lebih baru dari installer/);
});

test('--update dari versi lama: hook diperbarui, data user dan berkas buatan user selamat', () => {
  const root = project({ v1: true });
  userData(root);
  // meniru instalasi lama: versi lebih rendah, hook rusak/usang, berkas usang milik harness
  const v = jr(root, '.claude/harness.version'); v.version = '1.0.0';
  wr(root, '.claude/harness.version', JSON.stringify(v));
  const previous = jr(root, 'harness.config.json');
  previous.metrics = { enabled: false, retention_days: 15 };
  wr(root, 'harness.config.json', JSON.stringify(previous));
  wr(root, '.claude/hooks/guard.mjs', '// versi lama');
  const man = jr(root, '.claude/harness.manifest.json'); man.files.push('.claude/hooks/usang.mjs');
  wr(root, '.claude/harness.manifest.json', JSON.stringify(man));
  wr(root, '.claude/hooks/usang.mjs', '// hook yang sudah tidak ada di kernel');
  commitAll(root, 'meniru instalasi lama');

  const dry = install(root, '--update', '--dry-run');
  assert.match(dry.stdout, new RegExp(`Pembaruan: 1\\.0\\.0 → ${VERSION.replace(/\./g, '\\.')}`));
  assert.match(dry.stdout, /DIBUANG\s*\| \.claude\/hooks\/usang\.mjs/);
  assert.doesNotMatch(dry.stdout, /DIBUANG\s*\| docs/);
  assert.equal(rd(root, '.claude/hooks/guard.mjs'), '// versi lama', 'dry-run tidak mengubah apa pun');

  const r = install(root, '--update', '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(rd(root, '.claude/hooks/guard.mjs').length > 100, 'hook diganti versi kernel');
  assert.equal(fs.existsSync(path.join(root, '.claude/hooks/usang.mjs')), false, 'berkas usang milik harness dibuang');
  intact(root);
  assert.equal(jr(root, '.claude/harness.version').previous, '1.0.0');
  const { auto_import, enabled, retention_days } = jr(root, 'harness.config.json').metrics;
  assert.deepEqual([auto_import, enabled, retention_days], [true, false, 15]);
  assert.equal(jr(root, 'harness.config.json').harness_version, VERSION);
  assert.match(sh('git', ['tag'], root).stdout, /harness-pre-update-/);
  assert.equal(sh('git', ['branch', '--show-current'], root).stdout.trim(), 'harness-update');
  assert.equal(sh('git', ['status', '--porcelain'], root).stdout.trim(), '');
  assert.equal(hx(root, 'doctor').status, 0);
});

test('--update membawa pengaturan user di settings.json (izin dan kunci lain)', () => {
  const root = project({ v1: true });
  const st = jr(root, '.claude/settings.json');
  st.permissions.allow.push('Bash(npm run lint)'); st.env = { FOO: 'bar' };
  delete st.hooks.SessionEnd;
  const cfg = jr(root, 'harness.config.json');
  cfg.metrics.auto_import = false;
  wr(root, 'harness.config.json', JSON.stringify(cfg));
  wr(root, '.claude/settings.json', JSON.stringify(st, null, 2));
  const v = jr(root, '.claude/harness.version'); v.version = '1.0.0'; wr(root, '.claude/harness.version', JSON.stringify(v));
  commitAll(root, 'settings user');
  assert.equal(install(root, '--update', '--yes').status, 0);
  const after = jr(root, '.claude/settings.json');
  assert.ok(after.permissions.allow.includes('Bash(npm run lint)'));
  assert.ok(after.permissions.allow.includes('Bash(node .claude/hooks/harness.mjs *)'));
  assert.deepEqual(after.env, { FOO: 'bar' });
  assert.deepEqual(Object.keys(after.hooks), ['PreToolUse', 'SessionEnd']);
  assert.equal(jr(root, 'harness.config.json').metrics.auto_import, false);
});

test('config rusak: installer berhenti, config tidak ditimpa', () => {
  const root = project({ v1: true });
  wr(root, 'harness.config.json', '{ rusak');
  commitAll(root, 'config rusak');
  const r = install(root, '--update', '--yes', '--force');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /tidak bisa dibaca/);
  assert.equal(rd(root, 'harness.config.json'), '{ rusak');
});

test('root pra-v1: dokumentasi yang ada tidak dihapus dan tidak ditimpa', () => {
  const root = project();
  wr(root, 'docs/knowledge/api/summary.md', 'ringkasan lama');
  wr(root, 'docs/knowledge/README.md', 'readme milik user');
  wr(root, 'docs/work/lama/plan.md', 'plan lama');
  wr(root, 'docs/_map.md', '# peta lama\n');
  wr(root, 'docs/_archive/a.md', 'arsip');
  wr(root, 'docs/discussion/d.md', 'diskusi');
  wr(root, 'docs/other/n.md', 'lain');
  wr(root, 'AGENTS.md', 'aturan lama'); wr(root, '.claude/settings.json', '{}');
  commitAll(root, 'harness lama');
  const dry = install(root, '--dry-run');
  assert.doesNotMatch(dry.stdout, /DIBUANG\s*\| docs/);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const [p, c] of [['docs/knowledge/api/summary.md', 'ringkasan lama'], ['docs/knowledge/README.md', 'readme milik user'], ['docs/work/lama/plan.md', 'plan lama'], ['docs/_map.md', '# peta lama\n'], ['docs/_archive/a.md', 'arsip'], ['docs/discussion/d.md', 'diskusi'], ['docs/other/n.md', 'lain']]) {
    assert.equal(rd(root, p), c, p);
  }
  assert.ok(rd(root, 'AGENTS.md').includes('Harness 2.0: aturan kerja'), 'berkas perangkat tetap diganti');
  assert.ok(fs.existsSync(path.join(root, 'docs/topics')));
});

test('pasang ulang tanpa --update di atas v1 tetap menjaga root_branch dan data user', () => {
  const root = project({ v1: true });
  userData(root);
  const r = install(root, '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  intact(root);
});

test('--update --dry-run memperingatkan perubahan tracked yang belum di-commit; pemasangan nyata berhenti dengan saran', () => {
  const root = project({ v1: true });
  const v = jr(root, '.claude/harness.version'); v.version = '1.1.0'; wr(root, '.claude/harness.version', JSON.stringify(v)); // meniru instalasi lama
  wr(root, 'docs/note.md', 'catatan\n'); commitAll(root, 'docs');
  wr(root, 'docs/note.md', 'catatan diubah\n'); // tracked, belum di-commit
  const dry = install(root, '--update', '--dry-run');
  assert.equal(dry.status, 0, dry.stderr + dry.stdout);
  assert.match(dry.stdout, /PERINGATAN: pemasangan nyata akan berhenti/); assert.match(dry.stdout, /docs\/note\.md/);
  const real = install(root, '--update', '--yes');
  assert.notEqual(real.status, 0);
  assert.match(real.stderr + real.stdout, /Saran: commit dulu/);
  assert.match(real.stderr + real.stdout, /M docs\/note\.md/, 'status porcelain tidak boleh kehilangan spasi awal baris pertama');
  const ok = install(root, '--update', '--yes', '--allow-dirty');
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.stderr, /DEP0190/, 'tanpa peringatan args+shell di Node 24');
});

test('--update tidak menimpa svc-*.md buatan user; service baru tetap dibuatkan templat', () => {
  const root = project({ v1: true });
  const mine = '---\npaths:\n  - "source-code/api/**"\n---\n# Service: api\n\n- Stack: Node 20 (verifikasi manual)\n- Migrasi: keputusan manusia\n';
  wr(root, '.claude/rules/svc-api.md', mine);
  const v = jr(root, '.claude/harness.version'); v.version = '1.0.0'; wr(root, '.claude/harness.version', JSON.stringify(v));
  fs.rmSync(path.join(root, '.claude/rules/svc-web.md'));
  commitAll(root, 'svc rules milik user');
  const r = install(root, '--update', '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(rd(root, '.claude/rules/svc-api.md'), mine, 'svc-api.md buatan user dipertahankan');
  assert.match(rd(root, '.claude/rules/svc-web.md'), /terdeteksi installer/, 'service tanpa rule dibuatkan templat');
});

test('--update membuang pendaftaran plugin tingkat project lama, kunci settings lain tetap', () => {
  const root = project({ v1: true });
  const st = jr(root, '.claude/settings.json');
  st.enabledPlugins = { 'harness@harness-marketplace': true, 'lain@punya-user': true };
  st.extraKnownMarketplaces = { 'harness-marketplace': { source: { source: 'github', repo: 'x/y' } } };
  st.worktree = { bgIsolation: 'none' };
  wr(root, '.claude/settings.json', JSON.stringify(st, null, 2));
  const v = jr(root, '.claude/harness.version'); v.version = '1.0.0'; wr(root, '.claude/harness.version', JSON.stringify(v));
  commitAll(root, 'settings lama');
  const r = install(root, '--update', '--yes');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const after = jr(root, '.claude/settings.json');
  assert.equal(after.enabledPlugins['harness@harness-marketplace'], undefined);
  assert.equal(after.enabledPlugins['lain@punya-user'], true, 'plugin lain milik user tetap');
  assert.equal(after.extraKnownMarketplaces, undefined);
  assert.deepEqual(after.worktree, { bgIsolation: 'none' });
});

test('update tidak mendaftarkan git worktree di services_dir sebagai service', () => {
  const root = project({ v1: true });
  const api = path.join(root, 'source-code/api');
  commitAll(api, 'init');
  assert.equal(sh('git', ['worktree', 'add', '-q', '-b', 'fix/kpb', path.join(root, 'source-code/api-kpb')], api).status, 0);
  const r = install(root, '--update', '--yes', '--force');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const services = jr(root, 'harness.config.json').services;
  assert.ok(services.includes('api'));
  assert.ok(!services.includes('api-kpb'), `worktree terdaftar: ${services.join(', ')}`);
  const cfg = jr(root, 'harness.config.json');
  cfg.services.push('api-kpb');
  wr(root, 'harness.config.json', JSON.stringify(cfg, null, 2));
  commitAll(root, 'config lama memuat worktree');
  const again = install(root, '--update', '--yes', '--force');
  assert.equal(again.status, 0, again.stderr + again.stdout);
  assert.ok(!jr(root, 'harness.config.json').services.includes('api-kpb'), 'worktree di config lama dibuang saat update');
});
