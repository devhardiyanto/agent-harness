// Alamat yang boleh dibuka soren-qa: lokal, terdaftar di qa.services, atau disebut user di pesannya sendiri.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeAtomic } from './lib.mjs';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export function webUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
  } catch { return null; }
}
export const isLocal = (url) => !!url && LOCAL.has(url.hostname);
const bare = (host) => host.toLowerCase().replace(/^www\./, '');

const stateFile = (root, session, kind) =>
  path.join(root, '.claude/state', `qa-${kind}-${createHash('sha256').update(String(session)).digest('hex').slice(0, 24)}.json`);
function load(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function save(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(value)); }

// Aplikasi menandai pesan user dengan origin "human", terminal dengan promptSource "typed" tanpa origin.
// Laporan agent, sesi lain, dan isi halaman tidak bertanda itu, jadi tidak bisa membuka alamat baru.
const byHuman = (row) => row.origin ? row.origin.kind === 'human' : row.promptSource === 'typed';
// Tempelan panjang (log, email, dokumen) bukan permintaan user untuk membuka alamat di dalamnya.
const ownWords = (text) => text.replace(/<(pasted_content|system-reminder)\b[^>]*>([\s\S]*?)<\/\1>/gi,
  (_, tag, body) => tag.toLowerCase() === 'pasted_content' && body.trim().length <= 300 ? body : ' ');
function saidByUser(line, host) {
  if (!line.toLowerCase().includes(host)) return false;
  let row; try { row = JSON.parse(line); } catch { return false; }
  if (row.type !== 'user' || row.isSidechain || row.isMeta || row.isCompactSummary || !byHuman(row)) return false;
  const { content } = row.message ?? {};
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '';
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\w.@-])(?:www\\.)?${escaped}(?![\\w-]|\\.\\w)`, 'i').test(ownWords(text));
}

export function mentioned(root, payload, url) {
  const host = bare(url.hostname);
  const file = stateFile(root, payload.session_id, 'hosts');
  const known = load(file, []);
  if (known.includes(host)) return true;
  let found = false;
  try { found = fs.readFileSync(payload.transcript_path, 'utf8').split('\n').some((line) => saidByUser(line, host)); } catch { return false; }
  if (found) save(file, [...known, host]);
  return found;
}

// 'write' | 'read' | null. Izin menulis hanya dari qa.services.<svc>.write untuk alamat yang sama persis.
export function access(root, cfg, payload, url) {
  const entry = Object.values(cfg.qa?.services ?? {}).filter((s) => webUrl(s?.url)?.origin === url.origin);
  if (entry.some((s) => s.write === true)) return 'write';
  return entry.length || isLocal(url) || mentioned(root, payload, url) ? 'read' : null;
}

// Tab yang pernah membuka alamat luar tetap hanya-lihat, karena klik dan "back" tidak membawa URL.
const tabsFile = (root, payload) => stateFile(root, payload.session_id, 'tabs');
export function markTab(root, payload, tab, open) {
  const tabs = load(tabsFile(root, payload), {});
  if (tabs[tab] === false) return;
  tabs[tab] = open;
  save(tabsFile(root, payload), tabs);
}
export const tabOpen = (root, payload, tab) => load(tabsFile(root, payload), {})[tab] === true;
