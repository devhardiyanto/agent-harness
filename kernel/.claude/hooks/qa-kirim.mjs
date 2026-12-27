// Pengirim permintaan API untuk QA: membaca daftar permintaan dari berkas, mengirim, dan menyimpan bukti di sebelahnya.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { record } from './config-check.mjs';
import { servicesFor, webUrl } from './qa-scope.mjs';

const FIELDS = new Set(['nama', 'metode', 'url', 'header', 'json', 'form', 'teks', 'simpan', 'ulang', 'serentak']);
const MAX = 100;
const textMap = (v) => record(v) && Object.values(v).every((x) => ['string', 'number'].includes(typeof x));
// Baris header utuh, mis. "Authorization:Bearer x". Token yang memuat titik dua, mis. "123:abc", tidak ikut.
const HEADER_LINE = /^(?:(?:cookie|set-cookie|x-[\w-]+|[\w-]*(?:token|key|secret|auth|authorization|session|session-id))\s*:|[a-z][\w-]*\s*:\s)/i;
const VARIABLE = /\{\{\s*([^{}]+?)\s*\}\}/g;

// Daftar permintaan yang sah beserta sidik isinya. Melempar kalimat yang menyebut perbaikannya.
export function readPlan(file) {
  let text; let data;
  try { text = fs.readFileSync(file, 'utf8'); data = JSON.parse(text); } catch (e) { throw new Error(`berkas permintaan tidak terbaca: ${e.message}`); }
  const list = data?.permintaan;
  if (!Array.isArray(list) || !list.length) throw new Error('isi berkas: {"permintaan": [{"nama": "...", "url": "http://..."}]}');
  const turns = {};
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
    const place = url.origin + url.pathname;
    turns[place] = (turns[place] ?? 0) + repeat;
    const heavy = !!r.serentak || turns[place] > 5 || Object.keys(r.header ?? {}).some((k) => /method/i.test(k));
    return { ...r, target: url, method, repeat, heavy, writes: heavy || !['GET', 'HEAD', 'OPTIONS'].includes(method) };
  });
  if (requests.reduce((n, r) => n + r.repeat, 0) > MAX) throw new Error(`maksimal ${MAX} permintaan per berkas`);
  return { requests, hash: createHash('sha256').update(text).digest('hex').slice(0, 32) };
}

// Izin sekali pakai dari guard. Isi berkas yang berubah sesudahnya tidak ikut diizinkan.
export const permitFile = (root, hash) => path.join(root, '.claude/state', `qa-izin-${hash}`);

// Isi satu berkas di ~/.secrets. Bila service punya daftar tokens, hanya nama user di daftar itu yang dilayani.
function secretOf(name, tokens) {
  if (tokens && !Object.hasOwn(tokens, name)) throw new Error(`{{rahasia:${name}}} tidak terdaftar untuk service ini. Yang ada: ${Object.keys(tokens).join(', ')}`);
  const file = tokens ? tokens[name] : name;
  try { return fs.readFileSync(path.join(os.homedir(), '.secrets', file), 'utf8'); } catch { throw new Error(`~/.secrets/${file} tidak terbaca. Minta user membuatnya`); }
}

// Izin rahasia untuk satu alamat. Beberapa service di alamat yang sama digabung, dan satu daftar tokens saja sudah membatasi semuanya.
function credentials(services) {
  if (!services.length) return null;
  const lists = services.flatMap((s) => (s.tokens ? [s.tokens] : []));
  const all = lists.flatMap(Object.entries);
  const clashes = all.filter(([user, file]) => all.some(([u, f]) => u === user && f !== file)).map(([user]) => user);
  return { login_ref: services.find((s) => s.login_ref)?.login_ref, tokens: lists.length ? Object.fromEntries(all) : undefined, clashes };
}

// Bagian rahasia dari isi berkas: utuh, tanpa skema atau nama di depannya seperti "Bearer " dan "nama:", dan tiap nilai cookie dengan atau tanpa kutip.
function secretParts(v) {
  const cookies = [...v.matchAll(/=("?)([^;]*?)\1\s*(?:;|$)/g)].map((m) => m[2]);
  // Potongan yang sangat pendek akan menyamarkan huruf biasa di bukti.
  const parts = [v.replace(/^[\w-]+\s+/, ''), v.replace(/^[\w-]+\s*:\s*/, ''), ...cookies].filter((part) => part.length > 3);
  return [v, ...parts].flatMap((part) => [part, decode(part)]);
}

// Nilai {{...}}: hasil "simpan", {{rahasia:nama}} dari ~/.secrets, atau {{login_ref}}. Hanya untuk service terdaftar.
function valueOf(name, saved, service, root) {
  if (!service) throw new Error(`{{${name}}} hanya dikirim ke alamat di qa.services`);
  if (Object.hasOwn(saved, name)) return saved[name];
  const secret = /^rahasia:([\w.-]+)$/.exec(name)?.[1];
  if (!secret && name !== 'login_ref') throw new Error(`{{${name}}} belum tersimpan dari permintaan sebelumnya`);
  if (secret && service.clashes.includes(secret)) throw new Error(`user "${secret}" menunjuk berkas berbeda di dua service dengan alamat yang sama. Samakan di qa.services`);
  if (!secret && !service.login_ref) throw new Error('login_ref belum diatur di qa.services');
  const value = (secret ? secretOf(secret, service.tokens) : fs.readFileSync(path.resolve(root, service.login_ref), 'utf8')).trim();
  if (!value || value.includes('\n')) throw new Error(`{{${name}}} harus berisi tepat satu baris`);
  if (secret && HEADER_LINE.test(value)) throw new Error(`berkas untuk {{${name}}} berisi baris header utuh. Minta user menyisakan nilainya saja, tanpa nama header`);
  return value;
}
// Isi jawaban sebagai JSON bila bisa, atau teks apa adanya.
const parse = (text) => { try { return JSON.parse(text); } catch { return text; } };
// Nilai cookie tanpa escape URL. Escape yang rusak dibiarkan.
const decode = (v) => { try { return decodeURIComponent(v); } catch { return v; } };

// Ambil nilai dari jawaban: "data.token", "header:x-id", atau "cookie:XSRF-TOKEN".
function pick(from, response, body, jar) {
  const [, kind, key] = /^(header|cookie):(.+)$/.exec(from) ?? [];
  if (kind === 'header') return response.headers.get(key);
  if (kind === 'cookie') return jar[key] === undefined ? undefined : decode(jar[key]);
  return from.split('.').reduce((v, k) => v?.[k], parse(body));
}

const CREDENTIAL = /token|jwt|otp|password|passwd|sandi|secret|api_?key|authorization|cookie/i;
const SENSITIVE = new RegExp(`${CREDENTIAL.source}|session`, 'i');

// Samarkan nilai rahasia per teks, sebelum menjadi JSON, supaya bentuk escape apa pun ikut tersamar.
function mask(value, hidden, sensitive = false, validation = false) {
  if (Array.isArray(value)) return value.map((v) => mask(v, hidden, sensitive));
  if (record(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => {
      // Daftar pesan di bawah errors.<field> bukan rahasia, walau nama fieldnya password.
      if (validation && Array.isArray(v) && v.every((m) => typeof m === 'string')) return [k, mask(v, hidden)];
      const own = (v !== null && typeof v === 'object' ? CREDENTIAL : SENSITIVE).test(k) && !/count$/i.test(k);
      const inner = /session/i.test(k) && record(v) && v.id !== undefined ? { ...v, id: '***' } : v;
      return [k, mask(inner, hidden, sensitive || own, /^errors$/i.test(k))];
    }));
  }
  if (value === null || typeof value === 'boolean') return value;
  if ((sensitive && value) || (typeof value === 'number' && hidden.includes(String(value)))) return '***';
  if (typeof value === 'number') return value;
  return hidden.reduce((text, v) => text.split(v).join('***'), value);
}

// Kirim berurutan (atau serentak per permintaan) dan kembalikan bukti tanpa nilai rahasia.
export async function sendPlan(root, cfg, plan) {
  const saved = {}; const jars = {}; const hidden = new Set(); const results = [];
  for (const r of plan.requests) {
    const service = credentials(servicesFor(cfg, r.target));
    // Cookie dipisah per alamat dan user, supaya sesi satu user tidak terbawa ke service lain, user lain, atau kasus tanpa login.
    const names = [...JSON.stringify([r.url, r.header]).matchAll(VARIABLE)].map((m) => m[1]);
    const users = [...new Set(names.filter((name) => name.startsWith('rahasia:')))].sort();
    // Header Cookie yang ditulis sendiri, termasuk yang kosong, tidak memakai dan tidak mengganti sesi tersimpan.
    const own = Object.keys(r.header ?? {}).some((k) => /^cookie$/i.test(k));
    const jar = own ? {} : jars[[r.target.origin, ...users].join(' ')] ??= {};
    const fill = (value, encode = (v) => v) => {
      if (Array.isArray(value)) return value.map((v) => fill(v));
      if (record(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
      return typeof value !== 'string' ? value : value.replace(VARIABLE, (_, name, at) => {
        // Berkas boleh berisi token saja atau sudah diawali "Bearer ".
        const bearer = /bearer\s+$/i.test(value.slice(0, at)) ? /^bearer\s+/i : '';
        const v = String(valueOf(name, saved, service, root)).replace(bearer, '');
        if (!Object.hasOwn(saved, name)) secretParts(v).forEach((part) => hidden.add(part));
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
        if (cookies && !own) headers.set('cookie', cookies);
        if (r.json !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
        const body = r.json !== undefined ? JSON.stringify(fill(r.json)) : r.form ? new URLSearchParams(fill(r.form)) : r.teks === undefined ? undefined : fill(String(r.teks));
        const response = await fetch(url, { method: r.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(30000) });
        const text = await response.text();
        for (const c of response.headers.getSetCookie()) {
          const [, key, value] = /^\s*([^=;\s]+)\s*=([^;]*)/.exec(c) ?? [];
          if (!key) continue;
          const expires = /;\s*expires=([^;]+)/i.exec(c)?.[1];
          if (/;\s*max-age=(?:0|-)/i.test(c) || Date.parse(expires) < Date.now()) { delete jar[key]; continue; }
          jar[key] = value;
          if (value.length > 7) hidden.add(value).add(decode(value));
        }
        for (const [name, from] of Object.entries(r.simpan ?? {})) {
          const value = pick(from, response, text, jar);
          if (value === undefined || value === null) { row.simpan = `${name} tidak ditemukan di ${from}`; continue; }
          saved[name] = value;
          if (String(value).length > 7) hidden.add(String(value));
        }
        Object.assign(row, { status: response.status, ms: Math.round(performance.now() - start), header: Object.fromEntries(response.headers), isi: parse(text) });
      } catch (e) { Object.assign(row, { status: 'galat', ms: Math.round(performance.now() - start), isi: e.cause?.code ?? e.message }); }
      results.push(row);
    };
    const turns = Array.from({ length: r.repeat }, (_, i) => i + 1);
    if (r.serentak) await Promise.all(turns.map(send)); else for (const t of turns) await send(t);
  }
  // Server dapat menggemakan nilai dalam bentuk escape JSON atau URL.
  const forms = new Set([...hidden].flatMap((v) => [v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v)]));
  const longestFirst = [...forms].sort((a, b) => b.length - a.length);
  return results.map((row) => ({ ...row, header: mask(row.header ?? {}, longestFirst), isi: mask(row.isi, longestFirst) }));
}
