#!/usr/bin/env node
// Installer Harness. Ganti penuh (bukan update): yang lama dibuang, yang baru dipasang.
// Pakai:  node install.mjs [folder-project] [--yes] [--dry-run] [--branch NAMA] [--repo owner/repo]
//                          [--project-name NAMA] [--root-branch main] [--allow-dirty] [--no-commit]
//                          [--in-place] [--commit-message TEKS]  (update di branch aktif tanpa branch baru; dipakai `harness update`)
//                          [--ignore backup,tmp]  folder/file di root yang diabaikan harness: masuk .gitignore dan TIDAK di-commit
//                                                 (folder bernama backup/ atau backups/ otomatis diabaikan; matikan: --no-auto-ignore)
// Tanpa dependency; Node >= 22.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addProject, setInstaller } from './scripts/projects.mjs';
import { detectServices } from './scripts/installer/detect.mjs';
import { renderStage } from './scripts/installer/staging.mjs';
import { cmpVer } from './scripts/util.mjs';
import { userMdPath, HEADER } from './kernel/.claude/hooks/memory.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KERNEL = path.join(HERE, 'kernel');
const VERSION = fs.readFileSync(path.join(HERE, 'VERSION'), 'utf8').trim();
const LEGACY_BLOCKS = ['executor'];

// ---------- argumen ----------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d = null) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const valueFlags = new Set(['branch', 'repo', 'project-name', 'root-branch', 'ignore', 'commit-message']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !valueFlags.has((argv[i - 1] || '').replace(/^--/, '')));
const target = path.resolve(positional[0] || process.cwd());
const optAll = (n) => argv.flatMap((a, i) => (a === `--${n}` && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1].split(',') : []));
const DRY = flag('dry-run');
const UPDATE = flag('update');
const IN_PLACE = flag('in-place');
const warnings = [];
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

// ---------- util ----------
// claude di Windows adalah claude.cmd: perlu shell. Satu string perintah (bukan args + shell:true, yang memicu DEP0190 di Node 24).
const sh = (cmd, args, cwd = target) => (process.platform === 'win32' && cmd === 'claude' && args.every((a) => /^[\w.=-]+$/.test(a))
  ? spawnSync([cmd, ...args].join(' '), { cwd, encoding: 'utf8', shell: true })
  : spawnSync(cmd, args, { cwd, encoding: 'utf8' }));
// Bandingkan path lewat realpath: di Windows, tmp bisa berbentuk 8.3 (RUNNER~1) sedangkan git mengembalikan nama panjang.
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const samePath = (a, b) => (process.platform === 'win32' ? real(a).toLowerCase() === real(b).toLowerCase() : real(a) === real(b));
const out = (r) => (r.stdout || '').trim();
const exists = (p) => fs.existsSync(path.join(target, p));
const log = (s = '') => console.log(s);
// Entri root yang bukan milik harness (mis. backup/). Dinormalisasi; yang berbahaya ditolak.
const AUTO_IGNORE = ['backup', 'backups'];
const IGNORE = (() => {
  const set = new Set();
  for (const raw of optAll('ignore')) {
    const n = raw.trim().replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '');
    if (!n) continue;
    if (n.includes('..') || n.includes('/') || /[*?\[\]!#]/.test(n)) { console.error(`\nGAGAL: --ignore "${raw}": hanya nama folder/file di root (tanpa "/", "..", atau pola).`); process.exit(1); }
    if (['.git', '.claude', 'docs', 'source-code', 'scripts'].includes(n)) { console.error(`\nGAGAL: --ignore ${n}: itu direktori milik harness/project, tidak boleh diabaikan.`); process.exit(1); }
    set.add(n);
  }
  if (!flag('no-auto-ignore')) for (const n of AUTO_IGNORE) if (fs.existsSync(path.join(target, n))) set.add(n);
  return [...set];
})();
const table = (head, rows) => {
  log(`| ${head.join(' | ')} |`); log(`|${head.map(() => '---').join('|')}|`);
  for (const r of rows) log(`| ${r.join(' | ')} |`);
};
const die = (m) => { console.error(`\nGAGAL: ${m}`); process.exit(1); };

// ---------- 1. prasyarat (dicek, tidak dipasang) ----------
function prereq() {
  const rows = [];
  const add = (n, ok, note, fatal = false) => rows.push({ n, ok, note, fatal });
  add('node >= 22', Number(process.versions.node.split('.')[0]) >= 22, process.versions.node, true);
  const git = sh('git', ['--version'], HERE);
  add('git', git.status === 0, out(git) || 'tidak ditemukan', true);
  const gh = sh('gh', ['--version'], HERE);
  add('gh (cek PR merged, buat PR)', gh.status === 0, gh.status === 0 ? out(gh).split('\n')[0] : 'pasang GitHub CLI lalu gh auth login');
  const cl = sh('claude', ['--version'], HERE);
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(out(cl));
  const okv = v && (+v[1] > 2 || (+v[1] === 2 && (+v[2] > 1 || (+v[2] === 1 && +v[3] >= 295))));
  add('claude >= 2.1.295 (onFailure: block)', !!okv, out(cl) || 'claude tidak ditemukan di PATH');
  log('## Prasyarat'); table(['cek', 'hasil', 'catatan'], rows.map((r) => [r.n, r.ok ? 'OK' : (r.fatal ? 'GAGAL' : 'PERINGATAN'), r.note]));
  if (rows.some((r) => r.fatal && !r.ok)) die('prasyarat wajib belum terpenuhi.');
}

// ---------- 2. deteksi ----------
const OLD_PATHS = [
  '.claude/agents', '.claude/commands', '.claude/skills', '.claude/hooks', '.claude/rules', '.claude/output-styles',
  '.claude/settings.json', 'CLAUDE.md', 'AGENTS.md', 'harness.config.json',
  'docs/_map.md', 'docs/_registry.md', 'docs/knowledge', 'docs/templates', 'docs/_archive', 'docs/work', 'ops',
  'scripts/verify-harness.py', 'scripts/precompact-backup.js', 'scripts/check-token-threshold.js', 'scripts/graphify-build.sh',
  'scripts/check-task-completion.sh', 'scripts/check-session-start.sh', 'scripts/check-merge-tracker-sync.sh',
  'scripts/check-git-gate.sh', 'scripts/check-dependency-gate.sh',
];
const KEEP_PATHS = ['.claude/settings.local.json', '.mcp.json', 'CLAUDE.local.md', 'source-code', 'docs (file lain)', '.gitignore (ditambah)'];

function checkTargetPath(rel) {
  let current = target;
  for (const part of rel.split('/')) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) die(`path installer berupa symlink: ${rel}`);
    if (!stat || !stat.isDirectory()) break;
  }
}

function installerRepoSlug() {
  const r = opt('repo');
  if (r) return r;
  const u = out(sh('git', ['remote', 'get-url', 'origin'], HERE));
  const m = /github\.com[:/]([^/]+\/[^/.]+)(\.git)?$/.exec(u);
  return m ? m[1] : null;
}

// ---------- 4. terapkan ----------
const GITIGNORE = ['.harness-staging/', '.harness-backup-*/', '.harness/', '.claude/audit/', '.claude/state/', '.claude/worktrees/', '.claude/settings.local.json', 'CLAUDE.local.md'];
function applyGitignore(isGit) {
  const p = path.join(target, '.gitignore');
  const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  const lines = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const add = [...GITIGNORE];
  for (const n of IGNORE) add.push(`/${n}${fs.existsSync(path.join(target, n)) && fs.statSync(path.join(target, n)).isFile() ? '' : '/'}`);
  if (exists('source-code') && !(isGit && out(sh('git', ['ls-files', '--', 'source-code']))) ) add.push('/source-code/');
  const missing = add.filter((l) => !lines.has(l));
  if (missing.length) fs.writeFileSync(p, cur.replace(/\n*$/, '\n') + `\n# harness\n${missing.join('\n')}\n`);
}

async function confirm(q) {
  if (flag('yes')) return true;
  if (!process.stdin.isTTY) die('tidak ada TTY: jalankan ulang dengan --yes setelah meninjau rencana (atau --dry-run).');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question(q)).trim().toLowerCase(); rl.close();
  return a === 'ganti' || a === 'y' || a === 'ya';
}

// ---------- main ----------
log(`# Harness installer ${VERSION}\nproject: ${target}${DRY ? '  (DRY RUN: tidak ada yang diubah)' : ''}\n`);
if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) die(`folder tidak ada: ${target}`);
if (path.resolve(target) === path.resolve(HERE)) die('jangan jalankan di folder installer sendiri; arahkan ke folder project.');
prereq();

const top = out(sh('git', ['rev-parse', '--show-toplevel']));
const isGit = !!top && samePath(top, target);
if (top && !isGit) die(`${target} berada di dalam repo git lain (${top}). Jalankan di root project itu.`);
const existing = OLD_PATHS.filter(exists);
const mode = existing.length ? 'existing' : 'new';
// Pasang ulang di atas harness v1: pengetahuan (docs/knowledge) dan work item (docs/work) adalah DATA user, bukan perangkat; jangan dibuang.
const hadV1 = exists('.claude/harness.version');
// Dokumentasi/data user TIDAK PERNAH dibuang, juga pada root yang belum ber-harness v1 (docs/discussion bahkan tidak ada di daftar buang).
const PRESERVE = ['docs/knowledge', 'docs/work', 'docs/topics', 'docs/sessions', 'docs/memory', 'docs/_legacy', 'docs/_map.md', 'docs/_archive', 'docs/_registry.md'];
const installedVer = hadV1 ? (() => { try { return JSON.parse(fs.readFileSync(path.join(target, '.claude', 'harness.version'), 'utf8')).version || null; } catch { return null; } })() : null;
if (UPDATE) {
  if (!hadV1) die('--update butuh harness terpasang (.claude/harness.version tidak ada). Jalankan tanpa --update untuk memasang.');
  if (installedVer && cmpVer(installedVer, VERSION) > 0 && !flag('force')) die(`terpasang ${installedVer} lebih baru dari installer ${VERSION}. Perbarui installer dulu (git pull), atau --force untuk menurunkan versi.`);
  if (installedVer && cmpVer(installedVer, VERSION) === 0 && !flag('force')) { log(`Sudah terbaru (${VERSION}). Tidak ada yang diubah. Pakai --force untuk memasang ulang berkas harness.`); process.exit(0); }
  log(`Pembaruan: ${installedVer || '(versi tidak terbaca)'} → ${VERSION}\n`);
}
const oldCfg = hadV1 ? (() => {
  const f = path.join(target, 'harness.config.json');
  if (!fs.existsSync(f)) return {};
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { die(`harness.config.json tidak bisa dibaca (${e.message}). Perbaiki dulu; installer tidak menimpa config yang rusak.`); }
})() : {};
const det = detectServices(target, sh);
// Update tidak boleh menghapus diam-diam service yang tercatat di config hanya karena foldernya tidak ada di mesin ini (klon sebagian, repo belum di-clone, salah branch).
// Service yang hilang dari disk tetap di config dan rule svc-*.md-nya tetap; doctor melaporkannya, user yang memutuskan membuangnya.
const keptSvc = hadV1 && Array.isArray(oldCfg.services) ? oldCfg.services.filter((n) => !det.services.some((s) => s.name === n)) : [];
if (keptSvc.length) warnings.push(`service di config tidak ditemukan di source-code/ pada mesin ini, DIPERTAHANKAN: ${keptSvc.join(', ')}. Hapus manual dari harness.config.json bila memang sudah tidak ada.`);
// Root pra-v1: harness lama diganti penuh (ada tag cadangan), kecuali data user (PRESERVE).
// Root ber-v1 (install ulang/--update): hanya berkas milik harness yang sudah usang yang dibuang; berkas buatan user di .claude/ dan semua dokumen tidak disentuh.
const ownedNow = () => {
  const out = new Set(['.claude/harness.version', '.claude/harness.manifest.json']);
  const walkK = (d) => { for (const e of fs.readdirSync(path.join(KERNEL, d), { withFileTypes: true })) { const r = `${d}/${e.name}`; if (e.isDirectory()) walkK(r); else out.add(r); } };
  walkK('.claude');
  for (const sv of det.services) out.add(`.claude/rules/svc-${sv.name}.md`);
  for (const n of keptSvc) out.add(`.claude/rules/svc-${n}.md`);
  return out;
};
const obsoleteOwned = () => {
  const now = ownedNow();
  let old = [];
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(target, '.claude', 'harness.manifest.json'), 'utf8'));
    if (Array.isArray(manifest?.files)) old = manifest.files;
  } catch { /* instalasi 1.2.0 belum punya manifest */ }
  if (!old.length && Array.isArray(oldCfg.services)) {
    old = oldCfg.services.map((n) => `.claude/rules/svc-${typeof n === 'string' ? n : n?.name}.md`);
  }
  return [...new Set(old)].filter((f) => {
    if (typeof f !== 'string' || !/^\.claude\/(?:agents|hooks|rules|skills|output-styles)\//.test(f)
        || f.split('/').some((part) => !part || part === '.' || part === '..' || /[\\:\0]/.test(part))) return false;
    if (now.has(f)) return false;
    checkTargetPath(f);
    return fs.lstatSync(path.join(target, f), { throwIfNoEntry: false })?.isFile();
  });
};
const removable = hadV1 ? obsoleteOwned() : existing.filter((p) => !PRESERVE.includes(p));
// sisa modul yang sudah dibuang: dideteksi, dilaporkan, TIDAK disentuh
const LEFTOVER = ['scripts/executor', '.agents'].filter(exists);

log(`\n## Deteksi\n- mode: **${mode}**${mode === 'existing' ? ' (harness lama ditemukan)' : ''}\n- git root project: ${isGit ? 'ya' : 'TIDAK (cadangan berupa salinan folder)'}\n- layout: ${det.layout}`);
if (det.services.length) { log(''); table(['service', 'stack', 'branch', 'remote'], det.services.map((s) => [s.name, s.stack, s.branch, s.remote])); }
if (det.skipped.length) log(`\nDilewati (bukan repo git): ${det.skipped.join(', ')}`);
if (!det.services.length && !keptSvc.length) log('\nPeringatan: tidak ada source-code/<repo git>. Layout "single": semua file di luar docs/ dan .claude/ dianggap kode yang di-gate.');

log('\n## Rencana');
table(['aksi', 'path'], [
  ...removable.map((p) => ['DIBUANG', p]),
  ...PRESERVE.filter(exists).map((p) => ['DIPERTAHANKAN', `${p} (data user${hadV1 ? '; hanya _TEMPLATE/README bawaan yang diperbarui' : '; tidak ditimpa'})`]),
  ...(exists('docs/discussion') ? [['DIPERTAHANKAN', 'docs/discussion (data user)']] : []),
  ...KEEP_PATHS.filter((p) => !p.includes(' ') ? exists(p) : true).map((p) => ['DIPERTAHANKAN', p]),
  ...IGNORE.map((n) => ['DIABAIKAN (.gitignore; tidak di-commit, tidak disentuh)', n]),
  ['DIPASANG', 'AGENTS.md, CLAUDE.md, harness.config.json, .claude/{settings.json,hooks,rules,agents,skills}, docs/{_map.md,knowledge,topics,memory}'],
  ...LEFTOVER.map((p) => ['DIBIARKAN (sisa modul lama; tidak dipakai lagi sejak 1.4.0, hapus manual bila sudah tidak perlu)', p]),
]);
log(`\nCadangan: ${isGit ? `tag git harness-pre-${UPDATE ? 'update' : 'v1'}-${stamp} di HEAD, ${IN_PLACE ? ', tetap di branch aktif (--in-place)' : `, lalu branch ${opt('branch', UPDATE ? 'harness-update' : 'harness-v1')}`}` : `salinan di .harness-backup-${stamp}/`}`);

const dirtyTracked = () => (isGit ? String(sh('git', ['status', '--porcelain', '--untracked-files=no']).stdout || '').trimEnd() : '');
const DIRTY_HELP = 'Saran: commit dulu (mis. git add -A && git commit -m "wip: docs"), supaya tag cadangan mencakup semuanya. --allow-dirty juga aman bila berkas itu data yang dipertahankan (docs/work, docs/knowledge): perubahan itu tidak disentuh, hanya tidak tercakup tag cadangan.';
if (DRY) {
  const d = flag('allow-dirty') ? '' : dirtyTracked();
  if (d) log(`\nPERINGATAN: pemasangan nyata akan berhenti, ada perubahan tracked yang belum di-commit:\n${d}\n${DIRTY_HELP}`);
  log('\nDry run selesai.'); process.exit(0);
}

if (isGit && !flag('allow-dirty')) {
  const dirty = dirtyTracked();
  if (dirty) die(`ada perubahan tracked yang belum di-commit:\n${dirty}\n${DIRTY_HELP}`);
}
if (!(await confirm(UPDATE ? `\nPerbarui berkas harness ${installedVer || '?'} → ${VERSION}? Data (docs/topics, docs/work, docs/knowledge, docs/sessions, docs/memory, _map.md, config) dipertahankan. (y/N): ` : mode === 'existing' ? `\nHarness lama ${removable.length ? `akan diganti; ${removable.length} berkas lama DIBUANG (lihat Rencana)` : 'akan diganti di tempat; tidak ada berkas yang dibuang'}. Data user dipertahankan. Ketik "ganti" untuk lanjut: ` : '\nPasang harness v1? (y/N): '))) die('dibatalkan oleh user.');

for (const rel of [...removable, '.harness-staging', '.gitignore', '.claude/settings.json', 'harness.config.json', 'docs/_map.md', ...det.services.map((s) => `.claude/rules/svc-${s.name}.md`)]) checkTargetPath(rel);
const slug = installerRepoSlug();
let stage;
try {
  stage = renderStage({ target, kernel: KERNEL, version: VERSION, stamp, services: det.services, mode,
    update: UPDATE, slug, previous: { hadV1, config: oldCfg, version: installedVer },
    projectName: opt('project-name'), rootBranch: opt('root-branch'), owned: ownedNow(), warnings });
} catch (error) {
  die(error.message);
}
function checkStage(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    checkTargetPath(path.relative(stage, file).split(path.sep).join('/'));
    if (item.isDirectory()) checkStage(file);
  }
}
checkStage(stage);
const installedPaths = [];
let branch = null; let tag = null;
try {
  if (isGit) {
    const hasCommit = sh('git', ['rev-parse', '-q', '--verify', 'HEAD']).status === 0;
    if (hasCommit) {
      const tagBase = `harness-pre-${UPDATE ? 'update' : 'v1'}-${stamp}`;
      tag = tagBase;
      for (let n = 2; sh('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).status === 0; n++) tag = `${tagBase}-${n}`;
      const r = sh('git', ['tag', tag]); if (r.status !== 0) die(`gagal membuat tag: ${r.stderr}`);
    }
    if (IN_PLACE) branch = out(sh('git', ['symbolic-ref', '--short', '-q', 'HEAD'])) || null; // tetap di branch aktif (harness update)
    else {
      branch = opt('branch', UPDATE ? 'harness-update' : 'harness-v1');
      if (sh('git', ['rev-parse', '--verify', '-q', branch]).status === 0) branch = `${branch}-${stamp}`;
      const sw = sh('git', ['switch', '-c', branch]);
      if (sw.status !== 0) die(`gagal membuat branch ${branch}: ${sw.stderr}`);
    }
  } else {
    const bk = path.join(target, `.harness-backup-${stamp}`);
    for (const p of existing) { fs.mkdirSync(path.dirname(path.join(bk, p)), { recursive: true }); fs.cpSync(path.join(target, p), path.join(bk, p), { recursive: true }); }
  }
  for (const p of removable) fs.rmSync(path.join(target, p), { recursive: true, force: true });
  for (const d of ['scripts', 'docs', '.claude']) { const dp = path.join(target, d); try { if (fs.existsSync(dp) && !fs.readdirSync(dp).length) fs.rmdirSync(dp); } catch { /* abaikan */ } }
  const isUserData = (rel) => PRESERVE.some((d) => rel === d || rel.startsWith(d + '/'));
  // Berkas bawaan harness di dalam folder data (templat dan README) diperbarui; berkas lain di PRESERVE yang sudah ada (mis. docs/knowledge/_init.md, log milik user) tidak pernah ditimpa.
  const harnessDoc = (rel) => rel === 'docs/knowledge/README.md';
  fs.cpSync(stage, target, { recursive: true, force: true, filter: (src, dest) => {
    const rel = path.relative(target, dest).split(path.sep).join('/');
    if (!fs.existsSync(dest) || !fs.statSync(dest).isFile() || (hadV1 && harnessDoc(rel)) || !isUserData(rel)) {
      if (fs.lstatSync(src).isFile()) installedPaths.push(rel);
      return true;
    }
    return false;
  } });
  for (const d of ['docs/knowledge', 'docs/topics']) fs.mkdirSync(path.join(target, d), { recursive: true });
  applyGitignore(isGit);
  fs.rmSync(stage, { recursive: true, force: true });
  try { fs.rmdirSync(path.dirname(stage)); } catch { /* staging lain masih ada */ }
} catch (e) {
  const undo = tag ? (IN_PLACE ? `git reset --hard ${tag}` : `git switch - && git branch -D ${branch}`) : isGit ? 'git checkout -- . (repo tanpa commit)' : 'salinan .harness-backup-*';
  die(`penerapan gagal: ${e.message}. Staging ada di ${stage}; pulihkan dengan: ${undo}`);
}

let committed = false;
if (isGit && !flag('no-commit')) {
  // Hanya path milik harness yang di-stage. JANGAN `git add -A`: itu ikut meng-commit file/folder lain yang belum di-track (backup/, catatan, dump).
  const tracked = new Set(sh('git', ['ls-files', '-z']).stdout.split('\0').filter(Boolean));
  const deletions = [...tracked].filter((f) => removable.some((p) => f === p || f.startsWith(p + '/')));
  const candidates = [...new Set([...deletions, ...installedPaths, '.gitignore'])].filter((f) => exists(f) || tracked.has(f));
  const excluded = sh('git', ['--literal-pathspecs', 'ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ...candidates]);
  const ignored = new Set((excluded.stdout || '').split('\0'));
  const stagePaths = candidates.filter((f) => !ignored.has(f));
  const added = excluded.status === 0 && stagePaths.length
    ? sh('git', ['--literal-pathspecs', 'add', '-A', '--', ...stagePaths])
    : { status: 1, stderr: excluded.stderr || 'tidak ada path yang dapat di-commit' };
  const nm = out(sh('git', ['config', 'user.name'])) ? [] : ['-c', 'user.name=harness-installer', '-c', 'user.email=harness@localhost'];
  const message = opt('commit-message') || (UPDATE ? `chore(harness): perbarui ke ${VERSION}` : `chore(harness): ganti ke harness v1 (${VERSION})`);
  const c = added.status === 0
    ? sh('git', [...nm, '--literal-pathspecs', 'commit', '--only', '-q', '-m', message, '--', ...stagePaths])
    : added;
  committed = c.status === 0;
  if (!committed) log(`\nPeringatan: commit gagal (${(c.stderr || c.stdout).trim().slice(0, 200)}). Perubahan tetap ada di working tree branch ${branch}.`);
}

try { setInstaller(HERE); } catch { /* opsional */ }
// Profil user (per orang, di luar repo) diimpor CLAUDE.md; dibuat kosong sekali agar impor tidak menunjuk berkas yang hilang.
try {
  const userMd = userMdPath();
  if (!DRY && !fs.existsSync(userMd)) { fs.mkdirSync(path.dirname(userMd), { recursive: true }); fs.writeFileSync(userMd, HEADER.user); }
} catch { /* opsional */ }
try { addProject(target); } catch (e) { warnings.push(`gagal mendaftarkan project di ~/.harness: ${e.message}`); }
log('\n## Selesai');
table(['item', 'nilai'], [
  ['mode', mode], ['service terdeteksi', det.services.map((s) => s.name).join(', ') || '-'],
  ['cadangan', tag ? `tag ${tag}` : isGit ? '(repo tanpa commit)' : `.harness-backup-${stamp}/`],
  ['branch', branch || '-'], ['commit', committed ? 'ya' : 'tidak'],
  ['plugin', 'global (scope user): dipasang sekali per mesin, bukan per project'],
]);
if (warnings.length) log(`\nPeringatan:\n${warnings.map((w) => `- ${w}`).join('\n')}`);
log('\n## Langkah berikutnya (kamu)');
log('1. Plugin (/harness:init, /harness:update) global sekali per mesin:  node scripts/update-all.mjs --setup-plugin. Lewati bila sudah.');
log('2. Cek:  node .claude/hooks/harness.mjs doctor');
log('3. Akun git service: isi "git": {"default_account": "<akun>"} di harness.config.json, lalu  node .claude/hooks/harness.mjs git-auth --apply');
log('4. Data 1.x (docs/work, sesi lama): di sesi claude ketik  /remap');
log('5. Pakai: jelaskan tujuan sesi di pesan pertama; agent membuat topik di docs/topics/.');
if (LEFTOVER.length || LEGACY_BLOCKS.some((k) => oldCfg[k])) log(`\nCatatan: sisa modul lama (${[...LEFTOVER, ...LEGACY_BLOCKS.filter((k) => oldCfg[k]).map((k) => `config.${k}`)].join(', ')}) dibiarkan apa adanya. Executor dan dispatch sudah dibuang di harness ini; hapus sendiri bila tidak diperlukan.`);
if (tag) log(`\nKembali ke harness lama kapan saja:  git switch -c lama ${tag}`);
