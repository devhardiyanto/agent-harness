// Satu snapshot atomik per sesi. Bila sesi dilanjutkan ke topik lain,
// seluruh atribusi otomatis lama dapat ditarik tanpa mengubah impor eksplisit.
import fs from 'node:fs';
import path from 'node:path';
import { today } from './lib.mjs';

const filename = /^auto-([a-f0-9]{64})\.jsonl$/;
const states = ['recorded', 'ambiguous', 'unlinked', 'failed'];

// Status sesi pada periode ini, atau semua sesi bila days null. `inventory` membedakan sesi yang transkripnya masih ada dari yang tinggal riwayat.
export function autoCoverage(cfg, days, sessions = [], inventory = null) {
  const enabled = !cfg.configError && cfg.metrics?.enabled !== false && cfg.metrics?.auto_import !== false;
  const result = { enabled, observed: 0, recorded: 0, ambiguous: 0, unlinked: 0, failed: 0, manual: 0 };
  Object.assign(result, { failed_available: 0, failed_missing: 0, failed_unknown: 0, historical: 0 });
  const from = new Date();
  from.setDate(from.getDate() - days + 1);
  for (const { session, at, status } of sessions) {
    if (days !== null && today(new Date(at)) < today(from)) continue;
    result.observed++;
    result[status]++;
    if (status === 'failed') result['failed_' + (!inventory ? 'unknown' : inventory.has(session) ? 'available' : 'missing')]++;
    else if (inventory && !inventory.has(session)) result.historical++;
  }
  return result;
}

// Panggilan agent pada satu periode menurut ketersediaan transkrip sesinya.
export function delegationSources(events, { from, to }, inventory) {
  const result = { samples: 0, available: 0, historical: 0, unknown: 0 };
  for (const { type, at, session } of events) {
    const day = today(new Date(at));
    if (type !== 'link' || day < from || day > to) continue;
    result.samples++;
    result[!inventory || !session ? 'unknown' : inventory.has(session) ? 'available' : 'historical']++;
  }
  return result;
}

// `at`: waktu perubahan transkrip induk saat diperiksa. `parent` dan `children`: waktu dan ukuran transkrip yang teramati.
function parse(text, session, valid) {
  const [head, ...lines] = text.trimEnd().split('\n');
  const { at, status, copied = false, parent, children, basis } = JSON.parse(head);
  if (!states.includes(status) || typeof at !== 'string' || new Date(at).toISOString() !== at) throw new Error();
  const events = lines.map((line) => JSON.parse(line));
  if (status === 'recorded' && !events.length) throw new Error();
  for (const row of events) {
    if (!valid(row, true) || row.source !== 'transcript' || row.session !== session || row.topic !== events[0].topic) throw new Error();
  }
  return { at, status, copied, parent, children, basis, events };
}

// Aktivitas yang dikerjakan agent atau sesi utama, bukan status panggilannya.
const agentWork = (row) => ['usage', 'activity', 'edit'].includes(row.type);

export function mergeSnapshots(dir, period, result, valid, enrich) {
  const manual = new Map();
  const tasks = new Set();
  result.events.forEach((e) => {
    if (e.source !== 'transcript') return;
    const topics = manual.get(e.session) ?? new Set();
    topics.add(e.topic);
    manual.set(e.session, topics);
    if (e.task) tasks.add(e.task);
  });
  result.manualTopics = manual;
  const snapshots = [];
  for (const name of fs.readdirSync(dir)) {
    const session = filename.exec(name)?.[1];
    if (!session) continue;
    try {
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error();
      const snapshot = parse(fs.readFileSync(file, 'utf8'), session, valid);
      const at = Math.max(Date.parse(snapshot.at), Math.min(snapshot.children?.[0] ?? 0, period.now));
      // Riwayat agent yang transkripnya hilang bisa lebih baru daripada waktu berkas mana pun.
      const recent = at >= period.start || snapshot.events.some((row) => Date.parse(row.at) >= period.start);
      if (recent && at <= period.now) snapshots.push({ session, ...snapshot });
    } catch { result.invalid++; }
  }
  // Sesi cabang membawa salinan percakapan asal. Sesi asal diproses dulu agar salinannya yang dilewati.
  snapshots.sort((a, b) => a.copied - b.copied || a.at.localeCompare(b.at));
  // Impor manual kedua sesi juga membawa salinan. Sesi cabang mengalah, dan urutan impor tidak berpengaruh.
  const copies = new Set(snapshots.filter((s) => s.copied).map((s) => s.session));
  const shared = (e) => e.source === 'transcript' && e.origin && e.session;
  const imported = result.events.filter(shared);
  imported.sort((a, b) => copies.has(a.session) - copies.has(b.session) || a.session.localeCompare(b.session));
  const origins = new Map();
  for (const e of imported) if (!origins.has(e.origin)) origins.set(e.origin, e.session);
  result.events = result.events.filter((e) => !shared(e) || origins.get(e.origin) === e.session);
  // Baris yang topiknya berganti memakai ID lama, jadi asal dalam sesi yang sama ikut dicocokkan.
  const place = (e) => e.session + ':' + e.origin;
  const index = new Map(result.events.flatMap((e, i) => (shared(e) ? [[e.id, i], [place(e), i]] : [[e.id, i]])));
  for (const { session, at, status, parent, children, basis, events } of snapshots) {
    const topics = manual.get(session);
    const conflict = topics && (topics.size !== 1 || !topics.has(events[0]?.topic));
    (result.autoSessions ??= []).push({ session, at, status: conflict && status !== 'failed' ? 'manual' : status, parent, children, basis });
    // Sesi gagal tidak menyumbang angka. Barisnya hanya disimpan sampai sesi itu pulih.
    if (status === 'failed') continue;
    // Impor manual ke topik lain menggantikan snapshot. Riwayat agent yang diimpor tetap dilengkapi, karena transkripnya bisa sudah tidak ada.
    const known = (row) => row.task && agentWork(row) && tasks.has(row.task);
    const rows = !conflict ? events : topics.size === 1 ? events.filter(known).map((row) => ({ ...row, topic: [...topics][0] })) : [];
    for (const row of rows) {
      if (Date.parse(row.at) < period.start || Date.parse(row.at) > period.now) continue;
      const owner = row.origin && origins.get(row.origin);
      if (owner && owner !== session) continue;
      if (row.origin) origins.set(row.origin, session);
      const i = index.get(row.id) ?? index.get(place(row));
      if (i === undefined) index.set(row.id, result.events.push(row) - 1);
      else result.events[i] = enrich(result.events[i], row) ?? result.events[i];
    }
  }
  result.events.sort((a, b) => a.at.localeCompare(b.at));
}

// Tambahkan aktivitas agent yang transkripnya sudah tidak ada, dari snapshot sebelumnya. Topiknya mengikuti keputusan terbaru.
function keepLost(previous, events, { topic, lost }, start) {
  // Snapshot sebelum 2.16.1 belum mencatat panggilan, jadi dicocokkan lewat peran.
  const gone = (row) => lost.some(({ task, agent }) => (row.task ? row.task === task : row.agent === agent));
  if (!previous || !lost.length) return events;
  const before = new Map(previous.events.filter((row) => row.origin).map((row) => [row.origin, row]));
  const now = events.map((row) => (row.type === 'link' && row.status === 'missing' && before.get(row.origin)?.status === 'matched' ? { ...row, status: 'matched' } : row));
  const seen = new Set(events.map((row) => row.origin));
  const kept = [...before.values()].filter((row) => agentWork(row) && gone(row)
    && !seen.has(row.origin) && Date.parse(row.at) >= start);
  return [...now, ...kept.map((row) => ({ ...row, topic }))];
}

export function saveSnapshot(dir, period, session, head, rows, context, replace, valid) {
  const target = path.join(dir, 'auto-' + session + '.jsonl');
  const existing = fs.lstatSync(target, { throwIfNoEntry: false });
  if (existing && !(existing.isFile() && existing.nlink === 1)) throw new Error();
  const text = existing ? fs.readFileSync(target, 'utf8') : '';
  let previous;
  try { previous = parse(text, session, valid); } catch { /* belum ada, atau rusak dan diganti */ }
  const events = head.status === 'failed' ? (previous?.events ?? []).filter((row) => Date.parse(row.at) >= period.start)
    : keepLost(previous, rows, context, period.start);
  // Terbaca, tetapi seluruh isinya di luar retensi.
  const status = head.status === 'recorded' && !events.length ? 'unlinked' : head.status;
  const lines = [{ ...head, status }, ...events].map((row) => JSON.stringify(row));
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (!filename.test(name) || file === target) continue;
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.nlink === 1 && stat.mtimeMs < period.start) fs.unlinkSync(file);
  }
  if (text === lines.join('\n') + '\n') return status;
  // Proses lain sudah menyimpan hasil lebih baru, dan transkripnya berubah lagi sejak dibaca di sini.
  if (previous && previous.status !== 'failed' && previous.at > head.at && !context.current()) return false;
  replace(target, lines);
  return status;
}
