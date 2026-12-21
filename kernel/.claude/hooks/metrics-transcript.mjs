// Impor eksplisit satu berkas JSONL per topik. Jangan mencari berkas sesi lain.
// Pakai hanya ID, waktu, hasil terstruktur dan hitungan. Isi pesan dan jalur edit tidak disimpan.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { AGENTS, recordMetrics } from './metrics-store.mjs';

const isText = (v) => typeof v === 'string' && !!v.trim();
const count = (v) => Number.isSafeInteger(v) && v >= 0 ? v : undefined;
const role = (name) => AGENTS.includes(name) ? name : 'unknown';
const generated = /^<(?:system-reminder|task-notification|local-command-(?:stdout|stderr|caveat)|command-name|command-message|tool_use_error|teammate-message)\b/i;

function userMessage(row, parts) {
  if (row.isMeta || row.isCompactSummary || row.isSynthetic || row.isVisibleInTranscriptOnly) return false;
  if (row.isSidechain || row.agentId || row.agentType || row.parentToolUseID || row.toolUseResult) return false;
  if (parts.some((part) => part?.type === 'tool_result')) return false;
  return parts.some((part) => part?.type === 'text' && isText(part.text) && !generated.test(part.text.trim())
    && !part.text.startsWith('[Request interrupted by user'));
}

// Hanya Edit/Write/MultiEdit/NotebookEdit di repo service. Peran spesialis tidak ditebak dari ekstensi atau judul tugas.
function classifyEdit(root, cfg, row, input) {
  const file = input?.file_path ?? input?.notebook_path;
  if (!isText(file)) return;
  const cwd = isText(row.cwd) ? path.resolve(root, row.cwd) : root;
  const target = path.resolve(cwd, file);
  const dir = path.resolve(root, cfg.services_dir || 'source-code');
  const relative = path.relative(dir, target);
  if (path.isAbsolute(relative)) return;
  const [service, ...parts] = relative.split(path.sep);
  if (!cfg.services?.includes(service) || !parts.length) return;
  const name = parts.join('/');
  const agent = role(row.agentType ?? row.subagent_type);
  const expected = /(^|\/)migrations?\//i.test(name) ? 'freya-dba'
    : /^\.github\/workflows\//.test(name) ? 'kofi-ops' : role(cfg.metrics?.service_agents?.[service]);
  const status = agent === 'unknown' || expected === 'unknown' ? 'unknown' : agent === expected ? 'matched' : 'mismatch';
  return { type: 'edit', agent, status };
}

// Peluncuran tugas asinkron belum berarti tugas selesai.
function taskStatus(result, block) {
  const status = result?.status;
  if (status === 'timeout' || status === 'timed_out' || result?.error?.code === 'ETIMEDOUT') return 'timeout';
  if (status === 'cancelled' || status === 'canceled' || status === 'interrupted') return 'cancelled';
  if (block.is_error || status === 'failed' || status === 'error') return 'failed';
  if (status === 'completed' || status === 'success') return 'completed';
  // is_error boleh absen pada tool_result sukses. Blok tanpa isi atau status tetap menunggu bukti.
  if (status == null && (block.is_error === false || (block.is_error == null && block.content != null))) return 'completed';
}

function toolStart(root, cfg, row, part) {
  if (['Task', 'Agent'].includes(part.name)) return { type: 'task', agent: role(part.input?.subagent_type) };
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(part.name)) return classifyEdit(root, cfg, row, part.input);
}

function toolEnd(result, part, key, pending, emit) {
  const event = pending.get(key);
  if (!event) return;
  const status = taskStatus(result, part);
  if (!status) return;
  pending.delete(key);
  if (event.type === 'edit') {
    if (status === 'completed') emit(key, event);
  } else {
    const duration_ms = count(result?.totalDurationMs ?? result?.duration_ms);
    emit(key, { ...event, task: key, status, duration_ms });
  }
}

// Hitung hanya usage yang dilaporkan langsung, tanpa menambahkan ulang total token subagent.
function usage(row, emit) {
  const { id, usage } = row.message;
  if (!isText(id) || !usage) return;
  const input_tokens = count(usage.input_tokens);
  const output_tokens = count(usage.output_tokens);
  if (input_tokens !== undefined || output_tokens !== undefined) {
    emit(id, { type: 'usage', agent: role(row.agentType ?? row.subagent_type), input_tokens, output_tokens });
  }
}

function processRow(root, cfg, row, pending, emit) {
  const { content, id } = row.message;
  const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
  if (row.type === 'user' && userMessage(row, parts)) {
    const key = row.uuid ?? id;
    if (!isText(key)) return false;
    emit(key, { type: 'message' });
  }
  if (row.type === 'assistant') usage(row, emit);
  // toolUseResult hanya milik satu hasil. Jangan sebarkan ke semua tool_result dalam satu pesan.
  const result = parts.filter((c) => c?.type === 'tool_result').length === 1 ? row.toolUseResult : undefined;
  for (const part of parts) {
    if (row.type === 'assistant' && part?.type === 'tool_use' && isText(part.id)) {
      const event = toolStart(root, cfg, row, part);
      if (event) pending.set(JSON.stringify([row.sessionId, part.id]), event);
    }
    if (row.type === 'user' && part?.type === 'tool_result' && isText(part.tool_use_id)) {
      toolEnd(result, part, JSON.stringify([row.sessionId, part.tool_use_id]), pending, emit);
    }
  }
  return true;
}

export async function collectTranscript(root, cfg, topic, file) {
  const report = { lines: 0, invalid: 0, skipped: 0, pending: 0, recorded: 0, failed: 0, counts: { message: 0, task: 0, edit: 0, usage: 0 } };
  if (cfg.metrics?.enabled === false || cfg.configError) throw new Error('Pencatatan metrik tidak aktif.');
  const now = Date.now();
  const start = now - (cfg.metrics?.retention_days ?? 90) * 86400000;
  const pending = new Map();
  const seen = new Set();
  const batch = [];
  const flush = () => {
    if (!batch.length) return;
    if (recordMetrics(root, cfg, batch, now)) report.recorded += batch.length;
    else report.failed += batch.length;
    batch.length = 0;
  };
  try {
    if (!isText(file) || !/\.jsonl$/i.test(file) || !fs.lstatSync(file).isFile()) throw new Error();
    const input = fs.createReadStream(file, { encoding: 'utf8' });
    const lines = createInterface({ input, crlfDelay: Infinity });
    for await (const line of lines) {
      report.lines++;
      let row;
      try { row = JSON.parse(line); } catch { report.invalid++; continue; }
      if (!isText(row?.type)) { report.invalid++; continue; }
      if (!['assistant', 'user'].includes(row.type)) { report.skipped++; continue; }
      const time = isText(row.timestamp) ? Date.parse(row.timestamp) : NaN;
      if (!Number.isFinite(time) || !row.message || typeof row.message !== 'object' || (row.message.role && row.message.role !== row.type)) { report.invalid++; continue; }
      if (time < start || time > now) { report.skipped++; continue; }
      const session = isText(row.sessionId) ? row.sessionId : undefined;
      const previous = seen.size;
      const emit = (key, event) => {
        const id = JSON.stringify([session, event.type, key]);
        if (seen.has(id)) return;
        seen.add(id);
        batch.push({ ...event, at: new Date(time).toISOString(), id, topic, session, source: 'transcript' });
        report.counts[event.type]++;
        if (batch.length >= 500) flush();
      };
      if (!processRow(root, cfg, row, pending, emit)) report.invalid++;
      else if (previous === seen.size) report.skipped++;
    }
    flush();
    report.pending = pending.size;
    return report;
  } catch {
    throw new Error('Tidak dapat membaca transcript. Gunakan file JSONL reguler yang dapat dibaca.');
  }
}
