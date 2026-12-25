// Penanda "sedang dipakai" untuk Chrome dan server lokal, supaya dua sesi di root yang sama tidak bertabrakan.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeAtomic } from './lib.mjs';

const HOURS = 2;
const file = (root, name) => path.join(root, '.claude/state', `pakai-${name}.json`);

// Penanda yang masih berlaku, atau null. Tanda Chrome habis setelah dua jam, tanda server (until null) berlaku sampai dilepas.
export function holder(root, name) {
  const mark = readJson(file(root, name), null);
  return mark && (mark.until === null || mark.until > Date.now()) ? mark : null;
}

const describe = (name, mark) => `${name} sedang dipakai sesi ${mark.session.slice(0, 8)} untuk "${mark.purpose}"`
  + ` sampai ${mark.until === null ? 'dilepas' : new Date(mark.until).toTimeString().slice(0, 5)}`;

// Alasan sesi ini tidak boleh memakai name, atau null. Tanpa id sesi berarti user di terminal.
export function heldByOther(root, name, session) {
  const mark = holder(root, name);
  return session && mark && mark.session !== session
    ? `${describe(name, mark)}. Tunggu, atau minta sesi itu menjalankan harness.mjs qa lepas ${name} (T-15).` : null;
}

// Jalankan change selagi tidak ada proses lain yang mengubah tanda name. Kunci yang ditinggal proses mati dibuang.
function locked(root, name, change) {
  const lock = `${file(root, name)}.lock`;
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) fs.rmdirSync(lock); } catch { /* tidak terkunci */ }
  try { fs.mkdirSync(lock); } catch { return `${name} sedang ditandai sesi lain. Ulangi sebentar lagi (T-15).`; }
  try { return change(); } finally { fs.rmdirSync(lock); }
}

// Tandai name dipakai sesi ini, atau perpanjang tandanya. Mengembalikan alasan bila dipegang sesi lain.
export function take(root, name, session, purpose, until = Date.now() + HOURS * 3600000) {
  if (!session) return null;
  return locked(root, name, () => {
    const reason = heldByOther(root, name, session);
    if (!reason) writeAtomic(file(root, name), JSON.stringify({ session, purpose, until }));
    return reason;
  });
}

// Hapus tanda name. Tanda milik sesi lain hanya dihapus dengan force.
export function release(root, name, session, force = false) {
  return locked(root, name, () => {
    const reason = force ? null : heldByOther(root, name, session);
    if (!reason) fs.rmSync(file(root, name), { force: true });
    return reason;
  });
}

// Kalimat untuk tiap nama yang sedang dipakai.
export const inUse = (root, names) => names.flatMap((name) => { const mark = holder(root, name); return mark ? [describe(name, mark)] : []; });
