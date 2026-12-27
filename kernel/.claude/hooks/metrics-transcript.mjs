// Baca satu sesi per topik. Berkas anak hanya lewat inspeksi atau opsi eksplisit.
// Pakai hanya ID, waktu, hasil terstruktur dan hitungan. Isi pesan dan jalur edit tidak disimpan.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { followChildren, regular } from './metrics-children.mjs';
import { finish, taskStatus, applyNotices, parseNotice } from './metrics-lifecycle.mjs';
import { expectedRole, writeCategory } from './metrics-path.mjs';
import { role, classifyRole } from './metrics-identity.mjs';
import { usageCounts, diagnostics, newDedup, insertEvent, addCounts } from './metrics-accounting.mjs';
import { UNASSIGNED, metricHash, readMetrics, recordMetrics } from './metrics-store.mjs';

const isText = (v) => typeof v === 'string' && !!v.trim();
const generated = /^<(?:system-reminder|task-notification|local-command-(?:stdout|stderr|caveat)|command-name|command-message|tool_use_error|teammate-message)\b/i;

function userMessage(row, parts) {
  if (row.isMeta || row.isCompactSummary || row.isSynthetic || row.isVisibleInTranscriptOnly) return false;
  if (row.isSidechain || row.agentId || row.agentType || row.parentToolUseID || row.toolUseResult) return false;
  if (parts.some((part) => part?.type === 'tool_result')) return false;
  return parts.some((part) => part?.type === 'text' && isText(part.text) && !generated.test(part.text.trim())
    && !part.text.startsWith('[Request interrupted by user'));
}

// Hanya Edit/Write/MultiEdit/NotebookEdit di repo service. Peran spesialis tidak ditebak dari ekstensi atau judul tugas.
function writePath(root, row, input) {
  const file = input?.file_path ?? input?.notebook_path;
  if (!isText(file)) return;
  const cwd = isText(row.cwd) ? path.resolve(root, row.cwd) : root;
  const target = path.resolve(cwd, file);
  const name = path.relative(root, target);
  return name && !path.isAbsolute(name) && name !== '..' && !name.startsWith('..' + path.sep) ? name.split(path.sep).join('/') : undefined;
}

function classifyEdit(root, cfg, row, file) {
  if (!file) return;
  const target = path.resolve(root, file);
  const single = cfg.layout === 'single';
  const dir = single ? root : path.resolve(root, cfg.services_dir || 'source-code');
  const relative = path.relative(dir, target);
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) return;
  const parts = relative.split(path.sep);
  const service = single ? 'root' : parts.shift();
  if (!single && (!cfg.services?.includes(service) || !parts.length)) return;
  const name = parts.join('/');
  if (single && /^(?:\.claude\/|\.git\/|docs\/(?:knowledge|memory|topics|sessions)\/|harness\.config\.json$)/.test(name)) return;
  const agent = role(row.agentType ?? row.subagent_type);
  const expected = expectedRole(cfg, service, name);
  // T-01: di layout multi-repo sesi utama tidak mengedit service, apa pun pemetaannya.
  if (agent === 'main' && !single) return { type: 'edit', agent, status: 'mismatch' };
  const status = agent === 'unknown' || expected === 'unknown' ? 'unknown' : agent === expected ? 'matched' : 'mismatch';
  return { type: 'edit', agent, status };
}

// Catat panggilan agent, dan tandai yang perannya bertentangan.
function openCall(ctx, key, part, session, at, expired) {
  const { agent, kind } = classifyRole(part.input?.subagent_type);
  const previous = ctx.calls.get(key);
  if (!previous) ctx.calls.set(key, { key, session, at, agent, kind, expired, background: part.input?.run_in_background === true });
  else if (previous.agent !== agent) {
    ctx.dedup.conflict++;
    previous.kind = 'unrecognized';
    previous.conflict = true;
    previous.agent = 'unknown';
  } else ctx.dedup.tool++;
}

// Pasangkan hasil alat dengan panggilan agent-nya. Hasil ganda tidak memiliki metadata status per panggilan,
// jadi jangan simpulkan sukses dari teks peluncuran.
function closeCall(ctx, key, row, part, single, at) {
  const call = ctx.calls.get(key);
  if (call && (single || part.is_error)) finish(call, single ? row.toolUseResult : undefined, part, at);
}

// Baris induk di luar retensi hanya dipakai mengenali agent yang mungkin masih aktif dalam retensi. Tidak ada aktivitasnya yang dihitung.
function correlateExpired(ctx, row, time, session) {
  const parts = Array.isArray(row.message?.content) ? row.message.content : [];
  const at = new Date(time).toISOString();
  const single = parts.filter((c) => c?.type === 'tool_result').length === 1;
  for (const part of parts) {
    if (row.type === 'assistant' && part?.type === 'tool_use' && isText(part.id) && ['Agent', 'Task'].includes(part.name)) {
      openCall(ctx, JSON.stringify([session, part.id]), part, session, at, true);
    } else if (row.type === 'user' && part?.type === 'tool_result' && isText(part.tool_use_id)) {
      closeCall(ctx, JSON.stringify([session, part.tool_use_id]), row, part, single, at);
    }
  }
}

const actions = new Map([['Read', 'read'], ['Bash', 'bash'], ...['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].map((name) => [name, 'write'])]);

function parseRow(ctx, row, at, session, child) {
  const { content, id, usage } = row.message;
  const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
  const explicit = row.agentType ?? row.subagent_type;
  const actor = child?.agent ?? role(explicit ?? (ctx.extended && !row.agentId && !row.isSidechain ? 'main' : 'unknown'));
  // Aktivitas agent membawa panggilannya, supaya riwayatnya bisa dikenali setelah transkripnya hilang.
  const emit = (key, data, origin) => ctx.add(key, child ? { ...data, task: child.key } : data, session, at, origin);
  if (!child && row.type === 'user' && userMessage(row, parts)) {
    const key = row.uuid ?? id;
    if (!isText(key)) ctx.invalid++;
    else emit(key, { type: 'message' }, row.forkedFrom?.messageUuid);
  }
  if (row.type === 'assistant' && isText(id) && usage) {
    const counts = usageCounts(usage);
    if (counts) emit(id, { type: 'usage', agent: actor, ...counts });
  }
  const single = parts.filter((c) => c?.type === 'tool_result').length === 1;
  for (const part of parts) {
    if (row.type === 'assistant' && part?.type === 'tool_use' && isText(part.id)) {
      const key = JSON.stringify([session, part.id]);
      if (['Agent', 'Task'].includes(part.name)) {
        openCall(ctx, key, part, session, at, false);
        continue;
      }
      const status = actions.get(part.name);
      const file = status === 'write' ? writePath(ctx.root, row, part.input) : undefined;
      if (ctx.extended && status) {
        const category = status === 'write' ? writeCategory(file) : undefined;
        emit(key, { type: 'activity', status, agent: actor, category });
      }
      if (status === 'write') {
        const edit = classifyEdit(ctx.root, ctx.cfg, { ...row, agentType: actor }, file);
        if (edit) ctx.edits.set(key, edit);
      }
    }
    if (row.type !== 'user' || part?.type !== 'tool_result' || !isText(part.tool_use_id)) continue;
    const key = JSON.stringify([session, part.tool_use_id]);
    const result = single ? row.toolUseResult : undefined;
    closeCall(ctx, key, row, part, single, at);
    const edit = ctx.edits.get(key);
    const status = edit && taskStatus(result, part);
    if (status) {
      if (status === 'completed') emit(key, edit);
      ctx.edits.delete(key);
    }
  }
}

function newContext(root, cfg, extended) {
  return {
    root, cfg, extended, calls: new Map(), edits: new Map(), notices: [], events: new Map(),
    lines: 0, invalid: 0, skipped: 0, dedup: newDedup(), confirmed: false, conflict: false,
    add(key, event, session, at, origin = key) {
      const id = JSON.stringify([session, event.type, key]);
      // Kunci alat berbentuk [sesi, id]. ID pesan dan alat tetap sama saat percakapan disalin.
      const raw = String(origin).startsWith('[') ? JSON.parse(origin)[1] : origin;
      insertEvent(this, { ...event, at, id, session, source: 'transcript', origin: JSON.stringify([event.type, raw]) });
    },
  };
}

async function scanFile(ctx, file, start, now, child, queueXml, proof) {
  if (!isText(file) || !/\.jsonl$/i.test(file) || !regular(file)) throw new Error();
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    ctx.lines++;
    let row;
    try { row = JSON.parse(line); } catch { ctx.invalid++; ctx.broken ||= !!line.trim(); continue; }
    if (!isText(row?.type)) { ctx.invalid++; continue; }
    ctx.readable = true;
    proof?.observe(row);
    if (row.forkedFrom) ctx.copied = true;
    const session = isText(row.sessionId) ? row.sessionId : child?.session;
    const time = isText(row.timestamp) ? Date.parse(row.timestamp) : NaN;
    if (time < start && !child && ctx.extended) correlateExpired(ctx, row, time, session);
    if (time < start || time > now) { ctx.skipped++; continue; }
    const notice = parseNotice(row, session, time, queueXml);
    if (notice) {
      ctx.notices.push(notice);
      continue;
    }
    if (!['assistant', 'user'].includes(row.type)) { ctx.skipped++; continue; }
    if (!Number.isFinite(time) || !row.message || typeof row.message !== 'object' || (row.message.role && row.message.role !== row.type)) { ctx.invalid++; continue; }
    if (child) {
      const explicit = row.agentType ?? row.subagent_type;
      if (session !== child.session || (row.agentId && row.agentId !== child.id) || (explicit && role(explicit) !== child.agent)) ctx.conflict = true;
      if (row.agentId !== child.id) { ctx.skipped++; continue; }
      ctx.confirmed = true;
    }
    const before = ctx.events.size;
    parseRow(ctx, row, new Date(time).toISOString(), session, child);
    if (before === ctx.events.size && !Array.isArray(row.message.content)) ctx.skipped++;
  }
  applyNotices(ctx.calls, ctx.notices);
  return ctx;
}

function outcomes(ctx, report, parent, start) {
  report.pending += ctx.edits.size;
  if (ctx.extended) report.pendingEdits += ctx.edits.size;
  for (const call of ctx.calls.values()) {
    const { key, agent, session, at, launched, ended, duration_ms, status } = call;
    // Panggilan di luar retensi tidak dihitung, kecuali hasilnya yang selesai dalam retensi.
    if (call.expired) {
      if (Date.parse(ended) >= start) ctx.add(key, { type: 'task', agent, task: key, status, duration_ms }, session, ended);
      continue;
    }
    const add = (type, state, time, extra) => ctx.add(key, { type, agent, task: key, status: state, ...extra }, session, time);
    if (ctx.extended) {
      if (parent) {
        report.calls++;
        report.agents[agent] = (report.agents[agent] ?? 0) + 1;
        report[call.link]++;
        report.lifecycle[ended ? status : call.running ? 'running' : 'unverified']++;
        if (!ended && !call.running) {
          const reason = call.conflict ? 'conflict' : call.reason ?? 'noNotice';
          report.unverifiedReasons[reason]++;
        }
        add('link', call.link, at, { identity: call.kind });
      }
      if (launched) add('launch', call.running ? 'running' : 'pending', launched);
    }
    if (ended) add('task', status, ended, { duration_ms });
    else report.pending++;
  }
}

export async function collectTranscript(root, cfg, topic, file, { withSubagents = false, inspect = false, proof } = {}) {
  const extended = inspect || withSubagents;
  const report = { lines: 0, invalid: 0, skipped: 0, pending: 0, recorded: 0, failed: 0, counts: { message: 0, task: 0, edit: 0, usage: 0 } };
  if (extended) Object.assign(report, {
    queueXml: { accepted: 0, structure: 0, duplicate: 0, identity: 0, status: 0, metadata: 0 },
    unverifiedReasons: { missingId: 0, ambiguousId: 0, early: 0, noNotice: 0, conflict: 0, toolMismatch: 0, missingTool: 0 },
    ...diagnostics(), pendingEdits: 0, calls: 0, matched: 0, missing: 0, unknown: 0, agents: {}, subagents: 0, duplicates: 0,
    activity: { bash: 0, read: 0, write: 0 }, tokens: { input: null, output: null },
  });
  if (cfg.metrics?.enabled === false || cfg.configError) throw new Error('Pencatatan metrik tidak aktif.');
  const now = Date.now();
  const start = now - (cfg.metrics?.retention_days ?? 90) * 86400000;
  let outcome;
  try {
    const scan = (source, child) => scanFile(newContext(root, cfg, extended), source, start, now, child, child ? undefined : report.queueXml, child ? undefined : proof);
    const parent = await scan(file);
    const merge = (ctx) => {
      outcomes(ctx, report, ctx === parent, start);
      for (const k of ['lines', 'invalid', 'skipped']) report[k] += ctx[k];
      if (extended) for (const key of Object.keys(ctx.dedup)) report.dedup[key] += ctx.dedup[key];
      if (ctx === parent) return;
      report.subagents++;
      for (const event of ctx.events.values()) insertEvent(parent, event, true);
    };
    if (proof) {
      // Seluruh isinya rusak. Berkas kosong bukan kerusakan, dan yang rusak sebagian tetap dibaca.
      if (parent.broken && !parent.readable) return { status: 'failed', events: [] };
      const decision = proof.result();
      if (decision.status === 'failed') return { status: 'failed', events: [] };
      // Tanpa satu topik yang pasti, aktivitas tetap masuk total project.
      ({ status: outcome, topic = UNASSIGNED } = decision);
      // Baris yang tak terbaca bisa memuat bukti topik lain. Baris tanpa ID pesan tidak.
      if (parent.broken && outcome === 'recorded') { outcome = 'unlinked'; topic = UNASSIGNED; }
    }
    if (extended) await followChildren(file, parent.calls, scan, merge, start);
    merge(parent);
    if (extended) report.duplicates = Object.values(report.dedup).reduce((sum, n) => sum + n, 0);
    const batch = [];
    for (const event of parent.events.values()) {
      if (Object.hasOwn(report.counts, event.type)) report.counts[event.type]++;
      if (extended) addCounts(report, event);
      if (!inspect) batch.push({ ...event, topic });
    }
    if (proof) {
      const lost = [...parent.calls.values()].filter((call) => call.link === 'missing').map(({ key, agent }) => ({ task: key, agent }));
      return { status: outcome, topic, events: batch, copied: !!parent.copied, lost };
    }
    if (batch.length && !inspect) {
      const { manualTopics } = readMetrics(root, cfg, now);
      const elsewhere = ({ session }) => [...manualTopics?.get(metricHash(String(session))) ?? []].some((t) => t !== metricHash(topic));
      if (batch.some(elsewhere)) return { ...report, failed: batch.length, reason: 'other-topic' };
    }
    if (batch.length && recordMetrics(root, cfg, batch, now)) report.recorded = batch.length;
    else report.failed = batch.length;
    return report;
  } catch {
    throw new Error('Tidak dapat membaca transcript. Gunakan file JSONL reguler yang dapat dibaca.');
  }
}
