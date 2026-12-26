// Penanda "sedang dipakai" untuk Chrome dan server lokal, supaya dua sesi di root yang sama tidak bertabrakan.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeAtomic } from './lib.mjs';

const file = (root, name) => path.join(root, '.claude/state', `pakai-${name}.json`);
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

// Penanda yang masih berlaku, atau null. Tanda server (up) tetap berlaku selama servernya hidup.
export function holder(root, name, up = false) {
  const mark = readJson(file(root, name), null);
  return mark && (up || mark.until > Date.now()) ? mark : null;
}

const describe = (name, mark, up) => `${name} sedang dipakai sesi ${mark.session.slice(0, 8)} untuk "${mark.purpose}"`
  + ` ${up ? 'selama servernya hidup' : `sampai ${clock(mark.until)}`}`;

// Alasan sesi ini tidak boleh memakai name, atau null. Tanpa id sesi berarti user di terminal.
export function heldByOther(root, name, session, up = false) {
  const mark = holder(root, name, up);
  return session && mark && mark.session !== session
    ? `${describe(name, mark, up)}. Tunggu, atau minta sesi itu menjalankan harness.mjs qa lepas ${name} (T-15).` : null;
}

// Jalankan change selagi tidak ada proses lain yang mengubah tanda name. Kunci yang ditinggal proses mati dibuang.
export function locked(root, name, change) {
  const lock = `${file(root, name)}.lock`;
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) fs.rmdirSync(lock); } catch { /* tidak terkunci */ }
  // Tanda ditulis dalam hitungan milidetik, jadi proses yang berebut cukup menunggu.
  for (let i = 0; i < 100; i++) {
    try { fs.mkdirSync(lock); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); continue; }
    try { return change(); } finally { fs.rmdirSync(lock); }
  }
  return `${name} sedang ditandai sesi lain. Ulangi sebentar lagi (T-15).`;
}

// Tandai name dipakai sesi ini, atau perpanjang tandanya. Mengembalikan alasan bila dipegang sesi lain.
export function take(root, name, session, { purpose, minutes, up = false }) {
  if (!session) return null;
  return locked(root, name, () => {
    const reason = heldByOther(root, name, session, up);
    if (reason) return reason;
    const mine = holder(root, name, up);
    writeAtomic(file(root, name), JSON.stringify({ session, purpose: purpose ?? mine?.purpose ?? 'server lokal', until: Math.max(mine?.until ?? 0, Date.now() + minutes * 60000) }));
    return null;
  });
}

// Hapus tanda name. Tanda milik sesi lain hanya dihapus dengan force.
export function release(root, name, session, { up = false, force = false } = {}) {
  return locked(root, name, () => {
    const reason = force ? null : heldByOther(root, name, session, up);
    if (!reason) fs.rmSync(file(root, name), { force: true });
    return reason;
  });
}

// Kalimat untuk satu nama yang sedang dipakai, atau daftar kosong.
export const inUse = (root, name, up) => { const mark = holder(root, name, up); return mark ? [describe(name, mark, up)] : []; };
