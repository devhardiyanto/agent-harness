#!/usr/bin/env node
// QA Growth pada root nyata memakai hook dari checkout ini, tanpa memasang update di root.
// Pakai: node scripts/qa-growth.mjs <root> [<root> ...] [--keep]
// Hanya menulis snapshot auto-*.jsonl di .claude/state/metrics (diabaikan Git) dan menghapusnya lagi kecuali --keep.
// Keluaran hanya agregat: tanpa nama topik, ID sesi atau isi transkrip.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { listSessions } from '../kernel/.claude/hooks/metrics-discover.mjs';
import { dateProposals } from '../kernel/.claude/hooks/topic-dates.mjs';

const hooks = path.join(path.dirname(fileURLToPath(import.meta.url)), '../kernel/.claude/hooks');
const HOOK_LIMIT_MS = 10000;
const num = (n) => n == null ? '—' : n.toLocaleString('id-ID');

function node(root, script, args, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
  delete env.HARNESS_DASHBOARD;
  return spawnSync(process.execPath, [path.join(hooks, script), ...args], { cwd: root, env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
function cli(root, ...args) {
  const r = node(root, 'harness.mjs', args);
  if (r.status !== 0) throw new Error(`${args.slice(0, 2).join(' ')} gagal: ${r.stderr.trim().slice(0, 200)}`);
  return r.stdout.trim();
}
const growth = (root, days = 30) => JSON.parse(cli(root, 'growth', '--days', String(days), '--json'));
const snapshots = (dir) => { try { return fs.readdirSync(dir).filter((f) => /^auto-[a-f0-9]{64}\.jsonl$/.test(f)); } catch { return []; } };

function rows(before, after) {
  const pick = ({ current: { delegation: d }, auto_coverage: c }) => [
    ['Sesi diperiksa', c.observed], ['  satu topik', c.recorded], ['  ambigu', c.ambiguous], ['  tanpa topik', c.unlinked],
    ['  gagal', c.failed], ['  belum diperiksa', c.unprocessed],
    ['Delegasi', d.links.samples], ['Tugas selesai', d.tasks.completed], ['Tugas gagal', d.tasks.failed],
    ['Belum terverifikasi', d.launches.unverified], ['Edit sesuai peran', d.edits.matched], ['Edit sesi utama', d.edits.direct], ['Edit tak terklasifikasi', d.edits.unknown],
    ['Token keluar', d.output_tokens.total], ['Cache baca', d.cache_read_input_tokens.total],
  ];
  const next = pick(after);
  return pick(before).map(([label, value], i) => `  ${label.padEnd(24)} ${num(value).padStart(15)} → ${num(next[i][1]).padStart(15)}`);
}

async function* agentCalls(file, start) {
  for await (const line of createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
    if (!line.includes('"tool_use"')) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.type !== 'assistant' || !Array.isArray(row.message?.content) || Date.parse(row.timestamp) < start) continue;
    for (const part of row.message.content) if (part?.type === 'tool_use' && ['Agent', 'Task'].includes(part.name)) yield part.id;
  }
}

async function qa(root, keep) {
  let failed = 0;
  const report = (mark, text) => console.log(`${mark} ${text}`);
  const check = (ok, text) => { report(ok ? 'PASS ' : 'FAIL ', text); if (!ok) failed++; };
  const store = path.join(root, '.claude/state/metrics');
  const hadStore = fs.existsSync(store);
  const existing = new Map(snapshots(store).map((f) => [f, fs.readFileSync(path.join(store, f))]));
  const status = () => spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout;
  const clean = status();
  try {
    const sessions = listSessions(root);
    const before = growth(root);
    console.log(cli(root, 'metrics', 'sync'));
    const after = growth(root);
    console.log(`\n30 hari terakhir · sebelum → sesudah sync\n${rows(before, after).join('\n')}`);
    const agents = after.current.delegation.by_agent.filter((a) => a.links.samples).sort((a, b) => b.links.samples - a.links.samples);
    if (agents.length) console.log('  Per peran: ' + agents.map((a) => `${a.agent} ${a.links.samples}`).join(' · '));
    console.log('');

    if (!sessions.length) report('LEWAT', 'tidak ada transkrip lokal untuk root ini');
    check(after.auto_coverage.failed === 0, `sesi gagal dibaca: ${after.auto_coverage.failed}`);
    check(after.quality.invalid === 0 && after.quality.duplicates === 0, `penyimpanan · rusak ${after.quality.invalid} · duplikat ${after.quality.duplicates}`);
    cli(root, 'metrics', 'sync');
    check(isDeepStrictEqual(growth(root).current, after.current), 'sync kedua tidak mengubah angka (tutup sesi Claude di root ini bila gagal)');

    // Sumber pembanding terpisah: baca transkrip langsung tanpa modul metrik.
    const days = after.quality.retention_days;
    if (sessions.length) {
      // Percakapan yang disalin ke sesi cabang membawa ID panggilan yang sama, jadi hitung ID unik.
      const calls = new Set();
      for (const { file } of sessions) for await (const id of agentCalls(file, Date.now() - days * 86400000)) calls.add(id);
      const stored = growth(root, days).current.delegation.links.samples;
      report(calls.size === stored ? 'PASS ' : 'CEK  ', `delegasi ${days} hari · transkrip ${calls.size} · Growth ${stored}`);
    }

    const largest = sessions.map((s) => ({ ...s, size: fs.statSync(s.file).size })).sort((a, b) => b.size - a.size)[0];
    if (largest) {
      const payload = { hook_event_name: 'SessionEnd', session_id: path.basename(largest.file, '.jsonl'), transcript_path: largest.file, cwd: root };
      const start = Date.now();
      const r = node(root, 'metrics-auto.mjs', [], JSON.stringify(payload));
      const ms = Date.now() - start;
      check(r.status === 0 && !r.stdout && !r.stderr && ms < HOOK_LIMIT_MS / 2, `hook SessionEnd · sesi terbesar ${(largest.size / 1048576).toFixed(1)} MB · ${ms} ms (batas ${HOOK_LIMIT_MS} ms)`);
    }

    const dates = dateProposals(root);
    const sources = Map.groupBy(dates, (d) => d.source);
    report('INFO ', `topik tanpa tanggal ${dates.length}` + [...sources].map(([s, list]) => ` · ${s} ${list.length}`).join(''));
    check(status() === clean, 'git status root tidak berubah');
  } catch (error) { check(false, error.message); }
  finally {
    if (!keep) {
      for (const f of snapshots(store)) {
        if (existing.has(f)) fs.writeFileSync(path.join(store, f), existing.get(f));
        else fs.unlinkSync(path.join(store, f));
      }
      if (!hadStore && fs.existsSync(store) && !fs.readdirSync(store).length) fs.rmdirSync(store);
      console.log('Snapshot uji dibersihkan.');
    } else console.log('Snapshot dipertahankan (--keep).');
  }
  return failed;
}

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const roots = args.filter((a) => a !== '--keep');
if (!roots.length || roots.some((r) => r.startsWith('--'))) {
  console.error('Pakai: node scripts/qa-growth.mjs <root> [<root> ...] [--keep]');
  process.exit(2);
}
const results = [];
for (const input of roots) {
  const root = path.resolve(input);
  console.log(`\n========== ${path.basename(root)} ==========`);
  if (fs.existsSync(path.join(root, 'harness.config.json'))) results.push([root, await qa(root, keep)]);
  else {
    console.log('FAIL  bukan root harness (harness.config.json tidak ada)');
    results.push([root, 1]);
  }
}
console.log('\n========== hasil ==========');
for (const [root, failed] of results) console.log(`${failed ? 'FAIL' : 'PASS'}  ${path.basename(root)}`);
if (results.some(([, failed]) => failed)) process.exitCode = 1;
