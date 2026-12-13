import fs from 'node:fs';
import path from 'node:path';

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const folder = (v) => text(v) && v.split('/').every((s) =>
  s !== '.' && s !== '..' && s.trim() === s && /^[\p{L}\p{N}_. -]+$/u.test(s));
const service = (v) => folder(v) && !v.includes('/');
const list = (v) => Array.isArray(v) && v.every(text);
const positive = (v) => Number.isInteger(v) && v > 0;
const schema = {
  services_dir: (v) => folder(v) && !['.git', '.claude'].includes(v.split('/')[0]), services: (v) => Array.isArray(v) && v.every(service),
  layout: (v) => ['single', 'multi-repo'].includes(v),
  root_branch: text, protected_branches: list, deny_commands: list,
  'git.host': text, 'git.default_account': (v) => v === null || text(v),
  'git.services': (v) => record(v) && Object.values(v).every(text),
  'tui.statusline': (v) => typeof v === 'boolean',
  'second_opinion.model': (v) => typeof v === 'string',
  'second_opinion.model_task': (v) => typeof v === 'string',
  'second_opinion.model_audit': (v) => typeof v === 'string',
  'update.autoPush': (v) => typeof v === 'boolean',
  'second_opinion.agy': (v) => typeof v === 'boolean',
  'second_opinion.allow_paths': (v) => record(v) && Object.values(v).every(list),
  'second_opinion.timeout_s': positive, 'second_opinion.max_kb': positive,
  'learn.memory_chars': positive, 'learn.user_chars': positive,
  'knowledge_check.stale_commits': positive,
};

// Tetap izinkan konfigurasi parsial dan kunci tambahan dari versi lain.
export function checkedConfig(root) {
  const name = 'harness.config.json';
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return {};
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${name} tidak bisa dibaca (${error.message})`); }
  if (!record(data)) throw new Error(`${name} harus berupa objek JSON`);
  for (const [key, valid] of Object.entries(schema)) {
    const [section, field] = key.split('.');
    if (!(section in data)) continue;
    if (field && !record(data[section])) throw new Error(`${name} → ${section} harus berupa objek`);
    const value = field ? data[section][field] : data[section];
    if (value !== undefined && !valid(value)) throw new Error(`${name} → ${key} tidak valid. Periksa tipe dan nilainya.`);
  }
  return data;
}
