// Catatan lokal. Hanya kolom di bawah yang boleh masuk disk, tanpa prompt, isi kode atau nama topik.
import { mergeSnapshots, saveSnapshot } from './metrics-auto-store.mjs';
import { enrich, categories, identities, usageFields } from './metrics-accounting.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_CONFIG } from './lib.mjs';

export const AGENTS = Object.freeze(['nikola-be', 'hana-fe', 'kofi-ops', 'freya-dba', 'scout', 'lucia-rv', 'iris-au', 'soren-qa', 'runner', 'main', 'unknown', 'agy']);
export const TYPES = Object.freeze([
  'activity', 'link', 'launch', 'task', 'edit', 'message', 'review', 'finding', 'escape', 'recall', 'fact', 'patch', 'pattern', 'test', 'usage', 'closed',
]);
export const STATUSES = Object.freeze([
  'read', 'bash', 'write', 'pending', 'running', 'missing',
  'completed', 'failed', 'timeout', 'cancelled', 'retry', 'matched', 'mismatch', 'unknown', 'clean', 'blockers', 'incomplete',
  'confirmed', 'rejected', 'unverified', 'found', 'missed', 'correct', 'incorrect', 'generated', 'applied', 'modified', 'discarded', 'passed', 'skipped',
]);
export const SOURCES = Object.freeze(['lucia', 'soren', 'agy', 'manual', 'transcript', 'harness']);
// Penanda untuk sesi tanpa satu topik yang pasti. Tidak pernah sama dengan ID tanggal/slug.
export const UNASSIGNED = '-';
export const metricHash = (value) => createHash('sha256').update(value).digest('hex');

const enums = { identity: identities, category: categories, type: TYPES, agent: AGENTS, source: SOURCES, status: STATUSES };
// `origin`: identitas aktivitas tanpa sesi, untuk mengenali percakapan yang disalin ke sesi cabang.
const identifiers = ['id', 'topic', 'task', 'session', 'evidence', 'origin'];
const numbers = ['duration_ms', ...usageFields, 'value'];
const fields = new Set([...identifiers, ...numbers, ...Object.keys(enums), 'at']);
const nonempty = (s) => typeof s === 'string' && s.trim().length > 0;
const isVersion = (s) => typeof s === 'string' && /^\d+\.\d+\.\d+$/.test(s);
const isTime = (s) => typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;

function valid(row, stored) {
  if (!row || !TYPES.includes(row.type) || !nonempty(row.topic) || !nonempty(row.id)) return false;
  if (stored && (row.schema !== 1 || !isVersion(row.version) || !isTime(row.at))) return false;
  for (const [k, v] of Object.entries(row)) {
    if (stored && (k === 'schema' || k === 'version')) continue;
    if (!fields.has(k)) return false;
    if (v === undefined) continue;
    if (Object.hasOwn(enums, k) && !enums[k].includes(v)) return false;
    if (numbers.includes(k) && (!Number.isSafeInteger(v) || v < 0)) return false;
    if (identifiers.includes(k) && (!nonempty(v) || (stored && !/^[a-f0-9]{64}$/.test(v)))) return false;
    if (k === 'at' && (typeof v !== 'string' || !Number.isFinite(Date.parse(v)))) return false;
  }
  return true;
}

function encode(event, version, now) {
  const row = { ...event };
  if (!valid(row, false)) throw new Error('event tidak valid');
  row.id = metricHash(JSON.stringify([row.type, row.topic, row.id]));
  for (const key of identifiers) {
    if (key !== 'id' && row[key] !== undefined) row[key] = metricHash(row[key]);
  }
  row.at = new Date(row.at ?? now).toISOString();
  return { schema: 1, version, ...row };
}

function settings(cfg, clock) {
  const days = cfg.metrics?.retention_days ?? 90;
  const now = new Date(typeof clock === 'function' ? clock() : clock).getTime();
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650 || !Number.isFinite(now)) throw new Error('periode tidak valid');
  return { now, start: now - days * 86400000 };
}

function directory(root, create) {
  let dir = path.resolve(root);
  for (const part of ['.claude', 'state', 'metrics']) {
    dir = path.join(dir, part);
    if (create) {
      try { fs.mkdirSync(dir, { mode: 0o700 }); }
      catch (err) { if (err.code !== 'EEXIST') throw err; }
    }
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isDirectory()) throw new Error('direktori metrik tidak aman');
  }
  return dir;
}

// Pulihkan kunci sisa proses terhenti. Jangan ambil alih bila PID masih hidup atau tak dapat diperiksa.
function recover(lock) {
  const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
  if (!stat || !stat.isDirectory() || Date.now() - stat.mtimeMs < 60000) return;
  const names = fs.readdirSync(lock);
  if (names.length === 1) {
    const pid = /^([1-9]\d*)-[a-f0-9-]{36}$/.exec(names[0])?.[1];
    if (!pid) return;
    try { process.kill(Number(pid), 0); return; }
    catch (error) { if (error.code !== 'ESRCH') return; }
    fs.unlinkSync(path.join(lock, names[0]));
  }
  if (names.length <= 1) fs.rmdirSync(lock);
}

// Penulis paralel menunggu sebentar. Jika penyimpanan sibuk, pemanggil utama tetap dapat lanjut.
function locked(dir, action) {
  const lock = path.join(dir, '.writer');
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 100; i++) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (i === 0) {
        try { recover(lock); } catch { /* penulis lain lebih dulu */ }
      }
      Atomics.wait(wait, 0, 0, 5);
      continue;
    }
    const owner = path.join(lock, process.pid + '-' + randomUUID());
    fs.writeFileSync(owner, '', { flag: 'wx', mode: 0o600 });
    try { return action(); } finally {
      fs.unlinkSync(owner);
      fs.rmdirSync(lock);
    }
  }
  return false;
}

function replace(file, lines) {
  if (!lines.length) return fs.unlinkSync(file);
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

const month = (row) => row.at.slice(0, 7) + '.jsonl';
const empty = () => ({ events: [], duplicates: 0, invalid: 0 });

// Satu lintasan untuk seluruh batch. Pertahankan baris asing/rusak, tetapi jangan pernah paparkan isinya.
// Retensi berlaku saat baca dan dibersihkan secara fisik pada penulisan berikutnya.
function scan(dir, { start, now }, incoming = []) {
  const result = empty();
  const seen = new Set();
  const files = new Map();
  const updates = new Map(incoming.filter((r) => r.source === 'transcript').map((r) => [r.id, r]));
  for (const name of fs.readdirSync(dir).sort()) {
    if (!/^\d{4}-(0[1-9]|1[0-2])\.jsonl$/.test(name)) continue;
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) {
      if (incoming.length) throw new Error('berkas metrik tidak aman');
      result.invalid++;
      continue;
    }
    const bucket = { lines: [], changed: false };
    files.set(name, bucket);
    for (let line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line) continue;
      let row;
      try { row = JSON.parse(line); } catch { /* dihitung sebagai baris rusak */ }
      if (!valid(row, true) || month(row) !== name) result.invalid++;
      else if (Date.parse(row.at) < start) {
        bucket.changed = true;
        continue;
      } else if (incoming.length || Date.parse(row.at) <= now) {
        if (updates.has(row.id)) {
          const next = enrich(row, updates.get(row.id));
          if (next) {
            line = JSON.stringify(next);
            bucket.changed = true;
          }
        }
        // Penulis lain mungkin sudah mencatat ID saat proses ini menunggu kunci.
        if (seen.has(row.id)) result.duplicates++;
        else result.events.push(row);
        seen.add(row.id);
      }
      if (incoming.length) bucket.lines.push(line);
    }
  }
  if (!incoming.length) {
    mergeSnapshots(dir, { start, now }, result, valid, enrich);
    return result;
  }
  for (const row of incoming) {
    const time = Date.parse(row.at);
    if (seen.has(row.id) || time < start || time > now) continue;
    seen.add(row.id);
    const name = month(row);
    const bucket = files.get(name) ?? { lines: [] };
    bucket.changed = true;
    bucket.lines.push(JSON.stringify(row));
    files.set(name, bucket);
  }
  for (const [name, bucket] of files) if (bucket.changed) replace(path.join(dir, name), bucket.lines);
  return true;
}

export function recordMetrics(root, cfg, events, clock = Date.now) {
  try {
    if (cfg.configError || cfg.metrics?.enabled === false) return false;
    if (!events.length) return true;
    const period = settings(cfg, clock);
    const version = isVersion(cfg.harness_version) ? cfg.harness_version : DEFAULT_CONFIG.harness_version;
    const incoming = events.map((event) => encode(event, version, period.now));
    const dir = directory(root, true);
    return locked(dir, () => scan(dir, period, incoming));
  } catch { return false; }
}

export const recordMetric = (root, cfg, event, clock) => recordMetrics(root, cfg, [event], clock);

export function readMetrics(root, cfg, clock = Date.now) {
  try {
    if (cfg.configError || cfg.metrics?.enabled === false) return empty();
    const dir = directory(root, false);
    return dir ? scan(dir, settings(cfg, clock)) : empty();
  } catch { return { ...empty(), invalid: 1 }; }
}

// Snapshot dengan dasar berbeda perlu dihitung ulang: format, pemetaan service, atau retensi berubah.
export function snapshotBasis(cfg) {
  const { service_agents: services = {}, path_agents: paths = {}, retention_days: days } = cfg.metrics ?? {};
  return metricHash(JSON.stringify([2, cfg.layout, cfg.services_dir, cfg.services, services, paths, days])).slice(0, 16);
}

// Mengembalikan status snapshot yang tersimpan, atau false. `current` memberi tahu apakah transkrip belum berubah sejak dibaca.
export function recordSession(root, cfg, session, { status, topic = UNASSIGNED, events, copied = false, parent, children, lost = [] }, at, current = () => false) {
  const now = Date.now();
  if (cfg.configError || !cfg.metrics.enabled || !cfg.metrics.auto_import) return false;
  const dir = directory(root, true);
  const version = isVersion(cfg.harness_version) ? cfg.harness_version : DEFAULT_CONFIG.harness_version;
  const rows = events.map((e) => encode(e, version, now));
  const head = { at: new Date(at).toISOString(), status, copied, parent, children, basis: snapshotBasis(cfg) };
  const context = { topic: metricHash(topic), lost: lost.map(({ task, agent }) => ({ task: metricHash(task), agent })), current };
  return locked(dir, () => saveSnapshot(dir, settings(cfg, now), metricHash(session), head, rows, context, replace, valid));
}
