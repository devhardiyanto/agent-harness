#!/usr/bin/env node
// M-0. Inspeksi sumber data lokal. Keluaran hanya memuat hitungan dan penanda ketersediaan.
import fs from 'node:fs';
import path from 'node:path';

const usage = 'Pakai: node scripts/inspect-metrics.mjs <root> [--transcript <berkas.jsonl>]';
const maxBytes = 4 * 1024 * 1024;
const skipped = { unsafe: 0, oversized: 0, unreadable: 0, malformed: 0 };
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Periksa setiap komponen sekali per lintasan. Jangan telusuri tautan atau buka perangkat/FIFO.
function check(file, directory = false) {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return false;
    if (directory ? stat.isDirectory() : stat.isFile()) return true;
    skipped.unsafe++;
  } catch { skipped.unreadable++; }
  return false;
}

function explicit(file, directory = false) {
  const absolute = path.resolve(file);
  let parent = path.dirname(absolute);
  while (parent !== path.dirname(parent)) {
    if (!check(parent, true)) return false;
    parent = path.dirname(parent);
  }
  return check(absolute, directory);
}

function folder(base, ...parts) {
  if (!base) return null;
  for (const part of parts) {
    base = path.join(base, part);
    if (!check(base, true)) return null;
  }
  return base;
}

function list(dir) {
  if (!dir) return [];
  try { return fs.readdirSync(dir); }
  catch { skipped.unreadable++; return []; }
}

function read(dir, name) {
  if (!dir) return null;
  const file = path.join(dir, name);
  if (!check(file)) return null;
  try {
    if (fs.statSync(file).size > maxBytes) { skipped.oversized++; return null; }
    return fs.readFileSync(file, 'utf8');
  } catch { skipped.unreadable++; return null; }
}

function json(text, valid = record) {
  if (text === null) return null;
  try {
    const item = JSON.parse(text);
    if (valid(item)) return item;
  } catch { /* format asing */ }
  skipped.malformed++;
  return null;
}

function field(text, key) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '')?.[1];
  return header?.match(new RegExp('^' + key + ':[ \\t]*(.+)$', 'm'))?.[1].trim();
}

function topics(root) {
  const base = folder(root, 'docs', 'topics');
  const data = { folders: 0, metadata: 0, closed: 0, dated: 0, plans: 0, assignmentTables: 0, summaries: 0, corrections: 0 };
  const reports = { reviews: 0, completed: 0, findings: 0, tasks: 0, patches: 0 };
  for (const day of list(base).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))) {
    const date = folder(base, day);
    for (const slug of list(date)) {
      const dir = folder(date, slug);
      if (!dir) continue;
      data.folders++;
      const topic = read(dir, 'topic.md');
      const plan = read(dir, 'plan.md');
      const summary = read(dir, 'summary.md');
      if (topic !== null) data.metadata++;
      if (['closed', 'promoted', 'merged', 'done'].includes(field(topic, 'status') || field(summary, 'status'))) {
        data.closed++;
        if (/^\d{4}-\d{2}-\d{2}$/.test(field(topic, 'closed'))) data.dated++;
      }
      if (plan !== null) data.plans++;
      if (/^\|[^\n]*\|\s*agent\s*\|/im.test(plan)) data.assignmentTables++;
      if (summary !== null) data.summaries++;
      if (/^\d+$/.test(field(summary, 'koreksi'))) data.corrections++;
      for (const name of list(dir)) {
        if (/^agy-(review|audit)-.+\.json$/.test(name)) {
          const report = json(read(dir, name), (r) => Array.isArray(r?.temuan));
          if (report) {
            reports.reviews++;
            if (report.status === 'tuntas') reports.completed++;
            reports.findings += report.temuan.length;
          }
        } else if (/^agy-task-.+-\d+\.json$/.test(name)) {
          const task = json(read(dir, name));
          if (!task) continue;
          reports.tasks++;
          const patch = name.slice(0, -5) + '.patch';
          if (task.patch === patch && check(path.join(dir, patch))) reports.patches++;
        }
      }
    }
  }
  return { topics: data, reports };
}

function inspect(root) {
  const config = json(read(root, 'harness.config.json'));
  const services = config?.services;
  const knowledge = { registered: null, summaries: null, patterns: null };
  if (Array.isArray(services) && services.every((s) => typeof s === 'string' && /^[\p{L}\p{N}_ .-]+$/u.test(s) && !['.', '..'].includes(s))) {
    knowledge.registered = new Set(services).size;
    knowledge.summaries = knowledge.patterns = 0;
    const base = folder(root, 'docs', 'knowledge');
    for (const svc of new Set(services)) {
      const dir = folder(base, svc);
      if (read(dir, 'summary.md')?.trim()) knowledge.summaries++;
      if (read(dir, 'patterns.md')?.trim()) knowledge.patterns++;
    }
  }
  const dir = folder(root, '.claude', 'state');
  const review = json(read(dir, 'review.json'));
  const recalls = json(read(dir, 'memori-dipanggil.json'), Array.isArray);
  const facts = folder(root, 'docs', 'memory', 'f');
  const state = {
    reviews: review ? Object.keys(review).length : null,
    pendingRecalls: recalls?.length ?? null,
    facts: facts ? list(facts).filter((name) => name.endsWith('.md') && check(path.join(facts, name))).length : null,
  };
  return { ...topics(root), knowledge, state };
}

function countLine(line, t) {
  if (!line.trim()) return;
  const event = json(line);
  if (!event) return;
  t.events++;
  if (event.sessionId) t.withSession++;
  if (event.agentId) t.withAgent++;
  if (event.uuid) t.withId++;
  if (event.timestamp) t.withTimestamp++;
  if (event.toolUseResult?.status) t.resultStatuses++;
  if (Number.isFinite(event.toolUseResult?.totalDurationMs)) t.durations++;
  const msg = event.message;
  const blocks = Array.isArray(msg?.content) ? msg.content : [];
  if (event.type === 'user' && !event.isMeta && !event.isSidechain && !blocks.some((b) => b?.type === 'tool_result')
    && (typeof msg?.content === 'string' || blocks.some((b) => b?.type === 'text'))) t.userCandidates++;
  if (Number.isFinite(msg?.usage?.input_tokens)) t.withInputTokens++;
  if (Number.isFinite(msg?.usage?.output_tokens)) t.withOutputTokens++;
  for (const block of blocks) {
    if (block?.type === 'tool_result') t.results++;
    if (block?.type !== 'tool_use') continue;
    if (['Agent', 'Task'].includes(block.name)) t.delegations++;
    if (['Edit', 'Write', 'MultiEdit'].includes(block.name)) t.edits++;
    if (block.name === 'Bash') t.shell++;
  }
}

async function transcripts(files) {
  if (!files.size) return null;
  const t = { files: files.size, events: 0, withId: 0, withSession: 0, withAgent: 0, withTimestamp: 0, userCandidates: 0,
    delegations: 0, edits: 0, shell: 0, results: 0, resultStatuses: 0, durations: 0, withInputTokens: 0, withOutputTokens: 0 };
  for (const file of files) {
    if (path.extname(file).toLowerCase() !== '.jsonl' || !explicit(file)) throw new Error();
    let line = '';
    let oversized = false;
    for await (const chunk of fs.createReadStream(file, { encoding: 'utf8' })) {
      const parts = chunk.split('\n');
      for (const [i, part] of parts.entries()) {
        if (!oversized) {
          line += part;
          if (Buffer.byteLength(line) > maxBytes) { skipped.oversized++; oversized = true; line = ''; }
        }
        if (i < parts.length - 1) { countLine(line, t); line = ''; oversized = false; }
      }
    }
    countLine(line, t);
  }
  return t;
}

try {
  const [root, ...args] = process.argv.slice(2);
  if (!root || args.length % 2 || !explicit(root, true)) throw new Error();
  const files = new Set();
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] !== '--transcript') throw new Error();
    files.add(path.resolve(args[i + 1]));
  }
  console.log(JSON.stringify({ ...inspect(path.resolve(root)), transcript: await transcripts(files), skipped }, null, 2));
} catch {
  console.error(usage + '\nPeriksa argumen dan akses baca. Gunakan berkas biasa tanpa symlink.');
  process.exitCode = 1;
}
