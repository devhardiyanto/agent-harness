import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { recordMetric, recordMetrics } from './metrics-store.mjs';
import { findTopic, listTopics } from './topics.mjs';

// Jangan tebak topik dari mtime saat beberapa pekerjaan aktif.
export function metricTopic(root, query) {
  try {
    if (query) return findTopic(root, query, { exact: true })?.id;
    const open = listTopics(root).filter((t) => t.status === 'open');
    if (open.length === 1) return open[0].id;
  } catch { /* telemetri tidak boleh menggagalkan perintah utama */ }
}

export function recordClean(root, cfg, query, sha) {
  if (!cfg.metrics.enabled) return;
  const topic = metricTopic(root, query);
  if (topic) recordMetric(root, cfg, { type: 'review', topic, task: sha, id: 'clean-' + sha,
    agent: 'lucia-rv', source: 'lucia', status: 'clean', evidence: sha });
}

export function recordOpinion(root, cfg, topic, result) {
  if (!cfg.metrics.enabled) return;
  const task = randomUUID();
  const rec = result.rec;
  const status = !result.ok || rec?.status === 'gagal' ? 'failed' : rec?.status === 'tuntas' ? 'completed' : 'incomplete';
  const base = { topic, agent: 'agy', source: 'agy' };
  const events = [{ ...base, task, type: 'review', id: task, status }];
  for (let i = 0; i < (rec?.temuan?.length ?? 0); i++) {
    const key = task + '-' + (i + 1);
    events.push({ ...base, type: 'finding', id: key, task: key, status: 'unverified' });
  }
  if (recordMetrics(root, cfg, events) && events.length > 1) return task;
}

export function recordDraft(root, cfg, topic, result) {
  if (!cfg.metrics.enabled) return;
  const task = result.file ? path.basename(result.file, '.json') : randomUUID();
  const status = !result.ok || result.rec.status === 'gagal' ? 'failed' : result.patchFile ? 'generated' : 'skipped';
  recordMetric(root, cfg, { topic, task, type: 'patch', source: 'agy', agent: 'agy', id: task, status });
}
