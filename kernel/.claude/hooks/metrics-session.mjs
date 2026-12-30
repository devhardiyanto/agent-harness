// Impor satu sesi ke snapshot otomatis. Dipakai hook SessionEnd, susulan, dan `metrics sync`.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { childrenState } from './metrics-children.mjs';
import { listSessions } from './metrics-discover.mjs';
import { metricHash, readMetrics, recordSession, snapshotBasis } from './metrics-store.mjs';
import { collectTranscript } from './metrics-transcript.mjs';
import { newTopicProof } from './metrics-topic.mjs';

// Claude Code dapat menambahkan metadata sesaat setelah hook berjalan.
const TRAILING_MS = 60000;
const validSession = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

function inspect(root, session, file) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const projects = path.join(home, 'projects');
  const dir = path.join(projects, root.replace(/[^a-zA-Z0-9]/g, '-'));
  if (!path.isAbsolute(file) || path.relative(path.join(dir, session + '.jsonl'), file)) throw new Error();
  for (const parent of [home, projects, dir]) if (!fs.lstatSync(parent).isDirectory()) throw new Error();
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error();
  return stat;
}

// Transkrip yang tidak ada saat dibaca. Path yang tidak sah atau berkas yang tidak boleh dibaca tetap kegagalan.
function absent(error, file, read) {
  if (error.code === 'ENOENT') return true;
  try { return !!read && !fs.lstatSync(file, { throwIfNoEntry: false }); } catch { return false; }
}

// Hasilnya status snapshot, 'absent' bila transkripnya tidak ada dan tidak ada yang diubah, atau undefined bila tidak tersimpan.
export async function importSession(root, cfg, session, file) {
  if (!validSession(session)) return;
  let result;
  let at = Date.now();
  let read;
  const children = childrenState(file);
  try {
    const before = inspect(root, session, file);
    at = Math.min(at, before.mtimeMs);
    read = before;
    result = await collectTranscript(root, cfg, undefined, file, { withSubagents: true, proof: newTopicProof(root, session) });
    // Penambahan di ekor aman karena sesi akan diperiksa ulang. Penggantian atau pemotongan berkas tidak.
    const after = inspect(root, session, file);
    if (after.ino !== before.ino || after.size < before.size) throw new Error();
  } catch (error) {
    // Sesi yang ditutup sebelum sempat ditulis tidak punya transkrip. Hasil baca sebelumnya tetap berlaku.
    if (absent(error, file, read)) return 'absent';
    result = { status: 'failed', events: [] };
  }
  const current = () => { const now = read && fs.lstatSync(file, { throwIfNoEntry: false }); return !!now && now.mtimeMs === read.mtimeMs && now.size === read.size; };
  const parent = read && [read.mtime.getTime(), read.size];
  return recordSession(root, cfg, session, { ...result, parent, children }, at, current) || undefined;
}

// Apakah transkrip induk berubah sejak diperiksa? Waktunya bisa mundur bila dipulihkan dari cadangan.
// Tanpa `exact`, penambahan dalam toleransi dianggap metadata di ekor. Isinya bisa juga aktivitas, jadi metrics sync memakai `exact`.
function parentChanged(row, time, size, exact) {
  // Snapshot 2.16.1 belum mencatat ukuran induk. Waktu pada snapshot gagal bisa berupa waktu pemeriksaannya.
  const since = time - Date.parse(row.at);
  // Waktu tersimpan dibulatkan ke bawah, jadi selisih 1 ms bukan perubahan.
  if (!row.parent) return since > (exact ? 1 : TRAILING_MS) || (since < 0 && row.status !== 'failed');
  const [seen, bytes] = row.parent;
  const elapsed = time - seen;
  if (exact) return elapsed !== 0 || size !== bytes;
  return elapsed < 0 || elapsed > TRAILING_MS || size < bytes || (!elapsed && size !== bytes);
}

// `retry` untuk metrics sync: sesi gagal dicoba lagi dan perubahan sekecil apa pun diperiksa.
// Sesi tanpa snapshot, yang berubah setelah snapshot terakhir, atau yang dihitung dengan format dan pemetaan lama. Hanya metadata berkas yang dibaca.
export function pendingSessions(root, cfg, seen = [], { retry = false } = {}) {
  const basis = snapshotBasis(cfg);
  const known = new Map(seen.map((row) => [row.session, row]));
  return listSessions(root).map(({ file, modified, size }) => {
    const children = childrenState(file);
    return { file, size, children, modified: new Date(Math.max(Date.parse(modified), children[0])).toISOString(), parent: modified, session: path.basename(file, '.jsonl') };
  })
    .filter(({ session, parent, size, children }) => {
      const row = validSession(session) && known.get(metricHash(session));
      return !row || row.basis !== basis || parentChanged(row, Date.parse(parent), size, retry)
        // Toleransi hanya untuk metadata di ekor induk. Anak yang bertambah selalu diperiksa ulang, yang dihapus tidak.
        || children.some((value, i) => value > (row.children?.[i] ?? 0)) || (retry && row.status === 'failed');
    });
}

// Sesi yang ditutup paksa tidak memanggil SessionEnd. Urutan terbaru dulu. Mengembalikan hitungan per status dan awal ID sesi yang gagal.
export async function catchUp(root, cfg, { days, idleMs = 0, limit = Infinity, budgetMs = Infinity, maxBytes = Infinity, skip, retry }) {
  const started = Date.now();
  const counts = { recorded: 0, ambiguous: 0, unlinked: 0, failed: 0, unsaved: 0 };
  const failed = [];
  const files = pendingSessions(root, cfg, readMetrics(root, cfg).autoSessions, { retry }).filter(({ session, modified, size, children }) => {
    // Waktu berkas bisa sedikit di depan bila jam bergeser.
    const age = Math.max(0, started - Date.parse(modified));
    return validSession(session) && session !== skip && age >= idleMs && age <= days * 86400000 && size + children[1] <= maxBytes;
  });
  for (const { session, file } of files.slice(0, limit)) {
    if (Date.now() - started > budgetMs) break;
    const status = await importSession(root, cfg, session, file) ?? 'unsaved';
    if (status === 'absent') continue;
    counts[status]++;
    if (['failed', 'unsaved'].includes(status)) failed.push(session.slice(0, 8));
  }
  return { counts, failed };
}
