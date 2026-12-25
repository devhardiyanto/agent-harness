// Kesiapan uji per service: alamat, hidup atau tidak, izin uji tulis, dan koleksi API.
import fs from 'node:fs';
import os from 'node:os';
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

// Nama user uji beserta berkasnya di ~/.secrets, tanpa membaca isinya.
const users = (tokens) => Object.entries(tokens).map(([user, file]) =>
  `${user} (${file}${fs.existsSync(path.join(os.homedir(), '.secrets', file)) ? '' : ', belum ada'})`);

export async function qaStatus(root, cfg, names) {
  return Promise.all(names.map(async (svc) => {
    const { url, write = false, start, accounts = [], tokens = {} } = cfg.qa.services[svc] ?? {};
    return {
      svc, url, write, start: !!start, users: [...users(tokens), ...accounts.length ? [`${accounts.length} akun login`] : []],
      alive: url ? await alive(url) : null, requests: requests(path.join(root, COLLECTIONS, svc)),
    };
  }));
}

export const qaRows = (rows) => rows.map((r) => [
  r.svc, r.url ?? 'belum diatur', r.alive === null ? '—' : r.alive ? 'hidup' : 'mati', r.write ? 'boleh' : 'baca saja',
  r.start ? 'otomatis' : 'user', r.users.join(', ') || '—', r.requests || 'belum ada',
]);
