// Satu snapshot atomik per sesi. Bila sesi dilanjutkan ke topik lain,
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
  const { at, status } = JSON.parse(head);
  if (!states.includes(status) || typeof at !== 'string' || new Date(at).toISOString() !== at) throw new Error();
  const events = lines.map((line) => JSON.parse(line));
  if ((status === 'recorded') !== Boolean(events.length)) throw new Error();
  for (const row of events) {
    if (!valid(row, true) || row.source !== 'transcript' || row.session !== session || row.topic !== events[0].topic) throw new Error();
  }
  return { at, status, events };
}

export function mergeSnapshots(dir, period, result, valid, enrich) {
  const manual = new Map();
  const index = new Map();
  result.events.forEach((e, i) => {
    if (e.source !== 'transcript') return;
    const topics = manual.get(e.session) ?? new Set();
    topics.add(e.topic);
    manual.set(e.session, topics);
    index.set(e.id, i);
  });
  for (const name of fs.readdirSync(dir)) {
    const session = filename.exec(name)?.[1];
    if (!session) continue;
    try {
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error();
      const { at, status, events } = parse(fs.readFileSync(file, 'utf8'), session, valid);
      if (Date.parse(at) < period.start || Date.parse(at) > period.now) continue;
      const topics = manual.get(session);
      const conflict = topics && (topics.size !== 1 || !topics.has(events[0]?.topic));
      (result.autoSessions ??= []).push({ session, at, status: conflict ? 'manual' : status });
      if (conflict) continue;
      for (const row of events) {
        if (Date.parse(row.at) < period.start || Date.parse(row.at) > period.now) continue;
        const i = index.get(row.id);
        if (i === undefined) index.set(row.id, result.events.push(row) - 1);
        else result.events[i] = enrich(result.events[i], row) ?? result.events[i];
      }
    } catch { result.invalid++; }
  }
  result.events.sort((a, b) => a.at.localeCompare(b.at));
}

export function saveSnapshot(dir, period, session, status, events, replace, valid) {
  const target = path.join(dir, 'auto-' + session + '.jsonl');
  const lines = events.map((row) => JSON.stringify(row));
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
    const previous = parse(text, session, valid);
    if (Date.parse(previous.at) > period.now) return false;
    if (Date.parse(previous.at) >= period.start && previous.status === status && text === [JSON.stringify({ at: previous.at, status }), ...lines].join('\n') + '\n') return true;
  }
  replace(target, [JSON.stringify({ at: new Date(period.now).toISOString(), status }), ...lines]);
  return true;
}
