// Kesiapan uji per service: alamat, hidup atau tidak, izin uji tulis, dan koleksi API.
import fs from 'node:fs';
import path from 'node:path';

export const COLLECTIONS = 'docs/api';

function requests(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
      .filter((f) => f.isFile() && f.name.endsWith('.bru') && !['folder.bru', 'collection.bru'].includes(f.name) && !/environments$/.test(f.parentPath)).length;
  } catch { return 0; }
}

// Respons apa pun, termasuk 404, berarti server hidup. Pengalihan tidak diikuti.
export async function alive(url) {
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
    return true;
  } catch { return false; }
}

export async function qaStatus(root, cfg, names) {
  return Promise.all(names.map(async (svc) => {
    const { url, write = false, start, accounts = [] } = cfg.qa.services[svc] ?? {};
    return { svc, url, write, start: !!start, accounts: accounts.length, alive: url ? await alive(url) : null, requests: requests(path.join(root, COLLECTIONS, svc)) };
  }));
}

export const qaRows = (rows) => rows.map((r) => [
  r.svc, r.url ?? 'belum diatur', r.alive === null ? '—' : r.alive ? 'hidup' : 'mati', r.write ? 'boleh' : 'baca saja',
  r.start ? 'otomatis' : 'user', r.accounts || '—', r.requests || 'belum ada',
]);
