import fs from 'node:fs';
import path from 'node:path';

const log = (s = '') => console.log(s);
const out = (r) => (r.stdout || '').trim();

// ---------- 4. terapkan ----------
const GITIGNORE = ['.harness-staging/', '.harness-backup-*/', '.harness/', '.claude/audit/', '.claude/state/', '.claude/worktrees/', '.claude/settings.local.json', 'CLAUDE.local.md'];
function applyGitignore(target, isGit, ignored, sh, servicesDir) {
  const p = path.join(target, '.gitignore');
  const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  const lines = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const add = [...GITIGNORE];
  for (const n of ignored) add.push(`/${n}${fs.existsSync(path.join(target, n)) && fs.statSync(path.join(target, n)).isFile() ? '' : '/'}`);
  if (fs.existsSync(path.join(target, servicesDir)) && !(isGit && out(sh('git', ['ls-files', '--', servicesDir]))) ) add.push(`/${servicesDir}/`);
  const missing = add.filter((l) => !lines.has(l));
  if (missing.length) fs.writeFileSync(p, cur.replace(/\n*$/, '\n') + `\n# harness\n${missing.join('\n')}\n`);
}

export function applyInstallation({ target, stage, stamp, servicesDir, version, isGit, update, inPlace,
  branchName, noCommit, commitMessage, existing, removable, preserve, hadV1, ignored, sh, die, checkTargetPath }) {
  const exists = (p) => fs.existsSync(path.join(target, p));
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
        const tagBase = `harness-pre-${update ? 'update' : 'v1'}-${stamp}`;
        tag = tagBase;
        for (let n = 2; sh('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).status === 0; n++) tag = `${tagBase}-${n}`;
        const r = sh('git', ['tag', tag]); if (r.status !== 0) die(`gagal membuat tag: ${r.stderr}`);
      }
      if (inPlace) branch = out(sh('git', ['symbolic-ref', '--short', '-q', 'HEAD'])) || null; // tetap di branch aktif (harness update)
      else {
        branch = branchName;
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
    const isUserData = (rel) => preserve.some((d) => rel === d || rel.startsWith(d + '/'));
    // Berkas bawaan harness di dalam folder data (templat dan README) diperbarui; berkas lain di preserve yang sudah ada (mis. docs/knowledge/_init.md, log milik user) tidak pernah ditimpa.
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
    applyGitignore(target, isGit, ignored, sh, servicesDir);
    fs.rmSync(stage, { recursive: true, force: true });
    try { fs.rmdirSync(path.dirname(stage)); } catch { /* staging lain masih ada */ }
  } catch (e) {
    const undo = tag ? (inPlace ? `git reset --hard ${tag}` : `git switch - && git branch -D ${branch}`) : isGit ? 'git checkout -- . (repo tanpa commit)' : 'salinan .harness-backup-*';
    die(`penerapan gagal: ${e.message}. Staging ada di ${stage}; pulihkan dengan: ${undo}`);
  }

  let committed = false;
  if (isGit && !noCommit) {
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
    const message = commitMessage || (update ? `chore(harness): perbarui ke ${version}` : `chore(harness): ganti ke harness v1 (${version})`);
    const c = added.status === 0
      ? sh('git', [...nm, '--literal-pathspecs', 'commit', '--only', '-q', '-m', message, '--', ...stagePaths])
      : added;
    committed = c.status === 0;
    if (!committed) die(`commit gagal (${(c.stderr || c.stdout).trim().slice(0, 200)}). Perubahan tetap ada di working tree branch ${branch}.`);
  }
  return { branch, tag, committed };
}
