// Rekonsiliasi delegasi untuk QA Growth. Keluarannya hanya hitungan.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { sessionInventory } from '../kernel/.claude/hooks/metrics-discover.mjs';
import { metricHash, readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';

// Pembanding independen: ID panggilan agent dibaca langsung dari transkrip, tanpa modul impor metrik.
async function* agentCalls(file, start, now) {
  for await (const line of createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
    if (!line.includes('"tool_use"')) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.type !== 'assistant' || !Array.isArray(row.message?.content)) continue;
    const time = Date.parse(row.timestamp);
    if (!(time >= start && time <= now)) continue;
    for (const part of row.message.content) if (part?.type === 'tool_use' && ['Agent', 'Task'].includes(part.name)) yield part.id;
  }
}

// Cocokkan identitas tiap panggilan di transkrip yang tersedia dengan catatan Growth dalam retensi.
export async function reconcile(root, sessions, days) {
  const now = Date.now();
  const calls = new Map();
  let unreadable = 0;
  for (const { file } of sessions) {
    const session = metricHash(path.basename(file, '.jsonl'));
    // Percakapan yang disalin ke sesi cabang membawa ID panggilan yang sama.
    try {
      for await (const id of agentCalls(file, now - days * 86400000, now)) {
        const origin = metricHash(JSON.stringify(['link', id]));
        calls.set(origin, [...calls.get(origin) ?? [], session]);
      }
    } catch { unreadable++; }
  }
  const { events, autoSessions = [] } = readMetrics(root, loadConfig(root), now);
  const inventory = sessionInventory(root);
  const links = events.filter((e) => e.type === 'link');
  const verified = new Set();
  const result = { total: links.length, historical: 0, extra: 0, unknown: 0 };
  for (const { origin, session } of links) {
    if (calls.has(origin) && !verified.has(origin)) verified.add(origin);
    else if (calls.has(origin)) result.extra++;
    else if (session && inventory && !inventory.has(session)) result.historical++;
    // Impor manual sebelum 2.12.1 belum mencatat identitas panggilan.
    else if (!origin || !inventory) result.unknown++;
    else result.extra++;
  }
  const manual = new Set(autoSessions.filter((s) => s.status === 'manual').map((s) => s.session));
  const absent = [...calls].filter(([origin]) => !verified.has(origin));
  result.manual = absent.filter(([, owners]) => owners.every((session) => manual.has(session))).length;
  return { ...result, unreadable, calls: calls.size, verified: verified.size, missing: absent.length - result.manual };
}
