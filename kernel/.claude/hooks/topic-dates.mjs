// Usulkan tanggal tutup hanya dari catatan yang ada. Tidak menulis tanpa --apply.
import fs from 'node:fs';
import path from 'node:path';
import { runGit, today, writeAtomic } from './lib.mjs';
import { listTopics, readFm, setFm, TOPICS_DIR } from './topics.mjs';
import { validDate } from './metrics-report.mjs';

const BULK = 4; // Commit yang menambah banyak rangkuman sekaligus adalah migrasi, bukan penutupan topik.
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const git = (root, ...args) => { const r = runGit(root, args); return r.status === 0 ? r.stdout.trim() : ''; };

function fromGit(root, rel) {
  const [sha, date] = git(root, 'log', '-1', '--diff-filter=A', '--format=%H %cs', '--', `${rel}/summary.md`).split(' ');
  if (!sha) return;
  const added = git(root, 'show', '--diff-filter=A', '--no-renames', '--name-only', '--format=', sha, '--', TOPICS_DIR);
  return added.split('\n').filter((name) => name.endsWith('/summary.md')).length < BULK ? date : undefined;
}

export function dateProposals(root) {
  const index = new Map(read(path.join(root, 'docs/memory/INDEX.md')).split('\n').map((line) => line.split('|').map((v) => v.trim()))
    .filter((cells) => cells.length > 3).map((cells) => [cells[2].replace(/\/$/, ''), cells[1]]));
  return listTopics(root).filter((t) => t.status === 'closed' && !validDate(t.closed)).map((t) => {
    const usable = (date) => validDate(date ?? '') && date >= t.date && date <= today();
    const sources = [
      ['INDEX.md', () => index.get(t.rel)],
      ['summary.md', () => readFm(read(path.join(t.dir, 'summary.md'))).closed],
      ['git: summary.md dibuat', () => fromGit(root, t.rel)],
    ];
    for (const [source, find] of sources) {
      const date = find();
      if (usable(date)) return { ...t, proposed: date, source };
    }
    return { ...t, proposed: null, source: 'tidak ada bukti' };
  });
}

export function applyDates(proposals) {
  let written = 0;
  for (const { dir, proposed } of proposals) {
    const file = path.join(dir, 'topic.md');
    if (!proposed || !fs.existsSync(file)) continue;
    writeAtomic(file, setFm(fs.readFileSync(file, 'utf8'), 'closed', proposed));
    written++;
  }
  return written;
}
