// `memori --audit`: laporan kesehatan memori berjaringan, hanya membaca. Perbaikan tetap lewat Edit atau skill belajar.
import fs from 'node:fs';
import path from 'node:path';
import { charCount } from './memory.mjs';
import { ARCHIVE_DIR, NODE_TARGET, SUMMARY_TARGET, listNodes, workingSet } from './simpul.mjs';

const TOPIC_ID = /^\d{4}-\d{2}-\d{2}\/[^/\s]+$/;

export function audit(root, cfg) {
  const all = listNodes(root);
  const nodes = all.filter((n) => !n.issue);
  const slugs = new Set(nodes.map((n) => n.slug));
  const archived = new Set(listNodes(root, ARCHIVE_DIR).map((n) => n.slug));
  const exists = (rel) => fs.existsSync(path.join(root, rel));
  // Topik lama yang dipindah skill remap tetap berada di docs/_legacy/<tanggal>/<slug>.
  const topicExists = (id) => exists(`docs/topics/${id}`) || exists(`docs/_legacy/${id}`);
  const out = { invalid: all.filter((n) => n.issue), long: [], noSummary: [], links: [], topics: [], knowledge: [], ws: workingSet(root, cfg, all) };
  for (const n of nodes) {
    const over = [];
    if (charCount(n.ringkas) > SUMMARY_TARGET) over.push(`ringkas ${charCount(n.ringkas)}/${SUMMARY_TARGET}`);
    if (charCount(n.isi) > NODE_TARGET) over.push(`isi ${charCount(n.isi)}/${NODE_TARGET}`);
    if (over.length) out.long.push({ slug: n.slug, note: over.join(', ') });
    if (!n.ringkas) out.noSummary.push({ slug: n.slug });
    for (const l of n.links) {
      if (l.startsWith('topik:')) { if (!topicExists(l.slice(6))) out.topics.push({ slug: n.slug, note: l }); continue; }
      if (l.startsWith('knowledge:')) { if (!exists(`docs/knowledge/${l.slice(10)}`)) out.knowledge.push({ slug: n.slug, note: l }); continue; }
      if (!slugs.has(l)) out.links.push({ slug: n.slug, note: archived.has(l) ? `${l} (diarsip)` : l });
    }
    if (TOPIC_ID.test(n.asal) && !topicExists(n.asal) && !n.links.includes(`topik:${n.asal}`)) out.topics.push({ slug: n.slug, note: `asal ${n.asal}` });
  }
  return out;
}

// Semua item ditampilkan: audit dipakai untuk memperbaiki, daftar terpotong menyembunyikan simpul.
const list = (items) => (items.length ? `${items.length} · ${items.map((i) => (i.note ? `${i.slug} → ${i.note}` : i.slug)).join('; ')}` : '0');

export function auditRows(a) {
  return [
    ['simpul tidak valid (dilewati)', a.invalid.length ? `${a.invalid.length} · ${a.invalid.map((n) => `${n.slug} (${n.issue})`).join('; ')}` : '0'],
    ['di atas target', list(a.long)],
    ['tanpa ringkas', list(a.noSummary)],
    ['tautan ke simpul yang tidak ada', list(a.links)],
    ['rujukan topik hilang', list(a.topics)],
    ['rujukan knowledge hilang', list(a.knowledge)],
    ['kapasitas working set', `${a.ws.chars}/${a.ws.limit} karakter · ${a.ws.slugs.length}/${a.ws.total} simpul`],
  ];
}

export const auditIssues = (a) => a.invalid.length + a.long.length + a.links.length + a.topics.length + a.knowledge.length;
