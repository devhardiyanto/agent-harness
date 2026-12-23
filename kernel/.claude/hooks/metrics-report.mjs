import { breakdown, identities, categories } from './metrics-accounting.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { today } from './lib.mjs';
import { readFm } from './topics.mjs';
import { metricHash } from './metrics-store.mjs';

const average = (values) => values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2)) : null;
const rate = (hits, total) => total ? Number((100 * hits / total).toFixed(2)) : null;
const sum = (rows, key) => {
  const samples = rows.filter((row) => row[key] !== undefined);
  return { samples: samples.length, total: samples.length ? samples.reduce((n, row) => n + row[key], 0) : null };
};
const count = (rows, status) => rows.filter((r) => r.status === status).length;
function tally(rows, statuses) {
  const result = { samples: rows.length };
  for (const s of statuses) result[s] = rows.length ? count(rows, s) : null;
  return result;
}

// Keputusan terbaru menggantikan status lama untuk ID yang sama.
function latest(rows) {
  const byId = new Map();
  for (const r of rows) byId.set([r.topic, r.type, r.source, r.task ?? r.id].join('/'), r);
  return [...byId.values()];
}

function verdicts(rows, yes, no) {
  const decisions = latest(rows);
  const decided = count(decisions, yes) + count(decisions, no);
  return { ...tally(decisions, [yes, no, 'unverified']), decided, percent: rate(count(decisions, yes), decided) };
}

function review(events, source) {
  const byType = (type) => events.filter((r) => r.source === source && r.type === type);
  return {
    runs: tally(byType('review'), ['clean', 'blockers', 'completed', 'failed', 'incomplete']),
    findings: verdicts(byType('finding'), 'confirmed', 'rejected'),
    escapes: tally(latest(byType('escape')), ['confirmed', 'rejected', 'unverified']),
  };
}

// Target roadmap. Jangan menyimpulkan dari sampel kecil atau data yang belum lengkap.
function goal(samples, missing, met) {
  if (samples < 10 || missing > 0) return 'belum cukup data';
  return met ? 'tercapai' : 'belum tercapai';
}

const role = (event) => event.agent ?? 'unknown';
const taskKey = (event) => [event.topic, event.session, event.source, role(event), event.task ?? event.id].join('/');
const taskStatuses = ['completed', 'failed', 'timeout', 'retry', 'cancelled'];
const workTypes = new Set(['task', 'launch', 'link', 'edit', 'usage', 'activity']);

function workload(events) {
  const rows = (type) => events.filter((e) => e.type === type);
  const edits = rows('edit');
  const tasks = rows('task');
  const launches = rows('launch');
  const terminal = new Set(tasks.filter((e) => taskStatuses.includes(e.status) && e.status !== 'retry').map(taskKey));
  const pending = launches.filter((e) => !terminal.has(taskKey(e)));
  const running = count(pending, 'running');
  const linked = rows('link');
  const activity = rows('activity');
  const attributed = activity.filter((e) => role(e) !== 'unknown').length;
  const classified = count(edits, 'matched') + count(edits, 'mismatch');
  const matched = count(edits, 'matched');
  const usage = rows('usage');
  return {
    tasks: tally(tasks, taskStatuses),
    launches: { samples: launches.length, pending: pending.length, running, unverified: pending.length - running },
    identities: breakdown(identities, linked, 'identity'),
    writes: breakdown(categories, activity.filter((a) => a.status === 'write'), 'category'),
    cache_read_input_tokens: sum(usage, 'cache_read_input_tokens'),
    cache_creation_input_tokens: sum(usage, 'cache_creation_input_tokens'),
    links: { ...tally(linked, ['matched', 'missing', 'unknown']), percent: rate(count(linked, 'matched'), linked.length) },
    activity: { ...tally(activity, ['bash', 'read', 'write']), attributed, attributed_percent: rate(attributed, activity.length) },
    duration_ms: sum(tasks, 'duration_ms'),
    edits: {
      ...tally(edits, ['matched', 'mismatch', 'unknown']), classified, classified_percent: rate(classified, edits.length),
      direct: edits.filter((e) => role(e) === 'main').length,
      percent: rate(matched, classified), target: 90, goal: goal(classified, edits.length - classified, matched * 100 >= 90 * classified),
    },
    input_tokens: sum(usage, 'input_tokens'), output_tokens: sum(usage, 'output_tokens'),
  };
}

function delegation(events) {
  const work = events.filter((e) => workTypes.has(e.type));
  const by_agent = [...new Set(work.map(role))].sort().map((agent) => {
    const { tasks, ...rest } = workload(work.filter((e) => role(e) === agent));
    return { agent, ...tasks, ...rest };
  });
  return { ...workload(work), by_agent };
}

export function validDate(s) {
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
}

function correction(topic) {
  try {
    const file = path.join(topic.dir, 'summary.md');
    if (!fs.lstatSync(file).isFile()) return;
    const n = readFm(fs.readFileSync(file, 'utf8')).koreksi;
    if (/^\d+$/.test(n) && Number.isSafeInteger(Number(n))) return Number(n);
  } catch { /* rangkuman belum tersedia */ }
}

// Kelompokkan menurut tanggal tutup. Pesan yang tercatat hanya menunjukkan batas bawah
// sampai jumlah intervensi untuk topik lengkap dikonfirmasi dengan bukti.
function outcomes(topics, rows, from, to) {
  const closed = topics.filter((t) => t.status === 'closed');
  const dated = closed.filter((t) => validDate(t.closed));
  const missing = closed.filter((t) => !t.closed).length;
  const cohort = dated.filter((t) => t.closed >= from && t.closed <= to);
  const counts = new Map();
  const verified = new Map();
  for (const r of rows) {
    if (r.type === 'message') counts.set(r.topic, (counts.get(r.topic) ?? 0) + 1);
    if (r.type === 'closed' && r.evidence && r.value !== undefined) verified.set(r.topic, r.value);
  }
  const ids = cohort.map((t) => metricHash(t.id));
  const observed = ids.filter((k) => counts.has(k)).map((k) => counts.get(k) - 1);
  const distribution = ids.filter((k) => verified.has(k)).map((k) => verified.get(k)).sort((a, b) => a - b);
  const corrections = cohort.map(correction).filter(Number.isFinite);
  return {
    closed: cohort.length, undated_all: closed.length - dated.length,
    closed_date_issues: { missing, invalid: closed.length - dated.length - missing },
    corrections: { samples: corrections.length, missing: cohort.length - corrections.length, mean: average(corrections) },
    interventions: {
      goal: goal(distribution.length, cohort.length - distribution.length, distribution.every((n) => n <= 3)),
      target: 3, distribution, samples: distribution.length, missing: cohort.length - distribution.length,
      mean: average(distribution), above_target: distribution.length ? distribution.filter((n) => n > 3).length : null,
      observed_samples: observed.length, observed_mean: average(observed),
    },
  };
}

function windowDates(now, days, offset) {
  const shift = (n) => {
    const date = new Date(now);
    date.setDate(date.getDate() - n);
    return today(date);
  };
  return { from: shift(offset + days - 1), to: shift(offset) };
}

export function summarize(topics, rows, { days, agent, sections, now = Date.now(), offset = 0 }) {
  const { from, to } = windowDates(now, days, offset);
  const inRange = rows.filter((row) => {
    const d = today(new Date(row.at));
    const actor = workTypes.has(row.type) ? role(row) : row.agent;
    return d >= from && d <= to && (!agent || actor === agent);
  });
  const ofType = (type) => inRange.filter((e) => e.type === type);
  const report = { from, to, events: inRange.length, versions: [...new Set(inRange.map((e) => e.version))] };
  if (!sections.length) {
    report.delegation = delegation(inRange);
    if (!agent) report.topics = outcomes(topics, rows, from, to);
  }
  if (!sections.length || sections.includes('review')) {
    report.review = { lucia: review(inRange, 'lucia'), agy: review(inRange, 'agy'), soren: review(inRange, 'soren') };
    const drafts = latest(ofType('patch'));
    const accepted = count(drafts, 'applied') + count(drafts, 'modified');
    report.drafts = {
      ...tally(drafts, ['generated', 'applied', 'modified', 'discarded', 'failed', 'skipped']),
      acceptance_percent: rate(accepted, accepted + count(drafts, 'discarded')),
      tests: tally(latest(ofType('test')), ['passed', 'failed', 'skipped']),
    };
  }
  if (!sections.length || sections.includes('memory')) {
    const calls = ofType('recall');
    const facts = latest(ofType('fact'));
    const assessed = count(facts, 'correct') + count(facts, 'incorrect') + count(facts, 'missed');
    report.memory = {
      recalls: { ...tally(calls, ['found', 'missed']), hit_percent: rate(count(calls, 'found'), calls.length) },
      facts: { ...tally(facts, ['correct', 'incorrect', 'missed', 'unverified']), assessed, percent: rate(count(facts, 'correct'), assessed) },
    };
  }
  if (!sections.length || sections.includes('knowledge')) report.patterns = verdicts(ofType('pattern'), 'matched', 'mismatch');
  return report;
}
