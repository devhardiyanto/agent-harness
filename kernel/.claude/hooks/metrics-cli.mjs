import { findTopic } from './topics.mjs';
import { AGENTS, readMetrics, recordMetric } from './metrics-store.mjs';
import { inspectSessions, resolveSession } from './metrics-discover.mjs';
import { catchUp } from './metrics-session.mjs';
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
  if (query === 'inspect' && (!type || type.startsWith('--'))) {
    const inspect = (file) => collectTranscript(root, cfg, undefined, file, { inspect: true });
    try { console.log(await inspectSessions(root, cfg, args.slice(1), inspect)); }
    catch (error) { return die(error.message); }
    return;
  }
  if (query === 'sync') {
    if (args.length > 1) return die('Pakai metrics sync');
    if (!cfg.metrics.auto_import) return die('Impor otomatis nonaktif lewat metrics.auto_import.');
    let result;
    try { result = await catchUp(root, cfg, { days: cfg.metrics.retention_days, retry: true }); }
    catch (error) { return die(error.message); }
    const { counts: c, failed } = result;
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    if (!total) return console.log('Semua sesi dalam retensi sudah diperiksa.');
    console.log(`Diperiksa ${total} sesi · satu topik ${c.recorded} · ambigu ${c.ambiguous} · tanpa topik ${c.unlinked} · gagal ${failed.length}`);
    // Satu transkrip yang rusak permanen tidak boleh menggagalkan setiap sync berikutnya, jadi snapshot yang sudah ada ikut dilihat.
    const usable = () => readMetrics(root, cfg).autoSessions?.some(({ status: s }) => s !== 'failed');
    const broken = c.unsaved > 0 || (failed.length === total && !usable());
    console.log(`Status: ${broken ? 'gagal' : failed.length ? 'sebagian' : 'lengkap'}${failed.length ? ` · sesi gagal: ${failed.join(', ')}` : ''}`);
    if (broken) process.exitCode = 1;
    return;
  }
  const topic = findTopic(root, query, { exact: true })?.id;
  if (!topic) return die('Topik tidak ada atau ambigu. Pakai tanggal/slug.');
  if (type === '--transcript' || type === '--session') {
    const withSubagents = status === '--with-subagents';
    if (!task || task.startsWith('--') || args.length !== (withSubagents ? 4 : 3)) {
      return die('Pakai metrics <topik> (--transcript <file.jsonl> | --session <8 digit hex>) [--with-subagents]');
    }
    let file = task;
    if (type === '--session') {
      try { file = resolveSession(root, task); }
      catch (error) { return die(error.message); }
    }
    let result;
    try { result = await collectTranscript(root, cfg, topic, file, { withSubagents }); }
    catch { return die('Transkrip lokal tidak dapat dibaca. Periksa berkas JSONL.'); }
    if (result.reason === 'other-topic') {
      return die('Sesi ini sudah diimpor manual ke topik lain. Tidak ada yang disimpan agar tugas dan token tidak dihitung dua kali.');
    }
    console.log(JSON.stringify(result));
    if (result.failed) process.exitCode = 1;
    return;
  }
  if (type === 'interventions') {
    if (!/^(0|[1-9]\d*)$/.test(task) || status !== '--evidence' || flags.length !== 1 || !flags[0].trim()) {
      return die('Pakai metrics <topik> interventions <jumlah> --evidence <rujukan>');
    }
    const event = { type: 'closed', source: 'manual', topic, id: JSON.stringify([task, flags[0]]), value: Number(task), evidence: flags[0] };
    if (!recordMetric(root, cfg, event)) return die('Jumlah tidak valid atau metrik tidak dapat disimpan.');
    return console.log('Jumlah intervensi diterima.');
  }
  const opt = options(flags);
  if (!opt || !task?.trim() || !Object.hasOwn(outcomes, type) || !outcomes[type].includes(status)) {
    return die('Pakai metrics <topik> <jenis> <id> <status> [--agent <peran>] [--source <sumber>] [--evidence <rujukan>]');
  }
  const source = opt['--source'] ?? (['patch', 'test'].includes(type) ? 'agy' : 'manual');
  if (['patch', 'test'].includes(type) && source !== 'agy') return die('Draf dan tes draf memakai sumber agy.');
  const agent = opt['--agent'] ?? (source === 'agy' ? 'agy' : source === 'lucia' ? 'lucia-rv' : source === 'soren' ? 'soren-qa' : 'unknown');
  const evidence = opt['--evidence'];
  if (!['manual', 'lucia', 'agy', 'soren'].includes(source) || !AGENTS.includes(agent)) return die('Peran atau sumber tidak dikenal.');
  if (status !== 'unverified' && status !== 'unknown' && !evidence) return die('Perlu --evidence berupa rujukan ke bukti pemeriksaan.');
  if (['review', 'finding', 'escape'].includes(type) && source === 'manual') return die('Pilih --source lucia, agy atau soren.');
  const id = JSON.stringify([source, agent, task, status, evidence]);
  if (!recordMetric(root, cfg, { topic, type, task, status, agent, source, evidence, id })) return die('Gagal menyimpan metrik lokal.');
  console.log('Metrik diterima. ID yang sama dengan bukti dan status sama dihitung sekali.');
}
