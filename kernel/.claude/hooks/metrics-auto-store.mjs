// Satu snapshot atomik per sesi. `at` adalah waktu perubahan transkrip induk saat diperiksa, `children` waktu dan ukuran transkrip anak. Bila sesi dilanjutkan ke topik lain,
// seluruh atribusi otomatis lama dapat ditarik tanpa mengubah impor eksplisit.
import fs from 'node:fs';
import path from 'node:path';
import { today } from './lib.mjs';

const filename = /^auto-([a-f0-9]{64})\.jsonl$/;
const states = ['recorded', 'ambiguous', 'unlinked', 'failed'];

export function autoCoverage(cfg, days, sessions = []) {
  const enabled = !cfg.configError && cfg.metrics?.enabled !== false && cfg.metrics?.auto_import !== false;
  const result = { enabled, observed: 0, recorded: 0, ambiguous: 0, unlinked: 0, failed: 0, manual: 0 };
  const from = new Date();
  from.setDate(from.getDate() - days + 1);
  for (const { at, status } of sessions) {
    if (today(new Date(at)) < today(from)) continue;
    result.observed++;
    result[status]++;
  }
  return result;
}

function parse(text, session, valid) {
  const [head, ...lines] = text.trimEnd().split('\n');
  const { at, status, copied = false, children, basis } = JSON.parse(head);
  if (!states.includes(status) || typeof at !== 'string' || new Date(at).toISOString() !== at) throw new Error();
  const events = lines.map((line) => JSON.parse(line));
  if ((status === 'recorded' && !events.length) || (status === 'failed' && events.length)) throw new Error();
  for (const row of events) {
    if (!valid(row, true) || row.source !== 'transcript' || row.session !== session || row.topic !== events[0].topic) throw new Error();
  }
  return { at, status, copied, children, basis, events };
}

export function mergeSnapshots(dir, period, result, valid, enrich) {
  const manual = new Map();
  result.events.forEach((e) => {
    if (e.source !== 'transcript') return;
    const topics = manual.get(e.session) ?? new Set();
    topics.add(e.topic);
    manual.set(e.session, topics);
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
      if (at >= period.start && at <= period.now) snapshots.push({ session, ...snapshot });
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
  const index = new Map(result.events.map((e, i) => [e.id, i]));
  for (const { session, at, status, children, basis, events } of snapshots) {
    const topics = manual.get(session);
    const conflict = topics && (topics.size !== 1 || !topics.has(events[0]?.topic));
    (result.autoSessions ??= []).push({ session, at, status: conflict ? 'manual' : status, children, basis });
    if (conflict) continue;
    for (const row of events) {
      if (Date.parse(row.at) < period.start || Date.parse(row.at) > period.now) continue;
      const owner = row.origin && origins.get(row.origin);
      if (owner && owner !== session) continue;
      if (row.origin) origins.set(row.origin, session);
      const i = index.get(row.id);
      if (i === undefined) index.set(row.id, result.events.push(row) - 1);
      else result.events[i] = enrich(result.events[i], row) ?? result.events[i];
    }
  }
  result.events.sort((a, b) => a.at.localeCompare(b.at));
}

export function saveSnapshot(dir, period, session, head, events, replace, valid) {
  const target = path.join(dir, 'auto-' + session + '.jsonl');
  const lines = [head, ...events].map((row) => JSON.stringify(row));
  for (const name of fs.readdirSync(dir)) {
    if (!filename.test(name)) continue;
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) {
      if (file === target) throw new Error();
      continue;
    }
    if (stat.mtimeMs < period.start && file !== target) fs.unlinkSync(file);
    if (file !== target) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (text === lines.join('\n') + '\n') return true;
    let previous;
    try { previous = parse(text, session, valid); } catch { /* snapshot rusak diganti */ }
    if (previous && previous.status !== 'failed' && previous.at > head.at) return false;
  }
  replace(target, lines);
  return true;
}
