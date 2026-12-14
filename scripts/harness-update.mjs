#!/usr/bin/env node
// `harness update`: perbarui harness di root project ke main.
//   node scripts/harness-update.mjs <root>... [--dry-run] [--push] [--no-pull] [--no-plugin]
//   node scripts/harness-update.mjs --all                 semua project terdaftar (~/.harness/projects.json)
//   node scripts/harness-update.mjs <root> --rollback     revert commit update harness terakhir (git revert; tidak ada push)
// Alur per root: tentukan root git → pastikan di root_branch (pindah bila bersih, berhenti bila ada perubahan tracked; .harness/ diabaikan)
//   → git fetch origin <branch> + pull --ff-only → installer --update --in-place (commit "chore(harness): update to vX.Y.Z", tanpa kredit apa pun)
//   → doctor → push ke origin/<branch> hanya bila config update.autoPush atau --push → laporan.
// Skill (plugin harness, global/scope user) ikut diperbarui sekali per eksekusi (best-effort; lewati dengan --no-plugin).
// Berkas milik user (docs/discussion, work item, knowledge, config, rule/agent buatan sendiri) tidak ditimpa: itu perilaku install.mjs --update.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkedConfig } from '../kernel/.claude/hooks/config-check.mjs';
import { readProjects } from './projects.mjs';
import { ROOT, readVer, tail, claude, isMainScript, installedOf } from './util.mjs';

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const DRY = flag('dry-run');
const g = (cwd, args, ms = 120000) => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: ms });
const gout = (cwd, args) => { const r = g(cwd, args); return r.status === 0 ? r.stdout.trim() : ''; };
// perubahan tracked selain di bawah .harness/ (yang memang tidak di-commit)
const dirtyTracked = (cwd) => g(cwd, ['status', '--porcelain', '--untracked-files=no']).stdout.split('\n').filter((l) => l.trim() && !/^.. "?\.harness\//.test(l));

export function doctorStatus(result) {
  let rows;
  try { rows = JSON.parse(result.stdout); } catch { return 'GAGAL (laporan doctor tidak terbaca)'; }
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) =>
    typeof r?.cek === 'string' && r.cek.trim() && ['OK', 'INFO', 'PERINGATAN', 'GAGAL'].includes(r.hasil))) {
    return 'GAGAL (laporan doctor tidak valid)';
  }
  const bad = rows.filter((r) => r.hasil === 'GAGAL').map((r) => r.cek);
  return result.status === 0 && !bad.length ? 'OK' : `GAGAL (${bad.join(', ') || 'lihat doctor'})`;
}

export function updateRoot(root, { dry = DRY, push = flag('push'), pull = !flag('no-pull'), rollback = flag('rollback') } = {}) {
  const rep = { root, steps: [], ok: false, pushed: false };
  const step = (s) => rep.steps.push(s);
  const stop = (why) => { rep.error = why; return rep; };
  if (!fs.existsSync(path.join(root, '.claude', 'harness.version'))) return stop('bukan root ber-harness (.claude/harness.version tidak ada)');
  const top = gout(root, ['rev-parse', '--show-toplevel']);
  if (!top) return stop('bukan repo git');
  let cfg;
  try { cfg = checkedConfig(root); } catch (error) { return stop(error.message); }
  const branch = cfg.root_branch || 'main';
  rep.branch = branch;
  const cur = gout(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const hasOrigin = g(root, ['remote', 'get-url', 'origin']).status === 0;

  if (rollback) {
    if (cur !== branch) return stop(`rollback hanya di ${branch} (sekarang: ${cur || 'detached'})`);
    if (dirtyTracked(root).length) return stop('ada perubahan tracked yang belum di-commit; commit/stash dulu');
    const sha = gout(root, ['log', '-n', '1', '--format=%H', '--grep=^chore(harness): update to v']);
    if (!sha) return stop('tidak ada commit "chore(harness): update to v…" untuk dibatalkan');
    const lastVersionChange = gout(root, ['log', '-1', '--format=%H', '--', '.claude/harness.version']);
    if (lastVersionChange !== sha) return stop('update terakhir sudah dibatalkan atau versi berubah lagi; periksa riwayat sebelum rollback');
    const subj = gout(root, ['log', '-n', '1', '--format=%s', sha]);
    if (dry) { step(`(dry run) git revert ${sha.slice(0, 8)} "${subj}"`); rep.ok = true; return rep; }
    const r = g(root, [
      '-c', 'user.name=' + (gout(root, ['config', 'user.name']) || 'harness-installer'),
      '-c', 'user.email=' + (gout(root, ['config', 'user.email']) || 'harness@localhost'),
      'revert', '--no-edit', sha,
    ]);
    if (r.status !== 0) { g(root, ['revert', '--abort']); return stop(`git revert gagal: ${tail(r)}`); }
    step(`revert ${sha.slice(0, 8)} "${subj}"`); rep.ok = true; rep.note = 'tidak di-push; push manual bila perlu'; return rep;
  }

  // 1. pastikan di root_branch
  if (cur !== branch) {
    if (dirtyTracked(root).length) return stop(`sedang di ${cur || 'detached'} dengan perubahan tracked; commit/stash dulu, lalu ulangi (update harus di ${branch})`);
    if (dry) step(`(dry run) git switch ${branch}`);
    else { const r = g(root, ['switch', branch]); if (r.status !== 0) return stop(`gagal pindah ke ${branch}: ${tail(r)}`); step(`pindah ${cur || 'detached'} → ${branch}`); }
  } else if (dirtyTracked(root).length) return stop(`ada perubahan tracked di ${branch}; commit/stash dulu`);
  // 2. sinkron dengan remote
  if (hasOrigin && !dry) {
    const f = g(root, ['fetch', 'origin', branch]);
    if (f.status !== 0) return stop(`git fetch origin ${branch} gagal: ${tail(f)}`);
    const p = g(root, ['pull', '--ff-only', 'origin', branch]);
    if (p.status !== 0) return stop(`git pull --ff-only gagal (history menyimpang?): ${tail(p)}`);
    step(`fetch + pull --ff-only origin/${branch}`);
  } else step(hasOrigin ? `(dry run) fetch + pull origin/${branch}` : 'tidak ada remote origin: sinkronisasi dilewati');
  // 3. installer sendiri
  const before = installedOf(root) || '?';
  if (!pull) step('--no-pull melewati pull installer saja; sinkronisasi root tetap berlaku');
  if (pull && !dry && !gout(ROOT, ['status', '--porcelain', '--untracked-files=no'])) {
    const r = g(ROOT, ['pull', '--ff-only']);
    step(r.status === 0 ? 'installer: pull --ff-only' : `installer: pull dilewati (${tail(r)})`);
  }
  const ver = readVer();
  rep.from = before; rep.to = ver;
  const previousHead = gout(root, ['rev-parse', '--verify', 'HEAD']);
  const ins = spawnSync(process.execPath, [
    path.join(ROOT, 'install.mjs'), root, '--update', '--in-place', '--yes',
    '--commit-message', `chore(harness): update to v${ver}`, ...(dry ? ['--dry-run'] : []),
  ], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ins.status !== 0) return stop(`installer gagal: ${tail(ins)}`);
  // Sudah terbaru = versi terpasang sama dengan installer (installer keluar tanpa mengubah apa pun).
  const upToDate = before === ver;
  if (!dry && !upToDate) {
    const head = gout(root, ['rev-parse', '--verify', 'HEAD']);
    if (!head || head === previousHead || installedOf(root) !== ver ||
        gout(root, ['log', '-1', '--format=%H', '--', '.claude/harness.version']) !== head) {
      return stop('commit update tidak terverifikasi; periksa git status dan riwayat lokal');
    }
    rep.commit = head;
  }
  step(upToDate ? `sudah terbaru (${ver}); tidak ada perubahan` : dry ? `(dry run) ${before} → ${ver}` : `terapkan ${before} → ${ver} + commit "chore(harness): update to v${ver}"`);
  if (dry) { rep.ok = true; return rep; }
  // 4. doctor
  const doc = spawnSync(process.execPath, [path.join(root, '.claude', 'hooks', 'harness.mjs'), 'doctor', '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  rep.doctor = doctorStatus(doc);
  step(`doctor: ${rep.doctor}`);
  if (rep.doctor !== 'OK') {
    const recovery = rep.commit ? `commit lokal ${rep.commit.slice(0, 8)} tetap ada; periksa doctor atau jalankan update --rollback` : 'jalankan doctor untuk rincian';
    return stop(`doctor gagal, tanpa push; ${recovery}`);
  }
  // 5. push hanya bila diizinkan
  const auto = (cfg.update && cfg.update.autoPush) === true;
  if (!upToDate && hasOrigin && (auto || push)) {
    const r = g(root, ['push', 'origin', branch]);
    if (r.status !== 0) return stop(`push gagal: ${tail(r)}. Commit ${rep.commit.slice(0, 8)} tetap lokal; periksa remote sebelum push manual.`);
    rep.pushed = true;
    step(`push origin ${branch}`);
  }
  rep.ok = true;
  return rep;
}

export function updatePlugin() {
  const v = claude(['--version']);
  if (v.error || v.status !== 0) return 'plugin: claude tidak ditemukan di PATH; skill tidak diperbarui (jalankan: node scripts/update-all.mjs --setup-plugin)';
  claude(['plugin', 'marketplace', 'update', 'harness-marketplace']);
  const u = claude(['plugin', 'update', 'harness@harness-marketplace', '--scope', 'user']);
  return u.status === 0
    ? 'plugin harness (global): diperbarui; berlaku di sesi berikutnya atau /reload-plugins'
    : `plugin harness (global): gagal (${tail(u)}); belum terpasang? node scripts/update-all.mjs --setup-plugin`;
}

function show(r) {
  console.log(`\n## ${r.root}\n${r.steps.map((s) => `- ${s}`).join('\n')}`);
  if (r.error) console.log(`GAGAL: ${r.error}`);
  else console.log(`${r.from ? `versi: ${r.from} → ${r.to} · ` : ''}branch: ${r.branch} · di-push: ${r.pushed ? 'ya' : 'tidak'}${r.note ? ` · ${r.note}` : ''}`);
}

if (isMainScript(import.meta.url)) {
  const roots = flag('all') ? readProjects() : argv.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));
  if (!roots.length) { console.error('pakai: harness-update.mjs <root>... | --all [--dry-run] [--push] [--no-pull] [--rollback]'); process.exit(1); }
  let failed = 0;
  const notes = [];
  if (!flag('no-plugin') && !DRY && !flag('rollback')) notes.push(updatePlugin());
  for (const root of roots) {
    try {
      const r = updateRoot(root);
      show(r);
      if (!r.ok) failed++;
    } catch (error) {
      failed++;
      show({ root, steps: [], error: error.message });
    }
  }
  for (const n of notes) console.log(`\n- ${n}`);
  process.exit(failed ? 1 : 0);
}
