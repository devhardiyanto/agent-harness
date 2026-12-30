#!/usr/bin/env node
// QA Growth pada root nyata memakai hook dari checkout ini, tanpa memasang update di root.
// Pakai: node scripts/qa-growth.mjs <root> [<root> ...] [--keep]
// Hanya menulis snapshot auto-*.jsonl di .claude/state/metrics (diabaikan Git) dan mengembalikan isinya semula kecuali --keep.
// Keluaran hanya agregat: tanpa nama topik, ID sesi atau isi transkrip.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { callRoles } from '../kernel/.claude/hooks/dashboard-metrics.mjs';
import { loadConfig } from '../kernel/.claude/hooks/lib.mjs';
import { childrenState } from '../kernel/.claude/hooks/metrics-children.mjs';
import { autoCoverage } from '../kernel/.claude/hooks/metrics-auto-store.mjs';
import { listSessions, sessionInventory } from '../kernel/.claude/hooks/metrics-discover.mjs';
import { readMetrics } from '../kernel/.claude/hooks/metrics-store.mjs';
import { dateProposals } from '../kernel/.claude/hooks/topic-dates.mjs';
import { reconcile } from './qa-reconcile.mjs';
import { watchStore } from './qa-store.mjs';

const hooks = path.join(path.dirname(fileURLToPath(import.meta.url)), '../kernel/.claude/hooks');
const HOOK_TIMEOUT_MS = 10000;
const HOOK_TARGET_MS = 5000;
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
// Tanpa --days, Growth memakai 30 hari atau retensi yang lebih pendek.
const growth = (root) => JSON.parse(cli(root, 'growth', '--json'));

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

// Ukuran dan waktu semua transkrip, untuk mengenali sesi yang masih berjalan selama QA.
const inputState = (root) => JSON.stringify(listSessions(root).map(({ file, size, modified }) => [file, size, modified, childrenState(file)]));

// Nama kelompok angka Growth yang berbeda, tanpa nilainya.
function changedGroups({ delegation: a, ...restA }, { delegation: b, ...restB }) {
  const differs = (x, y) => Object.keys({ ...x, ...y }).filter((key) => !isDeepStrictEqual(x[key], y[key]));
  return [...differs(restA, restB), ...differs(a, b)].join(', ');
}

// Jalankan semua pemeriksaan pada satu root dan kembalikan hitungannya untuk tabel hasil.
async function qa(root, keep) {
  const summary = { available: 0, active: 0, historical: 0, failed: 0, warned: 0, unsettled: 0 };
  const report = (mark, text) => console.log(`${mark.padEnd(5)} ${text}`);
  const check = (ok, text) => { report(ok ? 'PASS' : 'FAIL', text); if (!ok) summary.failed++; };
  const warn = (text) => { report('WARN', text); summary.warned++; };
  // Kegagalan saat transkrip masih berubah belum membuktikan apa pun.
  let initial;
  const settle = (ok, text) => {
    if (ok || inputState(root) === initial) return check(ok, text);
    report('WARN', `${text} · belum dapat disimpulkan`);
    summary.unsettled++;
  };
  const cfg = loadConfig(root);
  const { metrics } = cfg;
  if (!metrics.enabled || !metrics.auto_import) {
    warn('impor otomatis nonaktif di harness.config.json, jadi tidak ada yang diuji');
    return summary;
  }
  let store;
  try { store = watchStore(path.join(root, '.claude/state/metrics')); } catch {
    check(false, 'penyimpanan metrik tidak dapat dibaca');
    return summary;
  }
  // Kerusakan yang pernah terlihat tetap dihitung, walau pembacaan berikutnya bersih.
  const damage = { invalid: 0, duplicates: 0 };
  const measure = () => {
    const result = growth(root);
    for (const key of Object.keys(damage)) damage[key] = Math.max(damage[key], result.quality[key]);
    return result;
  };
  const status = () => spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout;
  const clean = status();
  try {
    initial = inputState(root);
    const sessions = listSessions(root);
    summary.available = sessions.length;
    const before = growth(root);
    const synced = store.step(() => node(root, 'harness.mjs', ['metrics', 'sync']));
    // Awal ID sesi yang gagal hanya untuk pemakaian lokal lewat metrics sync.
    console.log((synced.stdout.trim() || synced.stderr.trim()).replace(/ · sesi gagal: .*/, ''));
    const after = measure();
    console.log(`\n${after.days} hari terakhir · sebelum → sesudah sync\n${rows(before, after).join('\n')}`);
    const roles = callRoles(after.current.delegation.by_agent);
    if (roles.length) console.log('  Per peran: ' + roles.map(([name, n]) => `${name} ${n}`).join(' · '));

    const days = after.quality.retention_days;
    // readMetrics sudah menerapkan retensi, jadi tidak disaring lagi menurut tanggal.
    const c = autoCoverage(cfg, null, readMetrics(root, cfg).autoSessions, sessionInventory(root));
    summary.active = c.failed_available;
    summary.historical = c.failed_missing;
    const r = await reconcile(root, sessions, days);
    console.log(`\nRekonsiliasi delegasi · ${days} hari`);
    for (const [label, value] of [['Transkrip tersedia', r.calls], ['Growth dari sesi tersedia', r.verified + r.extra], ['Riwayat tanpa transkrip', r.historical], ['Total Growth', r.total]]) {
      console.log(`  ${label.padEnd(26)} ${num(value).padStart(8)}`);
    }
    console.log('');

    check(synced.status === 0, 'metrics sync');
    if (!sessions.length) warn('tidak ada transkrip lokal untuk root ini, jadi impor tidak teruji');
    if (r.unreadable) settle(false, `${r.unreadable} transkrip tidak dapat dibuka`);
    settle(!r.missing && !r.extra, `${r.verified}/${r.calls} delegasi terverifikasi` + (r.missing || r.extra ? ` · hilang ${r.missing} · tanpa bukti ${r.extra}` : ''));
    if (r.historical) report('INFO', `${r.historical} delegasi berasal dari riwayat tersimpan`);
    if (r.manual) warn(`${r.manual} delegasi tidak tercatat karena sesinya diimpor manual, tanpa --with-subagents atau sebelum sesi itu dilanjutkan`);
    if (r.unknown) warn(`${r.unknown} delegasi tidak dapat dicocokkan karena identitas atau inventarisnya tidak tersedia`);
    settle(!c.failed_available, c.failed_available ? `${c.failed_available} sesi gagal walau transkripnya tersedia` : 'semua transkrip yang tersedia terbaca');
    if (c.failed_missing) warn(`${c.failed_missing} sesi gagal tanpa transkrip, tidak bisa dihitung ulang dan hilang setelah retensi`);
    if (c.failed_unknown) warn(`${c.failed_unknown} sesi gagal belum dapat dipastikan karena inventaris transkrip tidak terbaca`);
    if (c.historical) report('INFO', `${c.historical} sesi berasal dari riwayat tersimpan`);
    const again = store.step(() => node(root, 'harness.mjs', ['metrics', 'sync']));
    if (again.status !== synced.status) settle(false, 'status metrics sync kedua berbeda dari yang pertama');
    const groups = changedGroups(after.current, measure().current);
    settle(!groups, groups ? `sync kedua mengubah angka · berubah: ${groups}` : 'sync kedua tidak mengubah angka');

    const largest = sessions.toSorted((a, b) => b.size - a.size)[0];
    if (largest) {
      const payload = { hook_event_name: 'SessionEnd', session_id: path.basename(largest.file, '.jsonl'), transcript_path: largest.file, cwd: root };
      const start = Date.now();
      const h = store.step(() => node(root, 'metrics-auto.mjs', [], JSON.stringify(payload)));
      const ms = Date.now() - start;
      const size = `sesi terbesar ${(largest.size / 1048576).toFixed(1)} MB`;
      check(h.status === 0 && !h.stdout && !h.stderr && ms < HOOK_TARGET_MS,
        `hook SessionEnd · ${size} · ${num(ms)} ms · target ${num(HOOK_TARGET_MS)} ms · timeout ${num(HOOK_TIMEOUT_MS)} ms`);
    }

    measure();
    check(!damage.invalid && !damage.duplicates, `penyimpanan · rusak ${damage.invalid} · duplikat ${damage.duplicates}`);

    const dates = dateProposals(root);
    const sources = Map.groupBy(dates, (d) => d.source);
    report('INFO', `topik tanpa tanggal ${dates.length}` + [...sources].map(([s, list]) => ` · ${s} ${list.length}`).join(''));
    check(status() === clean, 'git status root tidak berubah');
    // Pemeriksaan terakhir: perubahan proses lain setelah langkah sebelumnya.
    store.step(() => {});
    if (inputState(root) !== initial) {
      report('WARN', 'transkrip berubah selama QA. Tutup sesi Claude di root ini lalu ulangi');
      summary.unsettled++;
    }
  } catch (error) {
    // Pesan galat sistem memuat path dan ID sesi.
    check(false, error.code ? `pemeriksaan terhenti (${error.code})` : error.message);
  }
  finally {
    if (keep) console.log('Snapshot dipertahankan (--keep).');
    else {
      try {
        const { left, failed } = store.restore();
        if (failed) check(false, `${failed} berkas snapshot tidak dapat dipulihkan`);
        else console.log('Snapshot awal dikembalikan.');
        if (left) warn(`${left} berkas snapshot dibiarkan karena diubah proses lain atau tidak terbaca`);
      } catch { check(false, 'pemulihan snapshot tidak dapat dipastikan karena foldernya tidak terbaca'); }
    }
  }
  return summary;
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
    results.push([root, { available: 0, active: 0, historical: 0, failed: 1, warned: 0, unsettled: 0 }]);
  }
}
const verdict = ({ failed, unsettled, warned }) => failed ? 'FAIL' : unsettled ? 'INCONCLUSIVE' : warned ? 'WARN' : 'PASS';
const total = (key) => results.reduce((n, [, r]) => n + r[key], 0);
const cells = (name, a, b, c, mark = '') => `${name.padEnd(20)} ${String(a).padStart(9)} ${String(b).padStart(13)} ${String(c).padStart(19)}  ${mark}`.trimEnd();
console.log(`\n========== hasil ==========\n${cells('Project', 'transkrip', 'gagal aktif', 'gagal tanpa sumber')}`);
for (const [root, r] of results) console.log(cells(path.basename(root), r.available, r.active, r.historical, verdict(r)));
if (results.length > 1) console.log(cells('Total', total('available'), total('active'), total('historical')));
console.log(`\nHasil · ${total('failed') ? 'FAIL' : total('unsettled') ? 'INCONCLUSIVE' : total('warned') ? 'PASS WITH WARNINGS' : 'PASS'}`);
// Hasil yang belum konklusif perlu diulang, jadi tidak boleh terbaca sebagai lulus.
if (total('failed') || total('unsettled')) process.exitCode = 1;
