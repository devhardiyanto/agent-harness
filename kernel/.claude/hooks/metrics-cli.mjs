import { findTopic } from './topics.mjs';
import { AGENTS, recordMetric } from './metrics-store.mjs';
import { collectTranscript } from './metrics-transcript.mjs';

const outcomes = {
  pattern: ['matched', 'mismatch', 'unverified'],
  fact: ['correct', 'incorrect', 'missed', 'unverified'],
  review: ['clean', 'blockers', 'incomplete', 'failed'],
  finding: ['confirmed', 'rejected', 'unverified'],
  escape: ['confirmed', 'rejected', 'unverified'],
  patch: ['applied', 'modified', 'discarded'],
  test: ['passed', 'failed', 'skipped'],
  task: ['completed', 'failed', 'timeout', 'cancelled', 'retry'],
  edit: ['matched', 'mismatch', 'unknown'],
};

function options(args) {
  const values = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--agent', '--source', '--evidence'].includes(key) || key in values || !args[i + 1]?.trim() || args[i + 1].startsWith('--')) return null;
    values[key] = args[i + 1];
  }
  return values;
}

export async function metricsCli(root, cfg, args, die) {
  if (!cfg.metrics.enabled) return die('Metrik dinonaktifkan lewat metrics.enabled.');
  const [query, type, task, status, ...flags] = args;
  const topic = findTopic(root, query, { exact: true })?.id;
  if (!topic) return die('Topik tidak ada atau ambigu. Pakai tanggal/slug.');
  if (type === '--transcript') {
    if (!task || args.length !== 3) return die('Pakai metrics <topik> --transcript <file.jsonl>');
    let result;
    try { result = await collectTranscript(root, cfg, topic, task); }
    catch { return die('Transkrip lokal tidak dapat dibaca. Periksa berkas JSONL.'); }
    console.log(JSON.stringify(result));
    if (result.failed) process.exitCode = 1;
    return;
  }
  const opt = options(flags);
  if (!opt || !task?.trim() || !Object.hasOwn(outcomes, type) || !outcomes[type].includes(status)) {
    return die('Pakai metrics <topik> <jenis> <id> <status> [--agent <peran>] [--source <sumber>] [--evidence <rujukan>]');
  }
  const source = opt['--source'] ?? 'manual';
  const agent = opt['--agent'] ?? (source === 'agy' ? 'agy' : source === 'lucia' ? 'lucia-rv' : 'unknown');
  const evidence = opt['--evidence'];
  if (!['manual', 'lucia', 'agy'].includes(source) || !AGENTS.includes(agent)) return die('Peran atau sumber tidak dikenal.');
  if (status !== 'unverified' && status !== 'unknown' && !evidence) return die('Perlu --evidence berupa rujukan ke bukti pemeriksaan.');
  if (['review', 'finding', 'escape'].includes(type) && source === 'manual') return die('Pilih --source lucia atau agy.');
  const id = JSON.stringify([source, task, status, evidence]);
  if (!recordMetric(root, cfg, { topic, type, task, status, agent, source, evidence, id })) return die('Gagal menyimpan metrik lokal.');
  console.log('Metrik diterima. ID yang sama dengan bukti dan status sama dihitung sekali.');
}
