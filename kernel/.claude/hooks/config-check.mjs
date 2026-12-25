import fs from 'node:fs';
import path from 'node:path';
import { SECRET_FILE, posix } from './lib.mjs';
import { isLocal, webUrl } from './qa-scope.mjs';

// Objek biasa, bukan null atau daftar.
export const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const folder = (v) => text(v) && v.split('/').every((s) =>
  s !== '.' && s !== '..' && s.trim() === s && /^[\p{L}\p{N}_. -]+$/u.test(s));
const service = (v) => folder(v) && !v.includes('/');
const list = (v) => Array.isArray(v) && v.every(text);
const positive = [(v) => Number.isInteger(v) && v > 0, 'bilangan bulat positif'];
const boolean = [(v) => typeof v === 'boolean', 'boolean'];
const string = [(v) => typeof v === 'string', 'string'];
const choices = (...values) => [(v) => values.includes(v), 'salah satu dari ' + values.join(', ')];
const specialists = new Set(['nikola-be', 'hana-fe', 'freya-dba', 'kofi-ops']);
const assignments = (check) => (v) => record(v) && Object.entries(v).every(([key, agent]) => check(key) && specialists.has(agent));
function servicePath(key) {
  const [svc, ...parts] = key.split('/');
  return service(svc) && parts.length > 0 && parts.every((s) =>
    s !== '.' && s !== '..' && s.trim() === s && /^[\p{L}\p{N}_. @+()\[\]-]+$/u.test(s));
}
// Nama user uji → path berkas di ~/.secrets. Path tidak bisa keluar dari folder itu.
const tokens = (v) => record(v) && Object.entries(v).every(([user, file]) => /^[\w-]+$/.test(user)
  && typeof file === 'string' && /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/.test(file));
// start, accounts dan login_ref hanya berlaku lokal: harness tidak menyalakan atau login ke server lain.
function qaService(s) {
  if (!record(s) || !webUrl(s.url) || ![undefined, true, false].includes(s.write) || !(s.tokens === undefined || tokens(s.tokens))) return false;
  const localOnly = [[s.start, text], [s.accounts, list], [s.login_ref, (v) => text(v) && !SECRET_FILE.test(posix(v)) && !/(^|\/)\.secrets(\/|$)/.test(posix(v))]].filter(([v]) => v !== undefined);
  return localOnly.every(([v, valid]) => valid(v)) && (!localOnly.length || isLocal(webUrl(s.url)));
}
const schema = {
  'metrics.enabled': boolean,
  'metrics.auto_import': boolean,
  'metrics.retention_days': [(v) => Number.isInteger(v) && v >= 1 && v <= 3650, 'bilangan bulat 1–3650'],
  'metrics.service_agents': [assignments(service), 'pemetaan nama service ke spesialis'],
  'metrics.path_agents': [assignments(servicePath), 'pemetaan service/path relatif ke spesialis'],
  'qa.services': [(v) => record(v) && Object.entries(v).every(([key, s]) => service(key) && qaService(s)),
    'objek service → {"url": "http://localhost:<port>", "write": true|false}; tokens berisi {"<user>": "<berkas di ~/.secrets>"}; start, accounts dan login_ref hanya untuk alamat lokal'],
  services_dir: [(v) => folder(v) && !['.git', '.claude'].includes(v.split('/')[0]), 'path folder relatif yang valid'],
  services: [(v) => Array.isArray(v) && v.every(service), 'daftar nama service'],
  layout: choices('single', 'multi-repo'),
  root_branch: [text, 'teks tidak kosong'],
  protected_branches: [list, 'daftar nama cabang'], deny_commands: [list, 'daftar pola perintah'],
  'git.host': [text, 'teks tidak kosong'], 'git.default_account': [(v) => v === null || text(v), 'teks tidak kosong atau null'],
  'git.services': [(v) => record(v) && Object.values(v).every(text), 'objek berisi nama akun'],
  'tui.statusline': boolean, 'tui.max_width': positive,
  'tui.theme': choices('kapsul', 'tenang', 'kontras', 'mono'),
  'tui.background': choices('dark', 'light'),
  'second_opinion.model': string, 'second_opinion.model_task': string, 'second_opinion.model_audit': string,
  'update.autoPush': boolean, 'second_opinion.agy': boolean,
  'second_opinion.allow_paths': [(v) => record(v) && Object.values(v).every(list), 'objek berisi daftar path'],
  'second_opinion.timeout_s': positive, 'second_opinion.max_kb': positive,
  'learn.memory_chars': positive, 'learn.user_chars': positive,
  'learn.fact_unused_days': positive, 'learn.skill_unused_days': positive,
  'knowledge_check.stale_commits': positive,
  'knowledge_check.baseline': [(v) => record(v) && Object.values(v).every(text), 'objek service → branch, mis. {"api": "production"}'],
};

const name = 'harness.config.json';

// Hook tetap memakai aturan khusus saat kunci lain gagal validasi skema.
export function readConfig(root) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return {};
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${name} tidak bisa dibaca (${error.message})`); }
  if (!record(data)) throw new Error(`${name} harus berupa objek JSON`);
  return data;
}

// Tetap izinkan konfigurasi parsial dan kunci tambahan dari versi lain.
export function checkedConfig(root) {
  const data = readConfig(root);
  for (const [key, [valid, expected]] of Object.entries(schema)) {
    const [section, field] = key.split('.');
    if (!(section in data)) continue;
    if (field && !record(data[section])) throw new Error(`${name} → ${section} harus berupa objek`);
    const value = field ? data[section][field] : data[section];
    if (value !== undefined && !valid(value)) throw new Error(`${name} → ${key} harus ${expected}.`);
  }
  return data;
}
