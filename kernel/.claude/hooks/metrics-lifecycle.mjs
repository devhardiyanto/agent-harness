// Status akhir hanya dari data terstruktur. Isi teks dan berakhirnya berkas bukan bukti tugas selesai.
export function taskStatus(result, block, asyncCall = false) {
  const status = result?.status;
  if (status === 'timeout' || status === 'timed_out' || result?.error?.code === 'ETIMEDOUT') return 'timeout';
  if (status === 'cancelled' || status === 'canceled' || status === 'interrupted') return 'cancelled';
  if (block.is_error || status === 'failed' || status === 'error') return 'failed';
  if (status === 'completed' || status === 'success') return 'completed';
  if (asyncCall || result?.isAsync || status != null) return;
  if (block.is_error === false || (block.is_error == null && block.content != null)) return 'completed';
}

export function finish(call, result, part, at) {
  const id = result?.agentId ?? result?.agent_id;
  if (typeof id === 'string' && id) {
    if (call.id && call.id !== id) call.conflict = true;
    else call.id = id;
  }
  const asyncCall = call.background || result?.isAsync === true || ['async_launched', 'running', 'pending'].includes(result?.status);
  if (asyncCall && !call.ended) call.launched ??= at;
  const status = taskStatus(result, part, !!call.launched);
  if (!status || call.ended) return;
  call.status = status;
  call.ended = at;
  const duration = result?.totalDurationMs ?? result?.duration_ms;
  if (Number.isSafeInteger(duration) && duration >= 0) call.duration_ms = duration;
}

// Notifikasi terstruktur hanya berlaku untuk satu tugas di sesi yang sama.
export function applyNotices(calls, notices) {
  const lookup = new Map();
  for (const call of calls.values()) {
    if (!call.id || call.conflict) continue;
    const key = JSON.stringify([call.session, call.id]);
    lookup.set(key, lookup.has(key) ? null : call);
  }
  for (const { session, id, status, duration_ms, at } of notices) {
    const call = lookup.get(JSON.stringify([session, id]));
    if (call?.launched && at >= call.launched) finish(call, { status, duration_ms }, {}, at);
  }
}
