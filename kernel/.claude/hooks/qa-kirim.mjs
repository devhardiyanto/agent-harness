// Pengirim permintaan API untuk QA: membaca daftar permintaan dari berkas, mengirim, dan menyimpan bukti di sebelahnya.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { servicesFor, webUrl } from './qa-scope.mjs';

const FIELDS = new Set(['nama', 'metode', 'url', 'header', 'json', 'form', 'teks', 'simpan', 'ulang', 'serentak']);
const MAX = 100;
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textMap = (v) => record(v) && Object.values(v).every((x) => ['string', 'number'].includes(typeof x));
const VARIABLE = /\{\{\s*([^{}]+?)\s*\}\}/g;

// Daftar permintaan yang sah beserta sidik isinya. Melempar kalimat yang menyebut perbaikannya.
export function readPlan(file) {
  let text; let data;
  try { text = fs.readFileSync(file, 'utf8'); data = JSON.parse(text); } catch (e) { throw new Error(`berkas permintaan tidak terbaca: ${e.message}`); }
  const list = data?.permintaan;
  if (!Array.isArray(list) || !list.length) throw new Error('isi berkas: {"permintaan": [{"nama": "...", "url": "http://..."}]}');
  const requests = list.map((r, i) => {
    const at = `permintaan ke-${i + 1}`;
    if (!record(r)) throw new Error(`${at} harus objek`);
    const unknown = Object.keys(r).find((k) => !FIELDS.has(k));
    if (unknown) throw new Error(`${at}: "${unknown}" tidak dikenal. Pakai ${[...FIELDS].join(', ')}`);
    const url = webUrl(r.url);
    if (!url) throw new Error(`${at}: tulis URL lengkap. Host tidak boleh berupa variabel`);
    const bodies = ['json', 'form', 'teks'].filter((k) => r[k] !== undefined);
    const method = String(r.metode ?? (bodies.length ? 'POST' : 'GET')).toUpperCase();
    const fits = bodies.length ? bodies.length === 1 && !/^(?:GET|HEAD)$/.test(method) : true;
    if (!/^[A-Z]+$/.test(method) || !fits) throw new Error(`${at}: satu isi saja (json, form, atau teks), dan tidak untuk GET atau HEAD`);
    const wrong = ['header', 'form', 'simpan'].find((k) => r[k] !== undefined && !textMap(r[k]));
    if (wrong) throw new Error(`${at}: ${wrong} harus objek berisi teks`);
    const repeat = r.ulang ?? 1;
    if (!Number.isInteger(repeat) || repeat < 1) throw new Error(`${at}: ulang harus bilangan bulat positif`);
    // Header ini membuat server memperlakukan GET sebagai metode lain. Banyak ulangan membebani server.
    const heavy = r.serentak || repeat > 5 || Object.keys(r.header ?? {}).some((k) => /method/i.test(k));
    return { ...r, target: url, method, repeat, writes: !!heavy || !['GET', 'HEAD', 'OPTIONS'].includes(method) };
  });
  if (requests.reduce((n, r) => n + r.repeat, 0) > MAX) throw new Error(`maksimal ${MAX} permintaan per berkas`);
  return { requests, hash: createHash('sha256').update(text).digest('hex').slice(0, 32) };
}

// Izin sekali pakai dari guard. Isi berkas yang berubah sesudahnya tidak ikut diizinkan.
export const permitFile = (root, hash) => path.join(root, '.claude/state', `qa-izin-${hash}`);

// Nilai {{...}}: hasil "simpan", {{rahasia:nama}} dari ~/.secrets, atau {{login_ref}}. Hanya untuk service terdaftar.
function valueOf(name, saved, service, root) {
  if (!service) throw new Error(`{{${name}}} hanya dikirim ke alamat di qa.services`);
  if (Object.hasOwn(saved, name)) return saved[name];
  const secret = /^rahasia:([\w.-]+)$/.exec(name)?.[1];
  if (!secret && name !== 'login_ref') throw new Error(`{{${name}}} belum tersimpan dari permintaan sebelumnya`);
  if (!secret && !service.login_ref) throw new Error('login_ref belum diatur di qa.services');
  const value = fs.readFileSync(secret ? path.join(os.homedir(), '.secrets', secret) : path.resolve(root, service.login_ref), 'utf8').trim();
  if (!value || value.includes('\n')) throw new Error(`{{${name}}} harus berisi tepat satu baris`);
  return value;
}
const decode = (v) => { try { return decodeURIComponent(v); } catch { return v; } };

// Ambil nilai dari jawaban: "data.token", "header:x-id", atau "cookie:XSRF-TOKEN".
function pick(from, response, body, jar) {
  const [, kind, key] = /^(header|cookie):(.+)$/.exec(from) ?? [];
  if (kind === 'header') return response.headers.get(key);
  if (kind === 'cookie') return jar[key] === undefined ? undefined : decode(jar[key]);
  try { return from.split('.').reduce((v, k) => v?.[k], JSON.parse(body)); } catch { return undefined; }
}

// Kirim berurutan (atau serentak per permintaan) dan kembalikan bukti tanpa nilai rahasia.
export async function sendPlan(root, cfg, plan) {
  const saved = {}; const jars = {}; const hidden = new Set(); const results = [];
  const mask = (text) => [...hidden].sort((a, b) => b.length - a.length).reduce((t, v) => t.split(JSON.stringify(v).slice(1, -1)).join('***'), text);
  for (const r of plan.requests) {
    const service = servicesFor(cfg, r.target)[0];
    const jar = jars[r.target.hostname] ??= {};
    const fill = (value, encode = (v) => v) => {
      if (Array.isArray(value)) return value.map((v) => fill(v));
      if (record(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
      return typeof value !== 'string' ? value : value.replace(VARIABLE, (_, name) => {
        const v = String(valueOf(name, saved, service, root));
        if (!Object.hasOwn(saved, name)) hidden.add(v);
        return encode(v);
      });
    };
    const send = async (turn) => {
      const start = performance.now();
      const row = { nama: r.nama ?? '', permintaan: `${r.method} ${r.url}`, ke: turn };
      try {
        const url = new URL(fill(r.url, encodeURIComponent));
        if (url.origin !== r.target.origin) throw new Error('alamat berubah setelah variabel diisi');
        const headers = new Headers(fill(r.header ?? {}));
        const cookies = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
        if (cookies && !headers.has('cookie')) headers.set('cookie', cookies);
        if (r.json !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
        const body = r.json !== undefined ? JSON.stringify(fill(r.json)) : r.form ? new URLSearchParams(fill(r.form)) : r.teks === undefined ? undefined : fill(String(r.teks));
        const response = await fetch(url, { method: r.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(30000) });
        const text = await response.text();
        for (const c of response.headers.getSetCookie()) {
          const [, key, value] = /^([^=;]+)=([^;]*)/.exec(c) ?? [];
          if (key) { jar[key.trim()] = value; if (value.length > 7) hidden.add(value).add(decode(value)); }
        }
        for (const [name, from] of Object.entries(r.simpan ?? {})) {
          const value = pick(from, response, text, jar);
          if (value === undefined || value === null) { row.simpan = `${name} tidak ditemukan di ${from}`; continue; }
          saved[name] = value;
          if (String(value).length > 7) hidden.add(String(value));
        }
        Object.assign(row, { status: response.status, ms: Math.round(performance.now() - start), header: Object.fromEntries(response.headers), isi: text.slice(0, 20000) });
      } catch (e) { Object.assign(row, { status: 'galat', ms: Math.round(performance.now() - start), isi: e.cause?.code ?? e.message }); }
      results.push(row);
    };
    const turns = Array.from({ length: r.repeat }, (_, i) => i + 1);
    if (r.serentak) await Promise.all(turns.map(send)); else for (const t of turns) await send(t);
  }
  return JSON.parse(mask(JSON.stringify(results)));
}
