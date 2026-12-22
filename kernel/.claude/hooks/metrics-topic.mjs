// Pengaitan seluruh sesi lebih ketat dari topik terakhir di status line.
// Hanya pasangan panggilan dan hasil tool di transkrip induk yang memberi bukti positif.
// Bukti kerja (membuat, memakai, menutup, menulis topik) mengalahkan rujukan (membaca atau menyebut topik lain).
import fs from 'node:fs';
import path from 'node:path';
import { taskStatus } from './metrics-lifecycle.mjs';
import { TOPICS_DIR } from './topic-session.mjs';

const direct = new Set(['Read', 'Write', 'Edit', 'MultiEdit']);
const documentPath = /^docs\/topics\/(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)\/(topic|plan|session|summary)\.md$/;
const command = /^node\s+(?:\.\/)?\.claude\/hooks\/harness\.mjs\s+topic\s+(new|use)\s+[^;&|`$<>\r\n]+$/;
const output = /^(dibuat|sudah ada|dipakai): docs\/topics\/(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)\/(?:\s+\(dibuka lagi\))?$/;
const explicit = /\bharness\.mjs\s+topic\s+(?:use|close)\s+["']?(\d{4}-\d{2}-\d{2}\/[a-z0-9][a-z0-9_-]*)/gi;
const quiet = /\d*>\s*(?:\/dev\/null|\$null|nul\b|&\d)/gi;
const writes = />|\b(?:tee|mv|cp|rm|mkdir|touch|(?:Set|Add|Clear)-Content|Out-File|(?:New|Remove|Move|Copy|Rename)-Item)\b|\bsed\b.*\s-i/i;
const hint = /\bdocs[\\/]+topics[\\/]+(\d{4}-\d{2}-\d{2})[\\/]+([a-z0-9][a-z0-9_-]*)/gi;

function exists(root, topic, file) {
  const date = topic.slice(0, 10);
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return false;
  let dir = root;
  for (const part of [...TOPICS_DIR.split('/'), ...topic.split('/')]) {
    dir = path.join(dir, part);
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  }
  return fs.lstatSync(path.join(dir, file), { throwIfNoEntry: false })?.isFile();
}

function candidate(root, cwd, part) {
  const file = part.input?.file_path;
  if (direct.has(part.name) && typeof file === 'string') {
    const target = path.resolve(cwd, file.replaceAll('\\', '/'));
    const match = documentPath.exec(path.relative(root, target).split(path.sep).join('/'));
    if (match) return { topic: match[1], file: match[2] + '.md', work: part.name !== 'Read' };
  }
  const cmd = part.input?.command;
  if (['Bash', 'PowerShell'].includes(part.name) && !path.relative(root, cwd) && typeof cmd === 'string') {
    const action = command.exec(cmd.replace(/\s+2>&1\s*$/, '').trim().replaceAll('\\', '/'))?.[1];
    if (action) return { action, work: true };
  }
}

function actionTopic(action, content) {
  const text = Array.isArray(content) ? content.filter((v) => v?.type === 'text').map((v) => v.text).join('\n') : content;
  const match = typeof text === 'string' && output.exec(text.trim());
  if (match && (action === 'use') === (match[1] === 'dipakai')) return match[2];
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
        for (const m of JSON.stringify(part.input ?? {}).matchAll(hint)) (shellWrites ? worked : mentioned).add(m[1] + '/' + m[2]);
        for (const m of commandText.matchAll(explicit)) worked.add(m[1]);
        if (typeof part.id !== 'string' || !part.id.trim()) continue;
        const cwd = typeof row.cwd === 'string' ? path.resolve(root, row.cwd) : root;
        const call = candidate(root, cwd, part);
        if (calls.has(part.id) && JSON.stringify(calls.get(part.id)) !== JSON.stringify(call)) failed = true;
        calls.set(part.id, call);
      }
      if (part?.type !== 'tool_result' || row.type !== 'user') continue;
      const call = calls.get(part.tool_use_id);
      if (!call || taskStatus(row.toolUseResult, part) !== 'completed' || row.toolUseResult?.interrupted) continue;
      const topic = call.topic ?? actionTopic(call.action, part.content);
      if (!topic) continue;
      (call.work ? worked : mentioned).add(topic);
      if (exists(root, topic, call.file ?? 'topic.md')) confirmed.add(topic);
    }
  }

  function result() {
    if (failed) return { status: 'failed' };
    const topics = worked.size ? worked : mentioned;
    if (topics.size > 1) return { status: 'ambiguous' };
    const [topic] = topics;
    if (!confirmed.has(topic) || !exists(root, topic, 'topic.md')) {
      return { status: new Set([...worked, ...mentioned]).size > 1 ? 'ambiguous' : 'unlinked' };
    }
    return { status: 'recorded', topic };
  }

  return { observe, result };
}
