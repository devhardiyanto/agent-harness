// Satu folder per topik: docs/topics/YYYY-MM-DD/<slug>/{topic.md, plan.md, summary.md, lampiran/}. Status di frontmatter topic.md.
import fs from 'node:fs';
import path from 'node:path';
import { TOPICS_DIR } from './topic-session.mjs';
import { table } from './format.mjs';
import { slugify, today, writeAtomic } from './lib.mjs';

export { TOPICS_DIR, sessionTopic, skillUsagePath } from './topic-session.mjs';
const DONE_1X = new Set(['closed', 'promoted', 'merged', 'done']);
const DATE_DIR = /^\d{4}-\d{2}-\d{2}$/;

export function readFm(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '');
  const fm = {};
  if (m) for (const l of m[1].split(/\r?\n/)) { const kv = /^([\w-]+):\s*(.*)$/.exec(l); if (kv) fm[kv[1]] = kv[2].trim(); }
  return fm;
}
export function setFm(text, key, value) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const eol = text.match(/\r?\n/)?.[0] || '\n';
  if (!m) return ['---', `${key}: ${value}`, '---', text].join(eol);
  const lines = m[1].split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i >= 0) lines[i] = `${key}: ${value}`; else lines.push(`${key}: ${value}`);
  return ['---', ...lines, '---'].join(eol) + text.slice(m[0].length);
}

export function listTopics(root) {
  const base = path.join(root, TOPICS_DIR);
  const out = [];
  let days = [];
  try { days = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && DATE_DIR.test(d.name)).map((d) => d.name); } catch { return out; }
  for (const day of days) {
    let subs = [];
    try { subs = fs.readdirSync(path.join(base, day), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const s of subs) {
      const dir = path.join(base, day, s.name);
      const f = path.join(dir, 'topic.md');
      let text = ''; let mtime = 0;
      try { text = fs.readFileSync(f, 'utf8'); mtime = fs.statSync(f).mtimeMs; } catch { /* folder tanpa topic.md */ }
      const fm = readFm(text);
      const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || s.name;
      // Status 1.x selesai (promoted, merged, done) dihitung ditutup, juga bila hanya tercatat di summary.md.
      // Tanpa status sama sekali = hasil impor remap, bukan topik terbuka.
      let st = fm.status;
      if (!st) { try { st = readFm(fs.readFileSync(path.join(dir, 'summary.md'), 'utf8')).status; } catch { /* tanpa summary */ } }
      const status = DONE_1X.has(st) ? 'closed' : st === 'open' || st === 'closed' ? st : fm.status || 'impor';
      out.push({ date: day, closed: fm.closed || '', slug: s.name, id: `${day}/${s.name}`, dir, rel: `${TOPICS_DIR}/${day}/${s.name}`, status, ref: fm.ref || '', title, mtime });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? 1 : -1));
}

// Topik 2.x terbuka yang topic.md dan plan.md-nya tidak diubah > days hari.
export function staleTopics(root, days = 7, now = Date.now()) {
  const mt = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  return listTopics(root).filter((t) => t.status === 'open' && now - Math.max(t.mtime, mt(path.join(t.dir, 'plan.md'))) > days * 864e5);
}

// Folder topik tanpa berkas berisi (kosong, hanya dotfile, atau subfolder kosong) = sampah.
function hasFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).some((e) =>
      !e.name.startsWith('.') && (e.isFile() || (e.isDirectory() && hasFiles(path.join(dir, e.name)))));
  } catch { return false; }
}
export function junkTopics(root) {
  return listTopics(root).filter((t) => !hasFiles(t.dir));
}
// Topik berisi tapi bernama dari path (c-users-…-appdata-…) atau "tanpa-nama": perlu ganti nama, bukan dihapus.
export function misnamedTopics(root) {
  return listTopics(root).filter((t) => hasFiles(t.dir) && (t.slug === 'tanpa-nama' || /^[a-z]-users-|-appdata-/.test(t.slug)));
}

// Topik aktif = topik terbuka yang topic.md-nya paling baru diubah.
export function activeTopic(root) {
  return listTopics(root).filter((t) => t.status === 'open').sort((a, b) => b.mtime - a.mtime)[0] || null;
}

// Cari topik dari slug, potongan slug, atau "YYYY-MM-DD/slug".
export function findTopic(root, q, { exact = false } = {}) {
  const all = listTopics(root);
  const s = String(q || '').replace(/^docs\/topics\//, '').replace(/\/$/, '');
  if (!s) return null;
  const id = all.find((t) => t.id === s);
  if (id) return id;
  const matches = all.filter((t) => t.slug === s);
  if (matches.length || exact) return matches.length === 1 ? matches[0] : null;
  const partial = all.filter((t) => t.slug.includes(s));
  return partial.length === 1 ? partial[0] : null;
}

const TOPIC_MD = (title, ref, date) => `---
status: open
created: ${date}
ref: ${ref || ''}
---
# ${title}

## Tujuan
<!-- dari pesan pertama user: apa yang ingin dicapai di sesi ini -->

## Lingkup
- Dibahas:
- Di luar lingkup:

## Diskusi dan temuan
| nama | temuan | bukti (path:baris) | fakta/dugaan |
|---|---|---|---|
<!-- nama: kebab-case yang menjelaskan isi, mis. harga-paket-default; jangan huruf/angka -->

## Pendekatan
<!-- perubahan tidak trivial: 2–3 opsi, tiap opsi dengan trade-off; rekomendasi dan alasannya; opsi yang dipilih user. Kosongkan bila perubahan trivial. -->

## Keputusan
| nama | keputusan | tanggal |
|---|---|---|
<!-- nama: kebab-case yang menjelaskan isi, mis. harga-paket-default; jangan huruf/angka -->
`;
const PLAN_MD = (title) => `# Plan: ${title}

## Sekarang
<!-- ditimpa tiap ada perubahan, bukan ditambah; riwayat ada di Aksi dan bukti -->
- Dikerjakan:
- Terhalang:
- Menunggu user:

## Tugas
| nama | tugas | service | agent | status |
|---|---|---|---|---|
<!-- nama: kebab-case yang menjelaskan isi, mis. harga-paket-default; jangan huruf/angka -->

## Aksi dan bukti
<!-- per tugas: apa yang dikerjakan, perintah/test, hasil, PR -->
`;

export function newTopic(root, title, { ref = '', date = today() } = {}) {
  const slug = slugify(title);
  const dir = path.join(root, TOPICS_DIR, date, slug);
  const rel = `${TOPICS_DIR}/${date}/${slug}`;
  if (fs.existsSync(path.join(dir, 'topic.md'))) return { created: false, rel, dir, slug };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'topic.md'), TOPIC_MD(String(title).trim() || slug, ref, date));
  fs.writeFileSync(path.join(dir, 'plan.md'), PLAN_MD(String(title).trim() || slug));
  return { created: true, rel, dir, slug };
}

// summary.md ditulis agent (skill topic) sebelum ini dipanggil.
export function closeTopic(root, q, { date = today() } = {}) {
  const t = findTopic(root, q);
  if (!t) return { ok: false, reason: `topik "${q}" tidak ditemukan atau ambigu` };
  const f = path.join(t.dir, 'topic.md');
  let text = ''; try { text = fs.readFileSync(f, 'utf8'); } catch { text = `# ${t.title}\n`; }
  text = setFm(setFm(text, 'status', 'closed'), 'closed', date);
  writeAtomic(f, text);
  const idx = path.join(root, 'docs', 'memory', 'INDEX.md');
  fs.mkdirSync(path.dirname(idx), { recursive: true });
  let cur = ''; try { cur = fs.readFileSync(idx, 'utf8'); } catch { cur = '# Indeks topik selesai\n\n| ditutup | topik | judul |\n|---|---|---|\n'; }
  cur = cur.split('\n').filter((line) => line.split('|')[2]?.trim() !== t.rel).join('\n');
  writeAtomic(idx, `${cur.replace(/\n*$/, '\n')}| ${date} | ${t.rel} | ${t.title.replace(/\|/g, '/')} |\n`);
  return { ok: true, topic: t, summary: fs.existsSync(path.join(t.dir, 'summary.md')) };
}

// Kolom "service" di tabel tugas plan.md.
export function planServices(dir) {
  let t = ''; try { t = fs.readFileSync(path.join(dir, 'plan.md'), 'utf8'); } catch { return []; }
  const lines = t.split(/\r?\n/).filter((l) => /^\|/.test(l));
  const head = lines.find((l) => /\|\s*service\s*\|/i.test(l));
  if (!head) return [];
  const idx = head.split('|').map((x) => x.trim().toLowerCase()).indexOf('service');
  const out = [];
  for (const l of lines.slice(lines.indexOf(head) + 1)) {
    const c = (l.split('|')[idx] || '').trim();
    if (!c || /^-+$/.test(c) || c === '-') continue;
    for (const v of c.split(/[,+/]/)) { const x = v.replace(/`/g, '').trim(); if (x && !out.includes(x)) out.push(x); }
  }
  return out;
}

// Skor: kata di slug/judul ×3, di isi ×1.
const STOP = new Set(['yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'mengenai', 'tentang', 'topik', 'lanjut', 'bagian', 'itu', 'ini', 'aja', 'ya', 'the', 'of']);
export function findTopics(root, query, { limit = 5 } = {}) {
  const words = String(query || '').toLowerCase().split(/[^a-z0-9_]+/).filter((w) => w.length > 1 && !STOP.has(w));
  if (!words.length) return [];
  const cands = listTopics(root).map((t) => ({ ...t, where: 'topics' }));
  const leg = path.join(root, 'docs', '_legacy');
  try {
    for (const d of fs.readdirSync(leg, { withFileTypes: true })) {
      if (!d.isDirectory() || !DATE_DIR.test(d.name)) continue;
      for (const s of fs.readdirSync(path.join(leg, d.name), { withFileTypes: true })) {
        if (!s.isDirectory()) continue;
        const id = `${d.name}/${s.name}`;
        cands.push({
          date: d.name, slug: s.name, id, dir: path.join(leg, d.name, s.name),
          rel: `docs/_legacy/${id}`, status: 'legacy', title: s.name, where: 'legacy',
        });
      }
    }
  } catch { /* belum ada legacy */ }
  const scored = cands.map((t) => {
    let body = '';
    for (const f of ['topic.md', 'summary.md', 'plan.md', 'session.md']) { try { body += fs.readFileSync(path.join(t.dir, f), 'utf8').toLowerCase().slice(0, 20000); } catch { /* tidak ada */ } }
    const head = `${t.slug} ${t.title}`.toLowerCase();
    let score = 0;
    for (const w of words) { if (head.includes(w)) score += 3; else if (body.includes(w)) score += 1; }
    return { ...t, score };
  }).filter((t) => t.score > 0);
  return scored.sort((a, b) => b.score - a.score || (a.id < b.id ? 1 : -1)).slice(0, limit);
}

// Topik closed dibuka lagi.
export function useTopic(root, q) {
  const t = findTopic(root, q);
  if (!t) return { ok: false, reason: `topik "${q}" tidak ada di docs/topics (atau ambigu). Cari: harness.mjs topic find <kata>` };
  if (t.status === 'closed') {
    const f = path.join(t.dir, 'topic.md');
    const text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : `# ${t.title}\n`;
    const open = setFm(text, 'status', 'open').replace(/^---\r?\n[\s\S]*?\r?\n---/, (fm) => fm.replace(/^closed:.*\r?\n/gm, ''));
    writeAtomic(f, open);
    const idx = path.join(root, 'docs/memory/INDEX.md');
    if (fs.existsSync(idx)) {
      const rows = fs.readFileSync(idx, 'utf8').split('\n');
      writeAtomic(idx, rows.filter((line) => line.split('|')[2]?.trim() !== t.rel).join('\n'));
    }
  }
  return { ok: true, topic: { ...t, status: t.status === 'closed' ? 'open' : t.status, closed: '' }, reopened: t.status === 'closed' };
}

// Hanya agy-review boleh mencari berdasarkan kata. Draf patch memerlukan ID atau slug unik.
export function resolveTopic(root, q, { fuzzy = false } = {}) {
  const topic = findTopic(root, q, { exact: true });
  if (topic || !fuzzy) return { topic };
  if (q.includes('/') || listTopics(root).filter((t) => t.slug === q).length > 1) {
    return { reason: 'topik tidak ditemukan atau ambigu; pilih tanggal/slug dari topic find' };
  }
  const candidates = findTopics(root, q);
  const [first, second] = candidates;
  if (!first || second?.score === first.score) {
    const rows = candidates.map((t) => [t.score, `${t.rel}/`, t.status, t.title]);
    return { reason: `${first ? 'topik ambigu; pilih tanggal/slug yang tepat' : 'tidak ada topik yang cocok'}: ${q}\n${table(['skor', 'lokasi', 'status', 'judul'], rows)}` };
  }
  return { topic: first };
}
