// Hanya pasangkan status tugas ke panggilan dalam sesi yang sama. Isi hasil dan akhir berkas tidak membuktikan tugas selesai.
const validId = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const duration = (n) => Number.isSafeInteger(n) && n >= 0 ? n : undefined;

export function taskStatus(result, block, asyncCall = false) {
  const status = result?.status;
  if (status === 'timeout' || status === 'timed_out' || result?.error?.code === 'ETIMEDOUT') return 'timeout';
  if (status === 'cancelled' || status === 'canceled' || status === 'interrupted' || status === 'stopped') return 'cancelled';
  if (block.is_error || status === 'failed' || status === 'error') return 'failed';
  if (status === 'completed' || status === 'success') return 'completed';
  if (asyncCall || result?.isAsync || status != null) return;
  if (block.is_error === false || (block.is_error == null && block.content != null)) return 'completed';
}

function invalidate(call) {
  call.conflict = true;
  call.running = false;
  delete call.ended;
  delete call.status;
  delete call.duration_ms;
}

export function finish(call, result, part, at) {
  if (at < call.at) return;
  if (result?.agentId != null && result?.agent_id != null && result.agentId !== result.agent_id) return invalidate(call);
  const id = result?.agentId ?? result?.agent_id;
  if (id && typeof id === 'string') {
    if (call.id && call.id !== id) return invalidate(call);
    call.id = id;
  }
  if (call.conflict) return invalidate(call);
  const asyncCall = call.background || result?.isAsync === true || ['async_launched', 'running', 'pending'].includes(result?.status);
  if (asyncCall && !call.ended) call.launched ??= at;
  const status = taskStatus(result, part, !!call.launched);
  if (call.ended && status && call.status !== status) return invalidate(call);
  if (call.ended) return;
  if (result?.status === 'running') call.running = true;
  if (!status) return;
  call.running = false;
  call.status = status;
  call.ended = at;
  call.duration_ms = duration(result?.totalDurationMs ?? result?.duration_ms);
}

// Bentuk XML terbatas. Baca kolom langsung, jangan menafsirkan tag di dalam ringkasan atau hasil.
function xmlFields(content) {
  if (Array.isArray(content)) {
    if (content.length !== 1 || content[0]?.type !== 'text') return;
    content = content[0].text;
  }
  if (typeof content !== 'string') return;
  const text = content.trim();
  const open = '<task-notification>';
  const close = '</task-notification>';
  if (!text.startsWith(open) || !text.endsWith(close)) return;
  const body = text.slice(open.length, -close.length).trim();
  if (body.includes(open) || body.includes(close)) return;
  const fields = new Map();
  let payload = false;
  const field = /<(task-id|tool-use-id|output-file|status|summary|result|usage)>([\s\S]*?)<\/\1>\s*/y;
  while (field.lastIndex < body.length) {
    const m = field.exec(body);
    if (!m || fields.has(m[1])) return;
    if (['summary', 'result', 'usage'].includes(m[1])) payload = true;
    else if (payload || m[2].includes('<')) return;
    fields.set(m[1], m[2].trim());
  }
  const status = fields.get('status');
  const id = fields.get('task-id');
  const tool = fields.get('tool-use-id');
  if (!validId(id) || (tool !== undefined && !validId(tool))) return;
  // Durasi opsional. Jangan jumlahkan total token karena pesan rinciannya dihitung terpisah.
  const usage = fields.get('usage') ?? '';
  const ms = /^(?:<(total_tokens|tool_uses)>\d+<\/\1>\s*){0,2}<duration_ms>(\d+)<\/duration_ms>$/.exec(usage);
  return { id, tool, status, duration_ms: ms ? duration(Number(ms[2])) : undefined };
}

export function parseNotice(row, session, time) {
  if (!session || row.sessionId !== session || !Number.isFinite(time)) return;
  const structured = row.type === 'task-notification' || (row.type === 'system' && row.subtype === 'task_notification');
  const metadata = row.type === 'user' && row.isMeta === true && !row.toolUseResult && (!row.message?.role || row.message.role === 'user');
  const queued = row.type === 'queue-operation' && ['enqueue', 'remove'].includes(row.operation);
  if (!structured && !metadata && !queued) return;
  // Antrean membawa XML utuh di content. Jangan ambil teks percakapan atau salinan permintaan API.
  if (queued && (row.message != null || row.toolUseResult != null)) return;
  const fields = xmlFields(row.message?.content ?? row.content);
  if (!fields && !structured) return;
  const id = fields?.id ?? row.taskId ?? row.task_id ?? row.agentId ?? row.agent_id;
  const tool = fields?.tool ?? row.toolUseId ?? row.tool_use_id;
  if (!validId(id) || (tool !== undefined && !validId(tool))) return;
  if ([row.taskId, row.task_id, row.agentId, row.agent_id].some((value) => value !== undefined && value !== id)) return;
  if ([row.toolUseId, row.tool_use_id].some((value) => value !== undefined && value !== tool)) return;
  if (fields && row.status != null && row.status !== fields.status) return;
  const raw = fields?.status ?? row.status;
  const status = raw === 'running' ? raw : taskStatus({ status: raw }, {}, true);
  if (!status) return;
  return { id, tool, session, queued, at: new Date(time).toISOString(), status, duration_ms: fields?.duration_ms ?? duration(row.duration_ms) };
}

export function applyNotices(calls, notices) {
  const lookup = new Map();
  for (const call of calls.values()) {
    if (call.conflict) invalidate(call);
    if (!validId(call.id) || !call.session) {
      call.reason = 'missingId';
      continue;
    }
    const key = JSON.stringify([call.session, call.id]);
    if (lookup.has(key)) {
      const previous = lookup.get(key);
      if (previous) previous.reason = 'ambiguousId';
      call.reason = 'ambiguousId';
      lookup.set(key, null);
    } else lookup.set(key, call);
  }

  // Urutkan bukti agar duplikat enqueue/remove memakai waktu pertama, termasuk bila berkas tidak berurutan.
  for (const { session, id, tool, status, at, duration_ms, queued } of notices.toSorted((a, b) => a.at.localeCompare(b.at))) {
    const call = lookup.get(JSON.stringify([session, id]));
    if (!call?.launched || call.conflict) continue;
    if (at < call.launched) {
      call.reason ??= 'early';
      continue;
    }
    if (queued && !tool) {
      call.reason ??= 'missingTool';
      continue;
    }
    if (tool && call.key !== JSON.stringify([session, tool])) {
      call.reason = 'toolMismatch';
      continue;
    }
    finish(call, { status, duration_ms }, {}, at);
  }
}
