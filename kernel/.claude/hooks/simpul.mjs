// Memori berjaringan (2.4.0): satu fakta project per berkas di docs/memory/f/<slug>.md, saling bertaut.
// docs/memory/MEMORY.md tetap dimuat tiap sesi, tapi jadi working set: simpul terkuat yang muat di batas karakter,
// disusun `harness.mjs memori --bangun`. Sisanya dipanggil dengan `harness.mjs ingat <kata>`.
import fs from 'node:fs';
import path from 'node:path';
import { slugify, today, writeAtomic } from './lib.mjs';
import { charCount, entries, isLegacy, projectMdPath, threatReason } from './memory.mjs';
import { listTopics } from './topics.mjs';

export const FACT_DIR = 'docs/memory/f';
export const ARCHIVE_DIR = 'docs/memory/_arsip';
export const NODE_MAX = 1000;
export const NODE_TARGET = 400;
export const SUMMARY_TARGET = 100;
const SUMMARY_MAX = 160;

export const WS_HEADER = '# Memori project\n\nWorking set: simpul terkuat dari `docs/memory/f/`, disusun `node .claude/hooks/harness.mjs memori --bangun`. '
  + 'Jangan diedit langsung; tambah atau ubah simpulnya (aturan B-08). '
  + 'Isi lengkap dan fakta lain: `node .claude/hooks/harness.mjs ingat <kata>` atau baca `docs/memory/f/<slug>.md`.\n\n';

export const factDir = (root) => path.join(root, FACT_DIR);
export const isSplit = (root) => fs.existsSync(factDir(root));

const LINK = /\[\[([^\]\n]+)\]\]/g;

export function parseNode(text, slug) {
  const t = String(text || '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(t);
  const fm = {};
  if (m) for (const l of m[1].split('\n')) { const kv = /^([\w-]+):\s*(.*)$/.exec(l); if (kv) fm[kv[1]] = kv[2].trim(); }
  const body = m ? t.slice(m[0].length) : t;
  const links = [...new Set([...body.matchAll(LINK)].map((x) => x[1].trim()))];
  const isi = body.split('\n').filter((l) => !/^Terkait:/i.test(l.trim())).join('\n').trim();
  const tag = String(fm.tag || '').replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return { slug, tag, asal: fm.asal || '', kuat: Number(fm.kuat) || 1, dipakai: fm.dipakai || '', ringkas: fm.ringkas || '', isi, links };
}

const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

export function nodeText({ tag = [], asal = '', kuat = 1, dipakai = today(), ringkas = '', isi, links = [] }) {
  const summary = oneLine(ringkas);
  const related = links.length ? `\nTerkait: ${links.map((l) => `[[${l}]]`).join(', ')}\n` : '';
  return `---\ntag: [${tag.join(', ')}]\nasal: ${asal}\nkuat: ${kuat}\ndipakai: ${dipakai}\n`
    + `${summary ? `ringkas: ${summary}\n` : ''}---\n${isi.trim()}\n${related}`;
}

// Periksa berkas asli beserta metadata, termasuk perubahan di luar Edit/Write.
function nodeIssue(text) {
  if (charCount(text) > NODE_MAX) return `lebih dari ${NODE_MAX} karakter`;
  return threatReason(text);
}

export function listNodes(root, dir = FACT_DIR) {
  const base = memoryDir(root, dir);
  let entries; try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.md')).map(({ name }) => {
    const file = path.join(base, name);
    const text = fs.readFileSync(file, 'utf8');
    const slug = name.slice(0, -3);
    const issue = nodeIssue(text);
    return issue ? { slug, file, issue } : { ...parseNode(text, slug), file };
  });
}

// Kuat dulu, lalu yang paling baru dipakai; seri diurut nama supaya hasilnya stabil.
const rank = (a, b) => (b.kuat - a.kuat) || (a.dipakai < b.dipakai ? 1 : a.dipakai > b.dipakai ? -1 : 0) || (a.slug < b.slug ? -1 : 1);
function effectiveSummary({ ringkas, isi }) {
  const firstLine = isi.split(/\r?\n/, 1)[0];
  const sentenceEnd = firstLine.search(/\.\s/);
  const text = oneLine(ringkas?.trim() || (sentenceEnd === -1 ? firstLine : firstLine.slice(0, sentenceEnd + 1)));
  if (charCount(text) <= SUMMARY_MAX) return text;
  const end = SUMMARY_MAX - 1; // sisakan satu karakter untuk elipsis
  const prefix = text.slice(0, end);
  const words = text[end] === ' ' ? prefix : prefix.replace(/ \S*$/, '');
  // Satu kata yang lebih panjang dari batas tetap perlu dipotong secara aman.
  return `${(words || prefix).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

export function summaryStats(all) {
  const nodes = all.filter((n) => !n.issue);
  const missing = nodes.filter((n) => !n.ringkas);
  const long = nodes.filter((n) => charCount(n.isi) > NODE_TARGET);
  const longSummaries = nodes.filter((n) => charCount(n.ringkas) > SUMMARY_TARGET);
  return { missing, long, longSummaries, longWithoutSummary: long.filter((n) => !n.ringkas).length };
}

export function workingSet(root, cfg, nodes = listNodes(root)) {
  const limit = Number(cfg.learn?.memory_chars) || 3000;
  let text = WS_HEADER; const slugs = [];
  const issues = nodes.filter((n) => n.issue).map((n) => `${n.slug} (${n.issue})`);
  for (const n of nodes.filter((n) => !n.issue).sort(rank)) {
    const line = `- ${effectiveSummary(n)} [[${n.slug}]]\n`;
    // Ringkasan atau slug yang panjang bisa tidak muat, tetapi baris yang lebih pendek masih bisa mengisi sisa ruang.
    if (charCount(text + line) > limit) continue;
    text += line; slugs.push(n.slug);
  }
  return { text, slugs, issues, total: nodes.length, chars: charCount(text), limit };
}

export function build(root, cfg) {
  const ws = workingSet(root, cfg);
  writeAtomic(projectMdPath(root), ws.text);
  return ws;
}

function currentMemory(root) {
  try { return fs.readFileSync(projectMdPath(root), 'utf8'); } catch { return ''; }
}

export function inSync(root, cfg, ws = workingSet(root, cfg), cur = currentMemory(root)) {
  return cur.replace(/\r\n/g, '\n') === ws.text;
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Rencana pecah: tiap baris "- " di MEMORY.md jadi satu simpul. Tautan tidak ditebak (butuh pemahaman isi).
export function splitPlan(root, cfg) {
  const file = projectMdPath(root);
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return { ok: false, reason: 'docs/memory/MEMORY.md belum ada' }; }
  if (isSplit(root)) return { ok: false, reason: `memori sudah dipecah (${FACT_DIR}/ ada)` };
  if (isLegacy(text)) return { ok: false, reason: 'MEMORY.md masih format 1.x (§): jalankan memori --rapikan dulu (B-07)' };
  const list = entries(text);
  if (!list.length) return { ok: false, reason: 'MEMORY.md belum berisi fakta' };
  const topics = listTopics(root);
  const used = new Set(); const rows = [];
  const now = today();
  for (const isi of list) {
    const low = isi.toLowerCase();
    const date = isi.match(/\b\d{4}-\d{2}-\d{2}\b/g)?.find((d) => d <= now) || '';
    let slug = slugify(isi.replace(/\b20\d\d-\d\d-\d\d\b/g, '').replace(/[·•]/g, ' '));
    for (let i = 2; used.has(slug); i++) slug = `${slugify(isi).slice(0, 44)}-${i}`;
    used.add(slug);
    const tag = cfg.services.filter((s) => new RegExp(`(^|[^\\w-])${escRe(s.toLowerCase())}($|[^\\w-])`).test(low));
    const sameDay = date ? topics.filter((t) => t.date === date) : [];
    const asal = sameDay.length === 1 ? sameDay[0].id : date || 'MEMORY.md';
    const row = { slug, tag, asal, isi };
    const size = charCount(nodeText(row));
    if (size > NODE_MAX) return { ok: false, reason: `simpul ${slug} berukuran ${size} karakter termasuk metadata (maksimal ${NODE_MAX}). Pecah fakta di MEMORY.md sebelum mengulang.` };
    rows.push(row);
  }
  return { ok: true, file, text, rows };
}

export function splitApply(root, cfg, p) {
  const dir = memoryDir(root, FACT_DIR);
  const memory = path.dirname(dir);
  const original = projectMdPath(root);
  const bak = path.join(root, '.claude', 'state', 'MEMORY.md.bak');
  const lock = path.join(memory, '.split-in-progress');
  fs.mkdirSync(lock);
  let published = false;
  try {
    if (isSplit(root) || fs.readFileSync(original, 'utf8') !== p.text) throw new Error('memori berubah; buat rencana baru');
    const d = today();
    const stage = path.join(lock, 'facts');
    fs.mkdirSync(stage);
    for (const r of p.rows) {
      const content = nodeText({ ...r, kuat: 1, dipakai: d });
      if (charCount(content) > NODE_MAX) throw new Error(`simpul ${r.slug} melebihi ${NODE_MAX} karakter`);
      fs.writeFileSync(path.join(stage, `${r.slug}.md`), content);
    }
    writeAtomic(bak, p.text);
    fs.renameSync(stage, dir);
    published = true;
    return build(root, cfg);
  } catch (error) {
    if (published) fs.renameSync(dir, path.join(lock, 'facts'));
    throw error;
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

const STOP = new Set(['yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'pada', 'itu', 'ini', 'atau', 'dengan', 'the', 'of', 'a', 'to']);
const words = (q) => String(q || '').toLowerCase().split(/[^\p{L}\p{N}_-]+/u).filter((w) => w.length > 1 && !STOP.has(w));

// Panggil simpul: tag (3), nama (2), isi (1) per kata; lalu tetangga satu lompatan (tautan keluar dan masuk).
export function recall(root, query, { limit = 5 } = {}) {
  const ws = words(query);
  const nodes = listNodes(root).filter((n) => !n.issue);
  if (!ws.length) return { hits: [], neighbours: [], pointers: [] };
  const hits = nodes.map((n) => {
    const low = n.isi.toLowerCase();
    const score = ws.reduce((s, w) => s + (n.tag.includes(w) ? 3 : 0) + (n.slug.includes(w) ? 2 : 0) + (low.includes(w) ? 1 : 0), 0);
    return { ...n, score };
  }).filter((n) => n.score > 0).sort((a, b) => (b.score - a.score) || rank(a, b)).slice(0, limit);
  const seen = new Set(hits.map((h) => h.slug));
  const bySlug = new Map(nodes.map((n) => [n.slug, n]));
  const neighbours = []; const pointers = new Set();
  for (const h of hits) {
    for (const l of h.links) {
      if (/^(knowledge|topik):/.test(l)) { pointers.add(l); continue; }
      if (bySlug.has(l) && !seen.has(l)) { seen.add(l); neighbours.push({ ...bySlug.get(l), via: h.slug }); }
    }
    for (const n of nodes) if (n.links.includes(h.slug) && !seen.has(n.slug)) { seen.add(n.slug); neighbours.push({ ...n, via: h.slug }); }
    if (/^\d{4}-\d{2}-\d{2}\/./.test(h.asal)) pointers.add(`topik:${h.asal}`);
  }
  return { hits, neighbours, pointers: [...pointers] };
}

export const pointerPath = (p) => (p.startsWith('knowledge:') ? `docs/knowledge/${p.slice(10)}/` : `docs/topics/${p.slice(6)}/`);

function memoryDir(root, dir) {
  let current = fs.realpathSync(root);
  for (const part of dir.split('/')) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error(`direktori memori tidak valid: ${dir}`);
  }
  return current;
}

function nodeFile(root, slug) {
  const name = String(slug).replace(/\.md$/, '');
  if (!name || name === '.' || name === '..' || /[\\/:\0]/.test(name)) return null;
  const file = path.join(memoryDir(root, FACT_DIR), `${name}.md`);
  return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

// Ubah hanya nilai pemakaian. Jangan serialisasi ulang isi atau metadata pengguna.
function markUsed(text, kuat) {
  const eol = text.match(/\r?\n/)?.[0] || '\n';
  const header = /^---\r?\n([\s\S]*?)^---(?=\r?\n|$)/m.exec(text);
  const hasHeader = header?.index === 0;
  let fields = hasHeader ? header[1] : '';
  for (const [key, value] of [['kuat', kuat], ['dipakai', today()]]) {
    const field = new RegExp(`^(${key}:[ \\t]*)[^\\s#]*`, 'm');
    fields = field.test(fields) ? fields.replace(field, (_, prefix) => prefix + value) : fields + key + ': ' + value + eol;
  }
  const rest = hasHeader ? text.slice(header[0].length) : eol + text;
  return '---' + eol + fields + '---' + rest;
}

// Simpul terbukti menjawab: kuat +1, dipakai hari ini, working set disusun ulang.
export function use(root, cfg, slug) {
  const f = nodeFile(root, slug);
  if (!f) return { ok: false, reason: `simpul ${slug} tidak ada di ${FACT_DIR}/` };
  const text = fs.readFileSync(f, 'utf8');
  const kuat = parseNode(text, slug).kuat + 1;
  const next = markUsed(text, kuat);
  if (charCount(next) > NODE_MAX) return { ok: false, reason: `simpul ${slug} akan melebihi ${NODE_MAX} karakter` };
  writeAtomic(f, next);
  return { ok: true, kuat, ws: build(root, cfg) };
}

// Lupa hanya dilaporkan: simpul di luar working set yang lama tak dipakai. Arsip lewat perintah, setelah user setuju.
export function staleNodes(root, cfg, now = Date.now(), nodes = listNodes(root), ws = workingSet(root, cfg, nodes)) {
  const days = Number(cfg.learn?.fact_unused_days) || 120;
  const inSet = new Set(ws.slugs);
  return nodes.filter((n) => !n.issue && !inSet.has(n.slug) && /^\d{4}-\d{2}-\d{2}$/.test(n.dipakai) && (now - Date.parse(n.dipakai)) / 864e5 > days);
}

export function archive(root, cfg, slug) {
  const f = nodeFile(root, slug);
  if (!f) return { ok: false, reason: `simpul ${slug} tidak ada di ${FACT_DIR}/` };
  const dir = memoryDir(root, ARCHIVE_DIR);
  const to = path.join(dir, path.basename(f));
  fs.mkdirSync(dir, { recursive: true });
  try { fs.linkSync(f, to); } catch (error) {
    if (error.code === 'EEXIST') return { ok: false, reason: `arsip ${path.basename(f)} sudah ada` };
    throw error;
  }
  try { fs.unlinkSync(f); } catch (error) {
    fs.unlinkSync(to);
    throw error;
  }
  return { ok: true, to: `${ARCHIVE_DIR}/${path.basename(f)}`, ws: build(root, cfg) };
}

export function remove(root, cfg, slug) {
  const f = nodeFile(root, slug);
  if (!f) return { ok: false, reason: `simpul ${slug} tidak ada di ${FACT_DIR}/` };
  fs.rmSync(f);
  return { ok: true, ws: build(root, cfg) };
}
