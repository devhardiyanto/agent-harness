// Opini kedua dari Antigravity CLI (agy) untuk review dan audit (T-11).
// agy di headless menyetujui sendiri edit di folder kerjanya, jadi ia tidak pernah dijalankan di repo:
// berkas yang perlu dinilai disalin ke folder sementara di luar root, lalu hasilnya hanya dibaca.
// Perintah shell dan tulis di luar folder kerja ditolak agy sendiri di headless (denied_actions).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { SECRET_FILE, posix, today } from './lib.mjs';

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

const git = (dir, args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const skip = (rel) => SECRET_FILE.test(posix(rel).replace(/^.*\//, '')) || /(^|\/)\.secrets\//.test(posix(rel)) || /(^|\/)\.git\//.test(posix(rel));

// Diff (commit sejak base + perubahan belum di-commit) dan isi berkas yang berubah, tanpa berkas rahasia.
export function collect(root, cfg, svc, base = 'main', { maxKb = 400 } = {}) {
  const dir = cfg.layout === 'single' && !svc ? root : path.join(root, cfg.services_dir, svc);
  if (!fs.existsSync(dir)) return { ok: false, reason: `service ${svc} tidak ada di ${posix(path.relative(root, dir))}` };
  const committed = git(dir, ['diff', `${base}...HEAD`]);
  if (committed.status !== 0) return { ok: false, reason: `git diff ${base}...HEAD gagal di ${svc}: ${(committed.stderr || '').trim().split('\n')[0]}` };
  const work = git(dir, ['diff', 'HEAD']);
  const names = [...new Set([
    ...git(dir, ['diff', '--name-only', `${base}...HEAD`]).stdout.split('\n'),
    ...git(dir, ['diff', '--name-only', 'HEAD']).stdout.split('\n'),
  ].map((s) => s.trim()).filter(Boolean))];
  const files = []; const skipped = []; let size = 0;
  for (const rel of names) {
    if (skip(rel)) { skipped.push(`${rel} (rahasia)`); continue; }
    const abs = path.join(dir, rel);
    let text; try { text = fs.readFileSync(abs, 'utf8'); } catch { continue; } // berkas yang dihapus
    if (size + text.length > maxKb * 1024) { skipped.push(`${rel} (batas ${maxKb} KB)`); continue; }
    size += text.length; files.push({ rel, text });
  }
  const diff = [committed.stdout, work.stdout].filter(Boolean).join('\n');
  if (!diff.trim()) return { ok: false, reason: `tidak ada perubahan di ${svc} terhadap ${base}` };
  return { ok: true, dir, diff: redactDiff(diff), files, skipped };
}

// Hunk berkas rahasia dibuang dari diff.
function redactDiff(diff) {
  return diff.split(/(?=^diff --git )/m).filter((part) => { const m = /^diff --git a\/(\S+)/.exec(part); return !m || !skip(m[1]); }).join('');
}

export function snapshot(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[posix(path.relative(dir, p))] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex'); } };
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

// Model per mode: audit memakai model_audit bila diisi, selain itu model. Kosong = bawaan agy.
export const modelFor = (cfg, mode = 'review') => { const so = cfg.second_opinion || {}; return String((mode === 'audit' && so.model_audit) || so.model || ''); };

// Cocokkan model di config dengan keluaran `agy models`. Claude lewat agy = opini kedua tidak beragam.
export function checkModels(cfg, listText) {
  const known = new Set(String(listText || '').split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
  const so = cfg.second_opinion || {}; const out = [];
  for (const k of ['model', 'model_audit']) {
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
    '--print-timeout', `${Number(so.timeout_s) || 600}s`, '--output-format', 'json', '--json-schema', schemaFile, '--disable-slash-commands',
    ...(model ? ['--model', model] : []), '-p', text,
  ];
}

// Temuan dari field response: JSON utuh, blok ```json, atau objek pertama di teks.
export function parseFindings(response) {
  const tries = [response, (/```(?:json)?\s*([\s\S]*?)```/.exec(response || '') || [])[1], (/\{[\s\S]*\}/.exec(response || '') || [])[0]];
  for (const t of tries) { try { const j = JSON.parse(t); if (j && Array.isArray(j.temuan)) return j.temuan; } catch { /* coba bentuk berikutnya */ } }
  return null;
}

// bin .js/.mjs dijalankan lewat node (agy tiruan di test; di Windows skrip ber-shebang tidak bisa dieksekusi langsung).
export function review(root, cfg, { topic, svc, base = 'main', mode = 'review', bin = process.env.HARNESS_AGY_BIN || 'agy', spawn = spawnSync } = {}) {
  const c = collect(root, cfg, svc, base, { maxKb: Number(cfg.second_opinion?.max_kb) || 400 });
  if (!c.ok) return c;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agy-'));
  const ws = path.join(tmp, 'ws');
  try {
    fs.mkdirSync(ws);
    fs.writeFileSync(path.join(ws, 'diff.patch'), c.diff);
    let topicMd = ''; try { topicMd = fs.readFileSync(path.join(topic.dir, 'topic.md'), 'utf8'); } catch { /* topik tanpa topic.md */ }
    fs.writeFileSync(path.join(ws, 'topic.md'), topicMd);
    for (const f of c.files) { const p = path.join(ws, 'kode', f.rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.text); }
    const schemaFile = path.join(tmp, 'schema.json');
    fs.writeFileSync(schemaFile, JSON.stringify(SCHEMA));
    const before = snapshot(ws);
    const argv = args(cfg, schemaFile, prompt(svc, c.files, mode), mode);
    const [exe, argv2] = /\.[cm]?js$/.test(bin) ? [process.execPath, [bin, ...argv]] : [bin, argv];
    const r = spawn(exe, argv2, { cwd: ws, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: ((Number(cfg.second_opinion?.timeout_s) || 600) + 60) * 1000 });
    if (r.error) return { ok: false, reason: r.error.code === 'ENOENT' ? `${bin} tidak ditemukan di PATH` : `${bin} gagal: ${r.error.message}` };
    let out = null; try { out = JSON.parse(String(r.stdout || '').trim().split('\n').filter((l) => l.startsWith('{')).pop()); } catch { /* bukan JSON */ }
    const after = snapshot(ws);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]);
    const denied = (out && out.denied_actions) || [];
    const temuan = out ? parseFindings(out.response) : null;
    const status = !out ? 'gagal' : temuan === null || denied.length ? 'tidak tuntas' : 'tuntas';
    const rec = {
      tanggal: today(), service: svc, base, mode, model: modelFor(cfg, mode) || 'bawaan agy', status, temuan: temuan || [],
      ditolak_agy: denied.map((d) => d.action), mencoba_menulis: changed, dilewati: c.skipped,
      ...(status !== 'tuntas' ? { keluaran: String((out && out.response) || r.stdout || r.stderr || '').slice(0, 2000) } : {}),
    };
    const file = path.join(topic.dir, `agy-${mode}-${svc}.json`);
    fs.writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
    return { ok: true, rec, file };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
