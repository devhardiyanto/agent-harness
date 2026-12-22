// Pengaitan seluruh sesi lebih ketat dari topik terakhir di status line.
// Hanya pasangan panggilan dan hasil tool di transkrip induk yang memberi bukti positif.
// Bukti kerja (membuat, memakai, menutup, menulis topik) mengalahkan rujukan (membaca atau menyebut topik lain).
import fs from 'node:fs';
import path from 'node:path';
import { taskStatus } from './metrics-lifecycle.mjs';
import { TOPICS_DIR } from './topic-session.mjs';

const direct = new Set(['Read', 'Write', 'Edit', 'MultiEdit']);
const documentPath = /^docs\/topics\/(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)\/./;
const command = /(?:^|[;&|\n]\s*)node\s+(?:"[^"\n]*harness\.mjs"|'[^'\n]*harness\.mjs'|[^\s;&|]*harness\.mjs)\s+topic\s+(?:new|use|close)\s/;
const output = /^(?:dibuat|sudah ada|dipakai|ditutup): docs\/topics\/(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)\/(?:\s+\(.*\))?\s*$/gm;
const explicit = /\bharness\.mjs\s+topic\s+(?:use|close)\s+["']?(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)/gi;
const quiet = /\d*>\s*(?:\/dev\/null|\$null|nul\b|&\d)/gi;
const writes = />|\b(?:tee|mv|cp|rm|mkdir|touch|(?:Set|Add|Clear)-Content|Out-File|(?:New|Remove|Move|Copy|Rename)-Item)\b|\bsed\b.*\s-i/i;
const hint = /\bdocs[\\/]+topics[\\/]+(\d{4}-\d{2}-\d{2})[\\/]+([a-z0-9][a-z0-9_-]*)/gi;

function exists(root, topic) {
  const date = topic.slice(0, 10);
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return false;
  let dir = root;
  for (const part of [...TOPICS_DIR.split('/'), ...topic.split('/')]) {
    dir = path.join(dir, part);
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  }
  return fs.lstatSync(path.join(dir, 'topic.md'), { throwIfNoEntry: false })?.isFile();
}

// Topik yang terbukti disentuh bila panggilan ini sukses. `reported`: topik dibaca dari keluaran perintah harness.
function candidate(root, cwd, part, shellTopics) {
  const { file_path: file, command: cmd } = part.input ?? {};
  if (direct.has(part.name) && typeof file === 'string') {
    const target = path.resolve(cwd, file.replaceAll('\\', '/'));
    const match = documentPath.exec(path.relative(root, target).split(path.sep).join('/'));
    if (match) return { topics: [match[1]], work: part.name !== 'Read' };
  }
  if (['Bash', 'PowerShell'].includes(part.name) && typeof cmd === 'string') {
    const reported = command.test(cmd.trim().replaceAll('\\', '/'));
    if (reported || shellTopics.length) return { topics: shellTopics, reported, work: true };
  }
}

function reportedTopics(content) {
  const text = Array.isArray(content) ? content.filter((v) => v?.type === 'text').map((v) => v.text).join('\n') : content;
  return typeof text === 'string' ? [...text.matchAll(output)].map((m) => m[1]) : [];
}

export function newTopicProof(root, sessionId) {
  const calls = new Map();
  const mentioned = new Set();
  const worked = new Set();
  const confirmed = new Set();
  let failed = typeof sessionId !== 'string' || !sessionId.trim();

  function observe(row) {
    if (row?.sessionId != null && row.sessionId !== sessionId) failed = true;
    if (failed || !['assistant', 'user'].includes(row?.type)) return;
    if (row.sessionId !== sessionId || (row.message?.role && row.message.role !== row.type)) {
      failed = true;
      return;
    }
    if (row.agentId || row.isSidechain || row.isSynthetic || row.isCompactSummary || !Array.isArray(row.message?.content)) return;
    for (const part of row.message.content) {
      if (part?.type === 'tool_use' && row.type === 'assistant') {
        // Jalur lain di argumen hanya menandai potensi konflik, bukan bukti positif.
        const commandText = typeof part.input?.command === 'string' ? part.input.command : '';
        const shellWrites = writes.test(commandText.replace(quiet, ''));
        const named = [...JSON.stringify(part.input ?? {}).matchAll(hint)].map((m) => m[1] + '/' + m[2].toLowerCase());
        for (const topic of named) (shellWrites ? worked : mentioned).add(topic);
        for (const m of commandText.matchAll(explicit)) worked.add(m[1]);
        if (typeof part.id !== 'string' || !part.id.trim()) continue;
        const cwd = typeof row.cwd === 'string' ? path.resolve(root, row.cwd) : root;
        const call = candidate(root, cwd, part, shellWrites ? named : []);
        if (calls.has(part.id) && JSON.stringify(calls.get(part.id)) !== JSON.stringify(call)) failed = true;
        calls.set(part.id, call);
      }
      if (part?.type !== 'tool_result' || row.type !== 'user') continue;
      const call = calls.get(part.tool_use_id);
      if (!call || taskStatus(row.toolUseResult, part) !== 'completed' || row.toolUseResult?.interrupted) continue;
      for (const topic of [...call.topics, ...(call.reported ? reportedTopics(part.content) : [])]) {
        (call.work ? worked : mentioned).add(topic);
        if (exists(root, topic)) confirmed.add(topic);
      }
    }
  }

  function result() {
    if (failed) return { status: 'failed' };
    const topics = worked.size ? worked : mentioned;
    if (topics.size > 1) return { status: 'ambiguous' };
    const [topic] = topics;
    if (!confirmed.has(topic) || !exists(root, topic)) {
      return { status: new Set([...worked, ...mentioned]).size > 1 ? 'ambiguous' : 'unlinked' };
    }
    return { status: 'recorded', topic };
  }

  return { observe, result };
}
