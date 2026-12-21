// Data yang tidak tersedia tetap dibedakan dari angka nol.
export const usageFields = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
export const identities = ['specialist', 'alias', 'builtin', 'plugin', 'missing', 'unrecognized'];
export const categories = ['source', 'documentation', 'metadata', 'other'];

export function breakdown(kinds, rows = [], field) {
  const result = Object.fromEntries(kinds.map((key) => [key, 0]));
  for (const row of rows) if (Object.hasOwn(result, row[field])) result[row[field]]++;
  return result;
}

export function usageCounts(raw) {
  const values = {};
  for (const key of usageFields) {
    if (Number.isSafeInteger(raw[key]) && raw[key] >= 0) values[key] = raw[key];
  }
  if (Object.keys(values).length) return values;
}

export const newDedup = () => ({ message: 0, tool: 0, overlap: 0, conflict: 0 });

// Catatan yang tidak lengkap dapat saling melengkapi. Jangan jumlahkan ulang pembaruan streaming.
// Bila nilainya bertentangan, pertahankan bukti pertama dan tandai konflik.
export function insertEvent(ctx, event, overlap = false) {
  const first = ctx.events.get(event.id);
  if (!first) {
    ctx.events.set(event.id, event);
    return;
  }
  const fields = ['status', 'category', 'duration_ms', ...usageFields];
  const conflict = fields.some((k) => first[k] !== undefined && event[k] !== undefined && first[k] !== event[k]);
  if (!conflict && event.type === 'usage') {
    for (const key of usageFields) if (event[key] !== undefined) first[key] ??= event[key];
  }
  if (conflict) ctx.dedup.conflict++;
  else if (overlap) ctx.dedup.overlap++;
  else if (['usage', 'message'].includes(event.type)) ctx.dedup.message++;
  else ctx.dedup.tool++;
}

export function diagnostics() {
  return {
    dedup: newDedup(), identities: breakdown(identities), writes: breakdown(categories),
    lifecycle: breakdown(['completed', 'failed', 'timeout', 'cancelled', 'running', 'unverified']),
    cache: { read: null, creation: null },
  };
}

export function addCounts(report, event) {
  if (event.type === 'link') report.identities[event.identity]++;
  if (event.type === 'activity') {
    report.activity[event.status]++;
    if (event.status === 'write') report.writes[event.category]++;
  }
  if (event.type !== 'usage') return;
  const add = (obj, key, n) => { if (n !== undefined) obj[key] = (obj[key] ?? 0) + n; };
  add(report.tokens, 'input', event.input_tokens);
  add(report.tokens, 'output', event.output_tokens);
  add(report.cache, 'read', event.cache_read_input_tokens);
  add(report.cache, 'creation', event.cache_creation_input_tokens);
}

// Saat impor ulang hanya tambahkan bukti yang belum tersedia pada catatan versi lama.
export function enrich(old, update) {
  if (!update || old.source !== 'transcript' || update.source !== 'transcript' || old.at !== update.at) return;
  if (old.type !== update.type || old.session !== update.session || old.topic !== update.topic) return;
  const next = { ...old };
  for (const field of [...usageFields, 'identity', 'category', 'duration_ms']) {
    if (update[field] !== undefined) next[field] ??= update[field];
  }
  if (old.agent === 'unknown' && update.agent && update.agent !== 'unknown') next.agent = update.agent;
  if (old.type === 'link' && update.status === 'matched') next.status = 'matched';
  if (old.type === 'launch' && update.status === 'running') next.status = 'running';
  if (old.type === 'edit' && old.status === 'unknown' && ['matched', 'mismatch'].includes(update.status)) next.status = update.status;
  if (JSON.stringify(old) !== JSON.stringify(next)) return next;
}
