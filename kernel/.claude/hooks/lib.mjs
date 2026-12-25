// Harness 2.x: pustaka bersama hook dan CLI. Tanpa dependency; Node >= 22.
import { readConfig } from './config-check.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CONFIG = {
  harness_version: '2.16.0',
  project: '',
  root_branch: 'main',
  layout: 'multi-repo', // 'multi-repo' (services_dir berisi repo git) | 'single'
  services_dir: 'source-code',
  services: [],
  protected_branches: ['main', 'master', 'develop', 'production', 'staging', 'release/*'],
  deny_commands: [
    'npm\\s+publish', 'terraform\\s+(apply|destroy)', 'kubectl\\s+(delete|drain)', 'docker\\s+push',
    '\\bDROP\\s+(TABLE|DATABASE|SCHEMA)\\b', '\\bTRUNCATE\\s+TABLE\\b', 'gh\\s+repo\\s+delete', 'gh\\s+pr\\s+merge',
  ],
  // Root memakai akun gh aktif; services = pengecualian per service.
  git: { host: 'github.com', default_account: null, services: {} },
  remap: { legacy_months: 2 },
  tui: { statusline: true, theme: 'kapsul', max_width: 120, background: 'dark' }, // theme: kapsul | tenang | kontras | mono; background: dark | light
  metrics: { enabled: true, auto_import: true, retention_days: 90, service_agents: {}, path_agents: {} },
  qa: { services: {} }, // {"<svc>": {"url": "http://localhost:8000", "write": true}}; write = boleh diubah QA; start/accounts/login_ref opsional (T-14)
  knowledge_check: { stale_commits: 30, baseline: {} }, // baseline: {"<svc>": "production"} = branch deploy per service
  learn: { memory_chars: 3000, user_chars: 1500, skill_unused_days: 60, fact_unused_days: 120 },
  update: { autoPush: false },
  antislop: { mode: 'during' },
  // Opini kedua dari Antigravity CLI (T-11). Mati bawaan: kode yang dinilai dikirim ke Google.
  second_opinion: { agy: false, timeout_s: 600, model: '', model_audit: '', model_task: '', max_kb: 400 }, // model: nama dari `agy models` (effort ikut nama, mis. gemini-4-neon-high)
};

const NESTED = ['git', 'remap', 'tui', 'update', 'metrics', 'knowledge_check', 'learn', 'antislop', 'second_opinion', 'qa'];

// True bila modul dijalankan sebagai skrip. Gagal membandingkan = anggap skrip (gerbang tetap berlaku).
export function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try { const real = fs.realpathSync.native || fs.realpathSync; return real(fileURLToPath(metaUrl)) === real(argv1); } catch { return true; }
}

// Pemanggil menentukan sendiri apakah status gagal perlu menghentikan proses.
export function runGit(cwd, args, { env, maxBuffer, windowsHide = false } = {}) {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd, env, windowsHide, encoding: 'utf8', ...(maxBuffer === undefined ? {} : { maxBuffer }) });
  return { status, stdout, stderr };
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function projectRoot(payload = {}) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
}

export function loadConfig(root, user) {
  let configError = false;
  if (user === undefined) {
    try { user = readConfig(root); }
    catch { user = {}; configError = true; }
  }
  const cfg = { ...DEFAULT_CONFIG, ...user };
  if (configError) cfg.configError = true;
  else delete cfg.configError; // Penanda internal, bukan opsi pengguna.
  for (const k of NESTED) cfg[k] = { ...DEFAULT_CONFIG[k], ...(user[k] || {}) };
  if (!Array.isArray(cfg.services)) cfg.services = [];
  if (!Array.isArray(cfg.protected_branches)) cfg.protected_branches = DEFAULT_CONFIG.protected_branches;
  // Larangan bawaan selalu ikut (termasuk yang baru di versi berikutnya); daftar user menambah, tidak mengganti.
  cfg.deny_commands = [...new Set([...DEFAULT_CONFIG.deny_commands, ...(Array.isArray(user.deny_commands) ? user.deny_commands : [])])];
  return cfg;
}

export async function readStdinJson() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  try { return JSON.parse(raw); } catch { return null; }
}

export const posix = (p) => String(p).replace(/\\/g, '/');

export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { i++; if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export const SECRET_FILE = /(^|\/)(\.env(\.(?![^/]*(example|sample|template)$)[^/]*)?|[^/]*\.pem|[^/]*\.p12|[^/]*\.pfx|id_(rsa|ed25519|ecdsa)|credentials(\.json)?|\.npmrc|\.netrc)$/;

// Tulis lewat berkas sementara lalu rename: pembaca tidak pernah melihat berkas setengah jadi.
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  try { fs.renameSync(tmp, file); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* abaikan */ } throw e; }
}

export function deny(reason) {
  process.stderr.write(`[harness] DIBLOKIR: ${reason}\n`);
  process.exit(2);
}

// Slug pendek dari judul: huruf kecil, tanda hubung, tanpa kata pengisi, maks 48 karakter.
const FILLER = new Set(['tolong', 'oke', 'ok', 'aku', 'ingin', 'kamu', 'yang', 'dan', 'di', 'ke', 'untuk', 'dong', 'ya', 'nya', 'ini', 'itu', 'mau', 'bisa', 'please', 'the', 'a']);
export function slugify(s) {
  const title = String(s || '');
  const words = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w && !FILLER.has(w));
  let out = '';
  for (const w of words) { const next = out ? `${out}-${w}` : w; if (next.length > 48) break; out = next; }
  return out || `topik-${createHash('sha1').update(title).digest('hex').slice(0, 6)}`;
}

export const today = (d = new Date()) => {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
