import { AGENTS } from './metrics-store.mjs';

const specialists = new Set(AGENTS.filter((name) => !['main', 'agy', 'unknown'].includes(name)));
// Nama subagent_type yang diganti pada 2.0.4 (1c0e646). Sebutan informal di prompt tidak ikut dipetakan.
const aliases = new Map([
  ['backend', 'nikola-be'], ['frontend', 'hana-fe'], ['devops', 'kofi-ops'],
  ['dba', 'freya-dba'], ['reviewer', 'lucia-rv'],
]);
const builtins = new Set(['general-purpose', 'explore', 'plan', 'claude-code-guide', 'statusline-setup', 'bash']);
const pluginRole = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*(?::[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)+$/;
const unknown = (kind) => ({ agent: 'unknown', kind });

// Jangan paparkan nama agent kustom. Namespace plugin tidak menjamin identitas spesialis di dalamnya.
export function classifyRole(name) {
  if (name == null) return unknown('missing');
  if (typeof name !== 'string') return unknown('unrecognized');
  const label = name.trim();
  if (!label) return unknown('missing');
  if (!/^[a-zA-Z0-9_.:-]+$/.test(label)) return unknown('unrecognized');
  const key = label.toLowerCase();
  if (specialists.has(key)) return { agent: key, kind: 'specialist' };
  if (aliases.has(key)) return { agent: aliases.get(key), kind: 'alias' };
  if (builtins.has(key)) return unknown('builtin');
  if (pluginRole.test(key)) return unknown('plugin');
  return unknown('unrecognized');
}

// Orkestrator dan opini eksternal bisa menjadi pelaku aktivitas tanpa menjadi spesialis harness.
export function role(name) {
  return name === 'main' || name === 'agy' ? name : classifyRole(name).agent;
}
