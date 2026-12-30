#!/usr/bin/env node
// Ukur ke mana waktu hook SessionEnd habis pada satu root nyata. Hanya dijalankan bila diminta.
// Pakai: node scripts/profile-hook.mjs <root> [jumlah sesi terbesar, bawaan 3]
// Keluaran hanya ukuran, jumlah dan durasi. Snapshot dikembalikan ke keadaan awal.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { childrenState } from '../kernel/.claude/hooks/metrics-children.mjs';
import { listSessions } from '../kernel/.claude/hooks/metrics-discover.mjs';
import { readLines } from '../kernel/.claude/hooks/metrics-lines.mjs';
import { importSession, pendingSessions } from '../kernel/.claude/hooks/metrics-session.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';
import { newTopicProof } from '../kernel/.claude/hooks/metrics-topic.mjs';
import { collectTranscript } from '../kernel/.claude/hooks/metrics-transcript.mjs';
import { watchStore } from './qa-store.mjs';

const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), '../kernel/.claude/hooks/metrics-auto.mjs');
const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MB';
const show = (label, ms) => console.log(`  ${label.padEnd(40)} ${Math.max(0, Math.round(ms)).toLocaleString('id-ID').padStart(8)} ms`);

// Jalankan satu tahap dan kembalikan durasinya.
async function time(run) {
  const start = performance.now();
  await run();
  return performance.now() - start;
}

// Jalankan Node sebagai proses terpisah. Proses yang gagal tidak boleh dilaporkan sebagai pengukuran.
function launch(args, options) {
  const { status, signal, error } = spawnSync(process.execPath, args, options);
  if (error || signal || status !== 0) throw Object.assign(new Error(), { code: error?.code ?? signal ?? `exit ${status}` });
}

// Rinci satu sesi. Tahap kumulatif dikurangi tahap sebelumnya, jadi angkanya perkiraan.
async function profile(root, cfg, store, { file, size }) {
  const [, childBytes] = childrenState(file);
  const session = path.basename(file, '.jsonl');
  console.log(`\nInduk ${mb(size)} · agent ${mb(childBytes)}`);
  // Pembacaan pertama mengisi cache disk, jadi dicatat terpisah.
  show('baca berkas pertama kali', await time(async () => { for await (const chunk of fs.createReadStream(file)) void chunk; }));
  const lines = await time(async () => { for await (const line of readLines(file)) void line; });
  show('baca dan pisah baris induk', lines);
  const parent = await time(() => collectTranscript(root, cfg, undefined, file, { proof: newTopicProof(root, session) }));
  show('parse dan hitung induk', parent - lines);
  const all = await time(() => collectTranscript(root, cfg, undefined, file, { withSubagents: true, proof: newTopicProof(root, session) }));
  show('transkrip agent', all - parent);
  show('simpan snapshot', await store.step(() => time(async () => {
    const status = await importSession(root, cfg, session, file);
    if (!['recorded', 'unlinked', 'ambiguous'].includes(status)) throw Object.assign(new Error(), { code: 'transkrip atau snapshot gagal' });
  })) - all);
  const payload = { hook_event_name: 'SessionEnd', session_id: session, transcript_path: file, cwd: root };
  show('hook penuh, termasuk susulan sesi lain', await store.step(() => time(() => {
    launch([hook], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(payload) });
  })));
}

const [input, limit = '3'] = process.argv.slice(2);
const root = path.resolve(input ?? '');
if (!input || !/^[1-9]\d?$/.test(limit) || !fs.existsSync(path.join(root, 'harness.config.json'))) {
  console.error('Pakai: node scripts/profile-hook.mjs <root> [jumlah sesi terbesar]');
  process.exit(2);
}
const cfg = loadConfig(root);
if (!cfg.metrics.enabled || !cfg.metrics.auto_import) {
  console.error('Impor otomatis nonaktif di harness.config.json, jadi hook langsung selesai dan tidak ada yang diukur.');
  process.exit(2);
}
let store;
try {
  store = watchStore(path.join(root, '.claude/state/metrics'));
  const sessions = listSessions(root);
  console.log(`${path.basename(root)} · ${process.platform} · Node ${process.versions.node} · ${sessions.length} transkrip · ${mb(sessions.reduce((n, s) => n + s.size, 0))}`);
  show('menyalakan Node', await time(() => launch(['-e', ''])));
  let snapshots;
  show('baca semua snapshot', await time(() => { snapshots = readMetrics(root, cfg).autoSessions; }));
  show('inventaris sesi', await time(() => pendingSessions(root, cfg, snapshots)));
  for (const session of sessions.toSorted((a, b) => b.size - a.size).slice(0, Number(limit))) await profile(root, cfg, store, session);
} catch (error) {
  // Pesan galat sistem memuat path dan ID sesi.
  console.error(`Profil terhenti${error.code ? ` (${error.code})` : ''}. Tutup sesi Claude di root ini lalu ulangi.`);
  process.exitCode = 1;
}
try {
  const { left, failed } = store?.restore() ?? { left: 0, failed: 0 };
  console.log(`\nSnapshot awal dikembalikan${left + failed ? `, kecuali ${left + failed} berkas` : ''}.`);
  if (failed) process.exitCode = 1;
} catch {
  console.error('Pemulihan snapshot tidak dapat dipastikan karena foldernya tidak terbaca.');
  process.exitCode = 1;
}
