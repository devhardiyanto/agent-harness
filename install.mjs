#!/usr/bin/env node
// Installer Harness. Pertahankan data pengguna saat instalasi dan update.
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
import { collisions } from './scripts/installer/preflight.mjs';
import { detectServices } from './scripts/installer/detect.mjs';
import { checkPrerequisites } from './scripts/installer/prerequisites.mjs';
import { applyInstallation } from './scripts/installer/apply.mjs';
import { printReport, table } from './scripts/installer/report.mjs';
import { renderStage } from './scripts/installer/staging.mjs';
import { DEFAULT_CONFIG } from './kernel/.claude/hooks/lib.mjs';
import { checkedConfig } from './kernel/.claude/hooks/config-check.mjs';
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
const RESERVED_DIRS = new Set(['.git', '.claude', 'docs', DEFAULT_CONFIG.services_dir, 'scripts']);
const AUTO_IGNORE = ['backup', 'backups'];
const IGNORE = (() => {
  const set = new Set();
  for (const raw of optAll('ignore')) {
    const n = raw.trim().replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '');
    if (!n) continue;
    if (n.includes('..') || n.includes('/') || /[*?\[\]!#]/.test(n)) { console.error(`\nGAGAL: --ignore "${raw}": hanya nama folder/file di root (tanpa "/", "..", atau pola).`); process.exit(1); }
    if (RESERVED_DIRS.has(n)) { console.error(`\nGAGAL: --ignore ${n}: itu direktori milik harness/project, tidak boleh diabaikan.`); process.exit(1); }
    set.add(n);
  }
  if (!flag('no-auto-ignore')) for (const n of AUTO_IGNORE) if (fs.existsSync(path.join(target, n))) set.add(n);
  return [...set];
})();
const die = (m) => { console.error(`\nGAGAL: ${m}`); process.exit(1); };

// ---------- 2. deteksi ----------
const OLD_PATHS = [
  '.claude/agents', '.claude/commands', '.claude/skills', '.claude/hooks', '.claude/rules', '.claude/output-styles',
  '.claude/settings.json', 'CLAUDE.md', 'AGENTS.md', 'harness.config.json',
  'docs/_map.md', 'docs/_registry.md', 'docs/knowledge', 'docs/templates', 'docs/_archive', 'docs/work',
  'scripts/verify-harness.py', 'scripts/precompact-backup.js', 'scripts/check-token-threshold.js', 'scripts/graphify-build.sh',
  'scripts/check-task-completion.sh', 'scripts/check-session-start.sh', 'scripts/check-merge-tracker-sync.sh',
  'scripts/check-git-gate.sh', 'scripts/check-dependency-gate.sh',
];
const KEEP_PATHS = ['.claude/settings.local.json', '.mcp.json', 'CLAUDE.local.md', 'docs (file lain)', '.gitignore (ditambah)'];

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
checkPrerequisites({ here: HERE, sh, die });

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
let oldCfg;
try { oldCfg = checkedConfig(target); } catch (error) { die(error.message); }
const servicesDir = oldCfg.services_dir ?? DEFAULT_CONFIG.services_dir;
if (IGNORE.includes(servicesDir.split('/')[0])) die('folder service tidak boleh diabaikan lewat --ignore');
const det = detectServices(target, sh, servicesDir);
if (UPDATE) {
  if (!hadV1) die('--update butuh harness terpasang (.claude/harness.version tidak ada). Jalankan tanpa --update untuk memasang.');
  if (installedVer && cmpVer(installedVer, VERSION) > 0 && !flag('force')) {
    die(`terpasang ${installedVer} lebih baru dari installer ${VERSION}. Perbarui installer dulu (git pull), atau --force untuk menurunkan versi.`);
  }
  if (installedVer && cmpVer(installedVer, VERSION) === 0 && !flag('force')) {
    log(`Sudah terbaru (${VERSION}). Tidak ada yang diubah. Pakai --force untuk memasang ulang berkas harness.`);
    process.exit(0);
  }
  log(`Pembaruan: ${installedVer || '(versi tidak terbaca)'} → ${VERSION}\n`);
}
// Update tidak boleh menghapus diam-diam service yang tercatat di config hanya karena foldernya tidak ada di mesin ini (klon sebagian, repo belum di-clone, salah branch).
// Service yang hilang dari disk tetap di config dan rule svc-*.md-nya tetap; doctor melaporkannya, user yang memutuskan membuangnya.
const keptSvc = hadV1 && Array.isArray(oldCfg.services)
  ? oldCfg.services.filter((n) => !det.services.some((s) => s.name === n) && !det.worktrees.includes(n)) : [];
if (keptSvc.length) {
  warnings.push(`service di config tidak ditemukan di ${servicesDir}/ pada mesin ini, DIPERTAHANKAN: ${keptSvc.join(', ')}.`
    + ` Hapus manual dari harness.config.json bila memang sudah tidak ada.`);
}
// Hapus hanya berkas usang satu per satu. Jangan hapus seluruh folder lama.
// Root ber-v1 (install ulang/--update): hanya berkas milik harness yang sudah usang yang dibuang; berkas buatan user di .claude/ dan semua dokumen tidak disentuh.
const ownedNow = () => {
  const out = new Set(['.claude/harness.version', '.claude/harness.manifest.json']);
  const walkK = (d) => { for (const e of fs.readdirSync(path.join(KERNEL, d), { withFileTypes: true })) { const r = `${d}/${e.name}`; if (e.isDirectory()) walkK(r); else out.add(r); } };
  walkK('.claude');
  for (const sv of det.services) out.add(`.claude/rules/svc-${sv.name}.md`);
  for (const n of keptSvc) out.add(`.claude/rules/svc-${n}.md`);
  return out;
};
const now = ownedNow();
let previous = null;
const obsoleteOwned = () => {
  let old = [];
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(target, '.claude', 'harness.manifest.json'), 'utf8'));
    if (Array.isArray(manifest?.files)) {
      old = manifest.files;
      previous = new Set(old);
    }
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
const removable = hadV1 ? obsoleteOwned() : existing.filter((p) =>
  p.startsWith('scripts/') && fs.lstatSync(path.join(target, p)).isFile());
let conflicts;
try {
  conflicts = collisions({ target, kernel: KERNEL, owned: now, previous, removable, isGit, hadV1, sh, checkTargetPath });
} catch (error) { die(error.message); }
// sisa modul yang sudah dibuang: dideteksi, dilaporkan, TIDAK disentuh
const LEFTOVER = ['scripts/executor', '.agents'].filter(exists);

log(`\n## Deteksi\n- mode: **${mode}**${mode === 'existing' ? ' (harness lama ditemukan)' : ''}`
  + `\n- git root project: ${isGit ? 'ya' : 'TIDAK (cadangan berupa salinan folder)'}\n- layout: ${det.layout}`);
if (det.services.length) { log(''); table(['service', 'stack', 'branch', 'remote'], det.services.map((s) => [s.name, s.stack, s.branch, s.remote])); }
if (det.skipped.length) log(`\nDilewati (bukan repo git): ${det.skipped.join(', ')}`);
if (det.worktrees.length) log(`\nDilewati (git worktree, bukan service): ${det.worktrees.join(', ')}`);
if (!det.services.length && !keptSvc.length) log(`\nPeringatan: tidak ada repo service di ${servicesDir}/. Layout single.`);

log('\n## Rencana');
table(['aksi', 'path'], [
  ...conflicts.map((p) => ['BENTURAN (pemasangan dihentikan)', p]),
  ...removable.map((p) => ['DIBUANG', p]),
  ...PRESERVE.filter(exists).map((p) => ['DIPERTAHANKAN', `${p} (data user${hadV1 ? '; hanya _TEMPLATE/README bawaan yang diperbarui' : '; tidak ditimpa'})`]),
  ...(exists('docs/discussion') ? [['DIPERTAHANKAN', 'docs/discussion (data user)']] : []),
  ...[...KEEP_PATHS, servicesDir].filter((p) => !p.includes(' ') ? exists(p) : true).map((p) => ['DIPERTAHANKAN', p]),
  ...IGNORE.map((n) => ['DIABAIKAN (.gitignore; tidak di-commit, tidak disentuh)', n]),
  ['DIPASANG', 'AGENTS.md, CLAUDE.md, harness.config.json, .claude/{settings.json,hooks,rules,agents,skills}, docs/{_map.md,knowledge,topics,memory}'],
  ...LEFTOVER.map((p) => ['DIBIARKAN (sisa modul lama, hapus manual bila sudah tidak perlu)', p]),
]);
const branchName = opt('branch', UPDATE ? 'harness-update' : 'harness-v1');
const branchHint = IN_PLACE ? 'tetap di branch aktif (--in-place)' : `lalu branch ${branchName}`;
const backup = isGit ? `tag git harness-pre-${UPDATE ? 'update' : 'v1'}-${stamp} di HEAD, ${branchHint}` : `salinan di .harness-backup-${stamp}/`;
log(`\nCadangan: ${backup}`);

const dirtyTracked = () => (isGit ? String(sh('git', ['status', '--porcelain', '--untracked-files=no']).stdout || '').trimEnd() : '');
const DIRTY_HELP = 'Saran: commit dulu (mis. git add -A && git commit -m "wip: docs"), supaya tag cadangan mencakup semuanya.'
  + ' --allow-dirty juga aman bila berkas itu data yang dipertahankan (docs/work, docs/knowledge): perubahan itu tidak disentuh, hanya tidak tercakup tag cadangan.';
if (DRY) {
  const d = flag('allow-dirty') ? '' : dirtyTracked();
  if (d) log(`\nPERINGATAN: pemasangan nyata akan berhenti, ada perubahan tracked yang belum di-commit:\n${d}\n${DIRTY_HELP}`);
  log('\nDry run selesai.'); process.exit(0);
}

if (conflicts.length) die(`benturan dengan berkas lokal; periksa dan pindahkan dahulu: ${conflicts.join(', ')}`);
if (isGit && !flag('allow-dirty')) {
  const dirty = dirtyTracked();
  if (dirty) die(`ada perubahan tracked yang belum di-commit:\n${dirty}\n${DIRTY_HELP}`);
}
let prompt = `\nPasang harness ${VERSION}? (y/N): `;
if (UPDATE) {
  prompt = `\nPerbarui berkas harness ${installedVer || '?'} → ${VERSION}? `
    + 'Data (docs/topics, docs/work, docs/knowledge, docs/sessions, docs/memory, _map.md, config) dipertahankan. (y/N): ';
} else if (mode === 'existing') {
  const action = removable.length ? `akan diganti; ${removable.length} berkas lama DIBUANG (lihat Rencana)`
    : 'akan diganti di tempat; tidak ada berkas yang dibuang';
  prompt = `\nHarness lama ${action}. Data user dipertahankan. Ketik "ganti" untuk lanjut: `;
}
if (!(await confirm(prompt))) die('dibatalkan oleh user.');

for (const rel of [
  ...removable, '.harness-staging', '.gitignore', '.claude/settings.json', 'harness.config.json', 'docs/_map.md',
  ...det.services.map((s) => `.claude/rules/svc-${s.name}.md`),
]) checkTargetPath(rel);
const slug = installerRepoSlug();
let stage;
try {
  stage = renderStage({ target, kernel: KERNEL, version: VERSION, stamp, services: det.services, worktrees: det.worktrees, servicesDir, mode,
    update: UPDATE, slug, previous: { hadV1, config: oldCfg, version: installedVer },
    projectName: opt('project-name'), rootBranch: opt('root-branch'), owned: now, warnings });
} catch (error) {
  die(error.message);
}
const { branch, tag, committed } = applyInstallation({
  target, stage, stamp, servicesDir, version: VERSION, isGit, update: UPDATE, inPlace: IN_PLACE,
  branchName,
  noCommit: flag('no-commit'), commitMessage: opt('commit-message'),
  existing, removable, preserve: PRESERVE, hadV1, ignored: IGNORE, sh, die, checkTargetPath,
});

try { setInstaller(HERE); } catch { /* opsional */ }
// Profil user (per orang, di luar repo) diimpor CLAUDE.md; dibuat kosong sekali agar impor tidak menunjuk berkas yang hilang.
try {
  const userMd = userMdPath();
  if (!DRY && !fs.existsSync(userMd)) { fs.mkdirSync(path.dirname(userMd), { recursive: true }); fs.writeFileSync(userMd, HEADER.user); }
} catch { /* opsional */ }
try { addProject(target); } catch (e) { warnings.push(`gagal mendaftarkan project di ~/.harness: ${e.message}`); }
printReport({ mode, services: det.services, tag, isGit, stamp, branch, committed, warnings,
  leftovers: LEFTOVER, legacyBlocks: LEGACY_BLOCKS.filter((k) => oldCfg[k]) });
