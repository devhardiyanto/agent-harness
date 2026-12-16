// T-07: branch kerja repo service di-push hanya setelah lucia-rv memberi VERDICT: clean untuk commit yang sama.
// Orkestrator mencatat verdict dengan `harness.mjs review <svc> --clean`; guard menolak push bila HEAD belum tercatat.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, runGit, today, writeAtomic } from './lib.mjs';

const KEEP = 200;
const stateFile = (root) => path.join(root, '.claude', 'state', 'review.json');
const head = (dir) => {
  const r = runGit(dir, ['rev-parse', 'HEAD']);
  return r.status === 0 ? r.stdout.trim() : null;
};
const branchOf = (dir) => {
  const r = runGit(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  return r.status === 0 ? r.stdout.trim() : null;
};
const inside = (dir, base) => {
  const rel = path.relative(path.resolve(base), path.resolve(dir));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

// Service terdaftar, atau path repo (mis. worktree) relatif terhadap services_dir atau root.
export function repoDir(root, cfg, target) {
  const base = path.join(root, cfg.services_dir);
  if (cfg.services.includes(target)) return path.join(base, target);
  for (const dir of [path.resolve(base, target), path.resolve(root, target)]) if (inside(dir, base) && fs.existsSync(dir)) return dir;
  return null;
}

export function record(root, cfg, target) {
  const dir = repoDir(root, cfg, target);
  if (!dir) return { ok: false, reason: `repo ${target} tidak ada di ${cfg.services_dir}/ (pakai nama service atau path repo/worktree di dalamnya)` };
  const sha = head(dir);
  if (!sha) return { ok: false, reason: `${target} belum punya commit` };
  const all = readJson(stateFile(root), {}) || {};
  all[sha] = { repo: path.relative(root, dir).split(path.sep).join('/'), branch: branchOf(dir) || '(detached)', tanggal: today() };
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
  fs.mkdirSync(path.dirname(stateFile(root)), { recursive: true });
  writeAtomic(stateFile(root), JSON.stringify(all, null, 2) + '\n');
  return { ok: true, sha, ...all[sha] };
}

export const reviewed = (root, sha) => !!sha && !!(readJson(stateFile(root), {}) || {})[sha];

// Push branch yang sedang aktif di repo service tanpa review tercatat → alasan blokir. Tag, branch lain, dan detached HEAD tidak dicek.
export function pushGate(root, cfg, dir, refs, args) {
  const base = path.resolve(root, cfg.services_dir);
  if (base === path.resolve(root) || !inside(dir, base) || args.includes('--tags') || args.includes('--delete') || args.includes('-d')) return null;
  const branch = branchOf(dir);
  if (!branch) return null;
  const current = !refs.length || refs.some((r) => {
    const src = r.replace(/^\+/, '').split(':')[0];
    return src === 'HEAD' || src === branch || src === `refs/heads/${branch}`;
  });
  const sha = current ? head(dir) : null;
  if (!sha || reviewed(root, sha)) return null;
  return `review lucia-rv untuk ${branch}@${sha.slice(0, 8)} belum tercatat (T-07). Jalankan lucia-rv dengan objektif, kriteria, dan diff;`
    + ` setelah VERDICT: clean: node .claude/hooks/harness.mjs review <service atau path repo> --clean, lalu push. Commit baru setelah review = review ulang.`;
}
