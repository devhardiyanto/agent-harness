// Status pengetahuan per service: ada atau belum, umur terhadap baseline, dan catatan "menunggu merge".
import fs from 'node:fs';
import path from 'node:path';
import { readFm } from './topics.mjs';
import { runGit, writeAtomic } from './lib.mjs';

const git = (cwd, args) => { const r = runGit(cwd, args); return r.status === 0 ? r.stdout.trim() : null; };

const commitOf = (dir, ref) => git(dir, ['rev-parse', '-q', '--verify', '--end-of-options', `${ref}^{commit}`]);

// Baseline = branch yang di-deploy. Urutan: patokan service di config (`knowledge_check.baseline.<svc>`, remote dulu),
// lalu origin/HEAD, lalu production, main, master. Hasil memuat ref, SHA, dan alasan pemilihan.
export function baselineInfo(dir, preferred) {
  if (preferred) {
    for (const ref of preferred.startsWith('origin/') ? [preferred] : [`origin/${preferred}`, preferred]) {
      const sha = commitOf(dir, ref);
      if (sha) return { ref, sha, reason: 'config' };
    }
  }
  const missing = preferred ? `config ${preferred} tidak ada; ` : '';
  const head = git(dir, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD']);
  const headSha = head && commitOf(dir, head);
  if (headSha) return { ref: head.replace(/^refs\/remotes\//, ''), sha: headSha, reason: `${missing}origin/HEAD` };
  for (const ref of ['origin/production', 'origin/main', 'origin/master', 'production', 'main', 'master']) {
    const sha = commitOf(dir, ref);
    if (sha) return { ref, sha, reason: `${missing}cadangan` };
  }
  return null;
}
export const baselineRef = (dir, preferred) => baselineInfo(dir, preferred)?.ref || null;
export const preferredBaseline = (cfg, svc) => cfg.knowledge_check?.baseline?.[svc] || '';

export const summaryPath = (root, svc) => path.join(root, 'docs', 'knowledge', svc, 'summary.md');

// Cakupan dokumen saja. Kepatuhan terhadap pola perlu dibuktikan saat review.
function hasPatterns(root, svc) {
  if (!svc || svc === '.' || svc === '..' || /[\\/]/.test(svc)) return false;
  let dir = root;
  try {
    for (const name of ['docs', 'knowledge', svc]) {
      dir = path.join(dir, name);
      if (!fs.lstatSync(dir).isDirectory()) return false;
    }
    const file = path.join(dir, 'patterns.md');
    if (!fs.lstatSync(file).isFile()) return false;
    const text = fs.readFileSync(file, 'utf8').trim();
    return text.replace(/^---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$)/, '').trim().length > 0;
  } catch {
    return false;
  }
}

export function patternCoverage(root, cfg) {
  const services = [...new Set(cfg.services)];
  const missing = services.filter((svc) => !hasPatterns(root, svc));
  return { total: services.length, available: services.length - missing.length, missing };
}

// Baris di "## Menunggu merge": - <tanggal> · <topik> · <branch>@<sha> · <ringkas>
const PENDING = /^-\s*(\d{4}-\d{2}-\d{2})\s*·\s*([^·]+?)\s*·\s*([^@\s·]+)@([0-9a-f]{7,40})\s*·\s*(.+)$/i;
export function pendingEntries(text) {
  const m = /^##\s+Menunggu merge\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(text || '');
  if (!m) return [];
  return m[1].split(/\r?\n/).map((l) => PENDING.exec(l.trim())).filter(Boolean).map((x) => ({ date: x[1], topic: x[2], branch: x[3], sha: x[4], note: x[5] }));
}

export function serviceStatus(root, cfg, svc) {
  const dir = path.join(root, cfg.services_dir, svc);
  const f = summaryPath(root, svc);
  const row = { svc, state: 'belum ada', behind: null, updated: null, base: null, baseSha: null, baseReason: null, pending: [] };
  const info = fs.existsSync(path.join(dir, '.git')) ? baselineInfo(dir, preferredBaseline(cfg, svc)) : null;
  if (info) Object.assign(row, { base: info.ref, baseSha: info.sha, baseReason: info.reason });
  let text = null; try { text = fs.readFileSync(f, 'utf8'); } catch { return row; }
  const fm = readFm(text);
  row.updated = fm.updated || null;
  if (row.base && fm.source_commit) {
    const n = git(dir, ['rev-list', '--count', `${fm.source_commit}..${row.base}`]);
    row.behind = n === null ? null : Number(n);
  }
  row.pending = pendingEntries(text).map((p) => ({ ...p, merged: !!row.base && runGit(dir, ['merge-base', '--is-ancestor', p.sha, row.base]).status === 0 }));
  const limit = Number(cfg.knowledge_check?.stale_commits) || 30;
  row.state = row.behind === null ? 'ada (umur tidak terbaca)' : row.behind > limit ? `usang (${row.behind} commit)` : 'segar';
  return row;
}

// Hasil terakhir disimpan untuk status line, yang tidak boleh menjalankan git di tiap refresh.
export function cacheState(row) {
  if (row.state === 'belum ada') return 'belum';
  if (row.state === 'segar') return 'ok';
  return row.state.startsWith('usang') ? 'usang' : 'unknown';
}

export function writeCache(root, rows, { partial = false } = {}) {
  try {
    const f = path.join(root, '.claude', 'state', 'knowledge.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const updates = Object.fromEntries(rows.map((r) => [r.svc, cacheState(r)]));
    writeAtomic(f, JSON.stringify(partial ? { ...readCache(root), ...updates } : updates));
  } catch { /* cache saja */ }
}
export function readCache(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, '.claude', 'state', 'knowledge.json'), 'utf8')); } catch { return {}; }
}
