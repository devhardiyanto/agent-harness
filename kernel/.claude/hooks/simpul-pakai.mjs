// Pemakaian simpul tanpa bergantung pada kepatuhan agent: `ingat` mencatat simpul yang paling cocok,
// `topic close` menaikkan `kuat` sekali per simpul tercatat lalu mengosongkan catatan.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, today, writeAtomic } from './lib.mjs';
import { use } from './simpul.mjs';

const logFile = (root) => path.join(root, '.claude', 'state', 'memori-dipanggil.json');
const read = (root) => (Array.isArray(readJson(logFile(root), [])) ? readJson(logFile(root), []) : []);

// Hanya hit dengan skor tertinggi (maksimal 3): tetangga dan kecocokan lemah bukan bukti dipakai.
export function noteRecall(root, hits) {
  if (!hits.length) return;
  const best = hits.filter((h) => h.score === hits[0].score).slice(0, 3).map((h) => h.slug);
  const list = read(root);
  for (const slug of best) if (!list.some((e) => e.slug === slug)) list.push({ slug, tanggal: today() });
  try {
    fs.mkdirSync(path.dirname(logFile(root)), { recursive: true });
    writeAtomic(logFile(root), JSON.stringify(list, null, 2) + '\n');
  } catch { /* catatan pemakaian bersifat bantuan; `ingat` tetap menjawab */ }
}

export function applyRecalls(root, cfg) {
  const used = [];
  for (const { slug } of read(root)) if (use(root, cfg, slug).ok) used.push(slug);
  fs.rmSync(logFile(root), { force: true });
  return used;
}
