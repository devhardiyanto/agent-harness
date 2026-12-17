// Opini kedua dari Antigravity CLI (agy) untuk review dan audit (T-11).
// agy di headless menyetujui sendiri edit di folder kerjanya, jadi ia tidak pernah dijalankan di repo:
// berkas yang perlu dinilai disalin ke folder sementara di luar root, lalu hasilnya hanya dibaca.
// Perintah shell dan tulis di luar folder kerja ditolak agy sendiri di headless (denied_actions).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runGit, SECRET_FILE, globToRegex, posix, today, writeAtomic } from './lib.mjs';

export const SCHEMA = {
  type: 'object',
  required: ['temuan'],
  properties: {
    temuan: {
      type: 'array',
      items: {
        type: 'object',
        required: ['severity', 'lokasi', 'temuan'],
        properties: {
          severity: { type: 'string', enum: ['BLOCKER', 'MAJOR', 'MINOR'] },
          lokasi: { type: 'string' },
          temuan: { type: 'string' },
          saran: { type: 'string' },
        },
      },
    },
  },
};

const git = (dir, args) => runGit(dir, args, { maxBuffer: 64 * 1024 * 1024 });
const skip = (rel) => SECRET_FILE.test(rel.toLowerCase()) || /(^|\/)(\.secrets|\.git)(\/|$)/i.test(rel);
const secretPatterns = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[\w-]{20,}/i,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/i,
  /\bAIza[\w-]{35}\b/i,
  /\b(?:password|passwd|[\w-]*(?:api[_-]?key|token|secret))[ \t]*[:=][ \t]*["'][^"'\r\n]{8,}["']/i,
];
export const inside = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
};

export function regularFile(dir, rel) {
  const file = path.resolve(dir, rel);
  if (!inside(dir, file)) throw new Error('path di luar repo');
  let cursor = dir;
  for (const part of rel.split('/')) {
    cursor = path.join(cursor, part);
    const stat = fs.lstatSync(cursor, { throwIfNoEntry: false });
    if (!stat) return null; // file yang dihapus
    if (stat.isSymbolicLink()) throw new Error('symlink');
    if (cursor === file && !stat.isFile()) throw new Error('bukan file biasa');
  }
  return file;
}

export function serviceScope(root, cfg, svc) {
  const single = cfg.layout === 'single';
  if ((!svc && !single) || (svc && !/^[\w.-]+$/.test(svc)) || svc === '.' || svc === '..') {
    return { ok: false, reason: 'nama service tidak valid' };
  }
  const policy = cfg.second_opinion?.allow_paths;
  const rules = policy?.[svc || ''];
  if (policy !== undefined && (!Object.hasOwn(policy || {}, svc || '') || !Array.isArray(rules) || !rules.every((rule) => typeof rule === 'string' && rule))) {
    return { ok: false, reason: 'service tidak diizinkan oleh second_opinion.allow_paths' };
  }
  const allowed = rules?.map(globToRegex);
  let dir;
  try {
    const rootDir = fs.realpathSync(root);
    dir = single ? rootDir : fs.realpathSync(path.join(rootDir, cfg.services_dir, svc));
    if (!inside(rootDir, dir)) throw new Error();
  } catch {
    return { ok: false, reason: 'repo service tidak ditemukan di dalam root' };
  }
  return {
    ok: true, dir,
    permits: (rel) => !skip(rel) && (!allowed || allowed.some((rule) => rule.test(rel))),
  };
}

export const sensitiveText = (text) => text.includes('\0') || secretPatterns.some((pattern) => pattern.test(text));

// NUL dan pathspec literal menjaga nama file Git tetap utuh, termasuk spasi.
export function collect(root, cfg, svc, base, { maxKb = 400 } = {}) {
  const scope = serviceScope(root, cfg, svc);
  if (!scope.ok) return scope;
  const { dir, permits } = scope;
  const preferred = cfg.knowledge_check?.baseline?.[svc];
  const requested = base ?? preferred ?? 'main';
  const refs = requested.startsWith('origin/') ? [requested] : preferred && base == null ? [`origin/${requested}`, requested] : [requested, `origin/${requested}`];
  if (base == null) {
    const remote = git(dir, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
    if (remote.status === 0) refs.push(remote.stdout.trim());
  }
  let resolved;
  let commit;
  const attempted = [];
  for (const candidate of new Set(refs)) {
    attempted.push(candidate);
    const ref = git(dir, ['rev-parse', '--verify', '--end-of-options', `${candidate}^{commit}`]);
    if (ref.status !== 0) continue;
    resolved = candidate;
    commit = ref.stdout.trim();
    break;
  }
  if (!commit) return { ok: false, reason: `base bukan referensi commit yang valid; dicoba: ${attempted.join(', ')}` };
  const ranges = [`${commit}...HEAD`, 'HEAD'];
  const diffArgs = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames'];
  const names = new Set();
  for (const range of ranges) {
    const listed = git(dir, [...diffArgs, '--name-only', '-z', range, '--']);
    if (listed.status !== 0) return { ok: false, reason: 'gagal membaca daftar perubahan Git' };
    for (const name of listed.stdout.split('\0').filter(Boolean)) names.add(name);
  }
  const limit = Number.isFinite(maxKb) && maxKb > 0 ? maxKb * 1024 : 400 * 1024;
  const files = []; const skipped = []; const patches = [];
  let size = 0;
  for (const rel of names) {
    if (!permits(rel)) { skipped.push(`${rel} (rahasia atau kebijakan)`); continue; }
    let file; let text = '';
    try {
      file = regularFile(dir, rel);
      if (file && fs.statSync(file).size > limit - size) { skipped.push(`${rel} (batas data)`); continue; }
      if (file) text = fs.readFileSync(file, 'utf8');
    } catch {
      skipped.push(`${rel} (file tidak dapat disalin dengan aman)`);
      continue;
    }
    const parts = ranges.map((range) => git(dir, [...diffArgs, range, '--', rel]));
    if (parts.some((part) => part.status !== 0)) return { ok: false, reason: 'gagal membaca diff Git' };
    const diff = parts.map((part) => part.stdout).filter(Boolean).join('\n');
    if (sensitiveText(text) || /^(?:Binary files |GIT binary patch|(?:old mode|new mode|new file mode|deleted file mode) (?:120000|160000)$|index .* (?:120000|160000)$)/m.test(diff)
        || sensitiveText(diff)) {
      skipped.push(`${rel} (nonteks atau data sensitif)`);
      continue;
    }
    const bytes = Buffer.byteLength(text) + Buffer.byteLength(diff);
    if (size + bytes > limit) { skipped.push(`${rel} (batas data)`); continue; }
    size += bytes;
    if (file) files.push({ rel, text });
    if (diff) patches.push(diff);
  }
  if (!patches.length) return { ok: false, reason: 'tidak ada perubahan yang bisa dikirim sesuai kebijakan review' };
  return { ok: true, dir, base: resolved, diff: patches.join('\n'), files, skipped, remaining: limit - size };
}

export function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[posix(path.relative(dir, p))] = e.isFile() ? crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex') : e.isSymbolicLink() ? `symlink:${fs.readlinkSync(p)}` : 'nonregular';
    }
  };
  walk(dir);
  return out;
}

export function prompt(svc, files, mode) {
  const list = files.map((f) => `kode/${f.rel}`).join(', ') || '-';
  const fokus = mode === 'audit'
    ? 'Cari akar masalah dari gejala di topic.md: bug logika, kondisi balapan, data tak tervalidasi, konfigurasi.'
    : 'Nilai perubahan terhadap tujuan di topic.md: bug logika, keamanan (input, otorisasi, secret, injeksi), kompatibilitas kontrak API/event/tabel, edge case.';
  return [
    `Kamu reviewer kedua untuk service ${svc}. Folder kerja ini SALINAN yang hanya untuk dibaca.`,
    `Berkas: topic.md (tujuan), diff.patch (perubahan), dan isi berkas sesudah perubahan: ${list}.`,
    'Jangan menulis atau mengubah berkas apa pun dan jangan menjalankan perintah shell; semua yang dibutuhkan ada di berkas yang disebut.',
    fokus,
    'Lokasi ditulis path:baris relatif ke repo service (tanpa awalan kode/). Hanya temuan yang bisa ditunjuk di kode; tanpa pujian.',
    'Jawab hanya JSON: {"temuan":[{"severity":"BLOCKER|MAJOR|MINOR","lokasi":"path:baris","temuan":"...","saran":"..."}]}. Tanpa temuan: {"temuan":[]}.',
  ].join('\n');
}

// Model mode khusus jatuh ke model umum, lalu bawaan CLI.
export function modelFor(cfg, mode = 'review') {
  const so = cfg.second_opinion || {};
  const model = mode === 'task' ? so.model_task : mode === 'audit' ? so.model_audit : so.model;
  return String(model || so.model || '');
}

// Cocokkan model di config dengan keluaran `agy models`. Claude lewat agy = opini kedua tidak beragam.
export function checkModels(cfg, listText) {
  const known = new Set(String(listText || '').split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
  const so = cfg.second_opinion || {}; const out = [];
  for (const k of ['model', 'model_audit', 'model_task']) {
    const m = String(so[k] || ''); if (!m) continue;
    if (known.size && !known.has(m)) out.push(`${k} "${m}" tidak ada di agy models`);
    if (/^claude-/i.test(m)) out.push(`${k} "${m}" adalah Claude: opini kedua jadi tidak beragam (lucia-rv/iris-au sudah Claude); pilih model Gemini`);
  }
  return out;
}

export function args(cfg, schemaFile, text, mode = 'review') {
  const so = cfg.second_opinion || {};
  const model = modelFor(cfg, mode);
  return [
    '--print-timeout', `${Number(so.timeout_s) || 600}s`, '--output-format', 'json',
    ...(schemaFile ? ['--json-schema', schemaFile] : []), '--disable-slash-commands',
    ...(model ? ['--model', model] : []), '-p', text,
  ];
}

function normalizeFindings(items) {
  if (!Array.isArray(items)) return null;
  const severity = SCHEMA.properties.temuan.items.properties.severity.enum;
  const normalized = [];
  for (const item of items) {
    if (!severity.includes(item?.severity) || typeof item.lokasi !== 'string'
      || typeof item.temuan !== 'string' || !item.temuan.trim()
      || (item.saran !== undefined && typeof item.saran !== 'string')) return null;
    normalized.push(item.lokasi.trim() ? item : { ...item, lokasi: '(umum)' });
  }
  return normalized;
}

// Temuan dari field response: JSON utuh, blok ```json, atau objek pertama di teks.
export function parseFindings(response) {
  const tries = [response, (/```(?:json)?\s*([\s\S]*?)```/.exec(response || '') || [])[1], (/\{[\s\S]*\}/.exec(response || '') || [])[0]];
  for (const t of tries) {
    if (!t) continue;
    try {
      const items = normalizeFindings(JSON.parse(t)?.temuan);
      if (items) return items;
    } catch { /* coba bentuk berikutnya */ }
  }
  return null;
}

export function readOutput(stdout) {
  const text = String(stdout || '').trim();
  try { return JSON.parse(text); } catch { /* CLI dapat mencetak baris tambahan */ }
  try { return JSON.parse(text.split('\n').filter((line) => line.startsWith('{')).pop()); } catch { return null; }
}

// bin .js/.mjs dipakai untuk CLI tiruan lintas platform.
export function runAgy(cfg, ws, argv, { bin = process.env.HARNESS_AGY_BIN || 'agy', spawn = spawnSync } = {}) {
  const [exe, argv2] = /\.[cm]?js$/.test(bin) ? [process.execPath, [bin, ...argv]] : [bin, argv];
  return spawn(exe, argv2, {
    cwd: ws, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    timeout: ((Number(cfg.second_opinion?.timeout_s) || 600) + 60) * 1000,
  });
}

export function review(root, cfg, { topic, svc, base, mode = 'review', bin = process.env.HARNESS_AGY_BIN || 'agy', spawn = spawnSync } = {}) {
  const c = collect(root, cfg, svc, base, { maxKb: Number(cfg.second_opinion?.max_kb) || 400 });
  if (!c.ok) return c;
  let topicMd = '';
  try {
    const file = regularFile(fs.realpathSync(root), posix(path.relative(root, path.join(topic.dir, 'topic.md'))));
    if (file && fs.statSync(file).size > c.remaining) return { ok: false, reason: 'topic.md melebihi batas data review' };
    if (file) topicMd = fs.readFileSync(file, 'utf8');
  } catch {
    return { ok: false, reason: 'topic.md tidak dapat disalin dengan aman' };
  }
  if (sensitiveText(topicMd)) return { ok: false, reason: 'topic.md mengandung data sensitif atau nonteks' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agy-'));
  const ws = path.join(tmp, 'ws');
  try {
    fs.mkdirSync(ws);
    fs.writeFileSync(path.join(ws, 'diff.patch'), c.diff);
    fs.writeFileSync(path.join(ws, 'topic.md'), topicMd);
    for (const f of c.files) { const p = path.join(ws, 'kode', f.rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.text); }
    const schemaFile = path.join(tmp, 'schema.json');
    fs.writeFileSync(schemaFile, JSON.stringify(SCHEMA));
    const before = snapshot(ws);
    const argv = args(cfg, schemaFile, prompt(svc, c.files, mode), mode);
    const r = runAgy(cfg, ws, argv, { bin, spawn });
    if (r.error) return { ok: false, reason: r.error.code === 'ENOENT' ? `${bin} tidak ditemukan di PATH` : `${bin} gagal: ${r.error.message}` };
    const out = readOutput(r.stdout);
    const after = snapshot(ws);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]);
    const denied = Array.isArray(out?.denied_actions) ? out.denied_actions : [];
    const failed = !out || r.status !== 0 || ['ERROR', 'FAILED', 'FAILURE'].includes(String(out.status).toUpperCase());
    let findings = null;
    if (!failed) {
      findings = out.structured_output == null
        ? parseFindings(out.response)
        : normalizeFindings(out.structured_output.temuan);
    }
    const temuan = findings?.map((item) => ({ ...item, lokasi: item.lokasi.replace(/^kode[\\/]/, '') })) ?? null;
    const status = failed ? 'gagal' : temuan === null || denied.length || changed.length ? 'tidak tuntas' : 'tuntas';
    const rec = {
      tanggal: today(), service: svc, base: c.base, mode, model: modelFor(cfg, mode) || 'bawaan agy', status, temuan: temuan || [],
      ditolak_agy: denied.map((d) => d?.action).filter(Boolean), mencoba_menulis: changed, dilewati: c.skipped,
      ...(status !== 'tuntas' ? { keluaran: String((out && out.response) || r.stdout || r.stderr || '').slice(0, 2000) } : {}),
    };
    const file = path.join(topic.dir, `agy-${mode}-${svc}.json`);
    writeAtomic(file, `${JSON.stringify(rec, null, 2)}\n`);
    return { ok: true, rec, file };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
