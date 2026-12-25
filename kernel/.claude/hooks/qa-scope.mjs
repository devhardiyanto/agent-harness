// Alamat yang boleh dibuka soren-qa: lokal, terdaftar di qa.services, atau disebut user di pesannya sendiri.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readJson, writeAtomic } from './lib.mjs';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

// Bentuk host yang dibaca sama oleh semua pengurai URL. "\\", "@" dan spasi bisa mengalihkan tujuan.
const PLAIN_URL = /^https?:\/\/(?:\[[\da-f:]+\]|[\w.-]+)(?::\d+)?(?:[/?#][^\s\\]*)?$/i;

// URL http(s) lengkap tanpa kredensial, atau null.
export function webUrl(value) {
  try { return PLAIN_URL.test(value) ? new URL(value) : null; } catch { return null; }
}
// Apakah alamat ini di komputer sendiri?
export const isLocal = (url) => !!url && LOCAL.has(url.hostname);
const origin = (url) => (isLocal(url) ? `lokal:${url.port}` : url.origin);
const bare = (host) => host.toLowerCase().replace(/^www\./, '');

const stateFile = (root, session, kind) =>
  path.join(root, '.claude/state', `qa-${kind}-${createHash('sha256').update(String(session)).digest('hex').slice(0, 24)}.json`);
// Simpan status sesi secara utuh.
function save(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(value)); }

// Aplikasi menandai pesan user dengan origin "human", terminal dengan promptSource "typed" tanpa origin.
const byHuman = (row) => row.origin ? row.origin.kind === 'human' : row.promptSource === 'typed';
// Tempelan panjang (log, email, dokumen) bukan permintaan user untuk membuka alamat di dalamnya.
const ownWords = (text) => text.replace(/<(pasted_content|system-reminder)\b[^>]*>([\s\S]*?)<\/\1>/gi,
  (_, tag, body) => tag.toLowerCase() === 'pasted_content' && body.trim().length <= 300 ? body : ' ');
const FILE_NAME = /\.(?:md|js|mjs|ts|py|rs|sh|php|java|zip|sql|env|json|lock|log)$/;

// Apakah baris transkrip ini pesan user yang menyebut host itu?
function saidByUser(line, host) {
  if (!line.toLowerCase().includes(host)) return false;
  let row; try { row = JSON.parse(line); } catch { return false; }
  if (row.type !== 'user' || row.isSidechain || row.isMeta || row.isCompactSummary || !byHuman(row)) return false;
  const { content } = row.message ?? {};
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '';
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const words = ownWords(text);
  // Hanya awal tiap tautan yang dibaca. Alamat di dalam path atau query tautan lain tidak dihitung.
  const links = words.match(/https?:\/\/(?:\[[\da-f:]+\])?[^\s"'`<>*|,;…()[\]]*/gi) ?? [];
  const START = /^https?:\/\/(\[[\da-f:]+\]|[\w.-]*[\da-z-])(?::\d+)?(?=$|[/?#]|[.:!}_~]+$)/i;
  if (links.some((link) => bare(START.exec(link)?.[1] ?? '') === host)) return true;
  // "README.md" dan kata tunggal baru dihitung sebagai alamat bila ditulis dengan http(s)://.
  if (!host.includes('.') || FILE_NAME.test(host)) return false;
  return new RegExp(`(?:^|[^\\w.@/=-])(?:www\\.)?${escaped}(?![\\w-]|\\.\\w)`, 'i').test(words.replace(/https?:\/\/\S+/gi, ' '));
}

// Apakah user menyebut host ini di sesi berjalan? Yang sudah ditemukan disimpan.
export function mentioned(root, payload, url) {
  const host = bare(url.hostname);
  const file = stateFile(root, payload.session_id, 'hosts');
  const known = readJson(file, []);
  if (known.includes(host)) return true;
  let found = false;
  try { found = fs.readFileSync(payload.transcript_path, 'utf8').split('\n').some((line) => saidByUser(line, host)); } catch { return false; }
  if (found) save(file, [...known, host]);
  return found;
}

// Service di qa.services dengan alamat ini. localhost dan 127.0.0.1 dianggap sama.
export const servicesFor = (cfg, url) =>
  Object.values(cfg.qa?.services ?? {}).filter((s) => webUrl(s?.url) && origin(webUrl(s.url)) === origin(url));

// 'write' | 'read' | null. Izin menulis hanya dari qa.services.<svc>.write untuk alamat yang sama persis.
export function access(root, cfg, payload, url) {
  const entry = servicesFor(cfg, url);
  if (entry.some((s) => s.write === true)) return 'write';
  return entry.length || isLocal(url) || mentioned(root, payload, url) ? 'read' : null;
}

// Alasan menolak kunjungan ke alamat ini, atau null.
export function visitReason(root, cfg, payload, url, write = false) {
  const level = url && access(root, cfg, payload, url);
  if (!level) return 'alamat ini belum disebut user di sesi ini dan tidak terdaftar di qa.services. Minta user menyebut alamatnya di chat (T-14).';
  return write && level !== 'write' ? 'uji tulis belum diizinkan untuk alamat ini. Catat BELUM DIUJI. User mengizinkannya lewat qa.services.<svc>.write (T-14).' : null;
}

// Tab yang pernah membuka alamat luar tetap hanya-lihat, karena klik dan "back" tidak membawa URL.
const tabsFile = (root, payload) => stateFile(root, payload.session_id, 'tabs');
export function markTab(root, payload, tab, open) {
  const tabs = readJson(tabsFile(root, payload), {});
  if (tabs[tab] === false) return;
  tabs[tab] = open;
  save(tabsFile(root, payload), tabs);
}
// Apakah tab ini hanya pernah membuka alamat yang boleh ditulis?
export const tabOpen = (root, payload, tab) => readJson(tabsFile(root, payload), {})[tab] === true;
