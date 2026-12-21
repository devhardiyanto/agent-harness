import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readMetrics } from './metrics-store.mjs';
import { readJson } from './lib.mjs';
import * as memory from './memory.mjs';
import * as knowledge from './knowledge.mjs';
import * as gitauth from './gitauth.mjs';
import * as agy from './agy.mjs';
import * as simpul from './simpul.mjs';
import { junkTopics, misnamedTopics } from './topics.mjs';
import { interactive } from './terminal.mjs';
import { doctorView } from './dashboard-health.mjs';
import { table, summaryHint } from './format.mjs';

function checkMetrics(root, cfg, version, add) {
  const label = 'metrik lokal';
  const info = `harness ${version ?? '—'} · retensi ${cfg.metrics.retention_days} hari`;
  if (!cfg.metrics.enabled) return add(label, 'INFO', `${info} · nonaktif lewat metrics.enabled`);
  const { events, invalid, duplicates } = readMetrics(root, cfg);
  if (invalid || duplicates) {
    return add(label, 'PERINGATAN', `${info} · ${invalid} masalah baca/format · ${duplicates} duplikat · periksa .claude/state/metrics/`);
  }
  if (!events.length) return add(label, 'INFO', `${info} · belum ada catatan dalam retensi → metrics inspect`);
  add(label, 'OK', `${info} · ${events.length} catatan · versi pencatat terakhir ${events.at(-1).version}`);
}

export function doctor(root, cfg, flag) {
  const rows = [];
  const add = (name, res, note = '') => rows.push([name, res, note]);
  const ok = (name, pass, hint = '') => add(name, pass ? 'OK' : 'GAGAL', pass ? '' : hint);
  const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8', shell: process.platform === 'win32' && c === 'claude', ...(c === 'agy' ? { windowsHide: true } : {}) });
  ok('node >= 22', Number(process.versions.node.split('.')[0]) >= 22, process.versions.node);
  ok('git', sh('git', ['--version']).status === 0, 'pasang git');
  const gh = sh('gh', ['--version']);
  ok('gh', gh.status === 0, 'pasang GitHub CLI + gh auth login');
  const ver = readJson(path.join(root, '.claude', 'harness.version'));
  ok('.claude/harness.version', !!(ver && ver.version), 'node <agent-harness>/install.mjs . --update');
  ok('versi config = versi terpasang', !ver || cfg.harness_version === ver.version, `config ${cfg.harness_version} ≠ ${ver && ver.version}`);
  checkMetrics(root, cfg, ver?.version, add);
  const settings = readJson(path.join(root, '.claude', 'settings.json'));
  ok('.claude/settings.json', !!settings, 'hilang');
  const refs = [...new Set(JSON.stringify(settings || {}).match(/\.claude\/hooks\/[\w.-]+\.mjs/g) || [])];
  const missing = refs.filter((r) => !fs.existsSync(path.join(root, r)));
  ok('hook yang dirujuk ada', !missing.length, missing.join(', '));
  ok('AGENTS.md', fs.existsSync(path.join(root, 'AGENTS.md')), 'hilang');
  const bad = cfg.services.filter((s) => !fs.existsSync(path.join(root, cfg.services_dir, s)));
  ok('service di config ada di disk', !bad.length, bad.join(', '));
  if (cfg.layout === 'multi-repo') {
    const iso = [settings, readJson(path.join(root, '.claude', 'settings.local.json'))].map((s) => s && s.worktree && s.worktree.bgIsolation);
    ok('sesi background tidak pindah worktree', iso.includes('none'), 'install --update menambahkan worktree.bgIsolation = "none"');
  }
  if (gh.status === 0 && cfg.services.length) {
    const g = gitauth.plan(root, cfg);
    const accts = [...new Set(g.map((r) => r.account).filter(Boolean))];
    if (!accts.length) add('akun git per service', 'INFO', 'isi "git": {"default_account": "<akun>"} di harness.config.json, lalu git-auth --apply');
    else {
      const noTok = accts.filter((a) => !gitauth.tokenAvailable(a));
      ok('gh login untuk akun service', !noTok.length, `belum login: ${noTok.join(', ')} → gh auth login`);
      const notSet = g.filter((r) => r.status === 'belum terpasang').map((r) => r.svc);
      ok('akses git per service (helper HTTPS atau SSH)', !notSet.length, `${notSet.join(', ')} → node .claude/hooks/harness.mjs git-auth --apply`.slice(0, 300));
      const other = g.filter((r) => !gitauth.OK_STATUS(r.status) && r.status !== 'belum terpasang');
      if (other.length) add('service di luar git-auth', 'INFO', other.map((r) => `${r.svc}: ${r.status}`).join(' | ').slice(0, 300));
    }
  }
  let fresh = 0;
  if (cfg.services.length) {
    const kn = cfg.services.map((s) => knowledge.serviceStatus(root, cfg, s));
    knowledge.writeCache(root, kn);
    fresh = kn.filter((r) => knowledge.cacheState(r) === 'ok').length;
    const miss = kn.filter((r) => r.state === 'belum ada').map((r) => r.svc);
    const old = kn.filter((r) => r.state.startsWith('usang')).map((r) => r.svc);
    const unknown = kn.filter((r) => knowledge.cacheState(r) === 'unknown').map((r) => r.svc);
    const note = [
      miss.length ? `belum ada: ${miss.join(', ')}` : '',
      old.length ? `usang: ${old.join(', ')}` : '',
      unknown.length ? `umur tidak terbaca: ${unknown.join(', ')}` : '',
    ].filter(Boolean).join(' · ');
    add('knowledge service', note ? 'INFO' : 'OK', note.slice(0, 300));
  }
  const badRe = cfg.deny_commands.filter((re) => { try { new RegExp(re); return false; } catch { return true; } });
  if (badRe.length) add('deny_commands valid', 'PERINGATAN', `pola rusak (dilewati guard): ${badRe.join(', ')}`);
  const plan = memory.plan(root, cfg);
  const memoryPath = (r) => r.kind === 'user' ? '~/.harness/USER.md' : 'docs/memory/MEMORY.md';
  const legacyMem = plan.filter((r) => r.legacy).map(memoryPath);
  if (legacyMem.length) add('format memori', 'PERINGATAN', `${legacyMem.join(', ')} masih format 1.x (§) → node .claude/hooks/harness.mjs memori --rapikan`);
  const split = simpul.isSplit(root);
  if (split) {
    const nodes = simpul.listNodes(root);
    const ws = simpul.workingSet(root, cfg, nodes);
    for (const issue of ws.issues) add('simpul dilewati', 'PERINGATAN', issue);
    const current = plan.find((r) => r.kind === 'project')?.text ?? '';
    const synced = simpul.inSync(root, cfg, ws, current);
    add('memori berjaringan', synced ? 'OK' : 'PERINGATAN', synced
      ? `${ws.total} simpul · working set ${ws.slugs.length}`
      : 'MEMORY.md tidak sesuai simpul → node .claude/hooks/harness.mjs memori --bangun');
    const { longWithoutSummary } = simpul.summaryStats(nodes);
    if (longWithoutSummary) add('simpul panjang', 'INFO', summaryHint(longWithoutSummary));
  } else if (!legacyMem.length && plan.some((r) => r.kind === 'project' && r.entries)) {
    add('memori berjaringan', 'INFO', 'memori masih satu berkas → node .claude/hooks/harness.mjs memori --pecah (rencana dulu, B-08)');
  }

  // B-09: memori bawaan Claude Code berjalan paralel, di luar guard dan git.
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const autoDir = path.join(claudeDir, 'projects', path.resolve(root).replace(/[^a-zA-Z0-9]/g, '-'), 'memory');
  let auto = []; try { auto = fs.readdirSync(autoDir).filter((f) => f.endsWith('.md')); } catch { /* tidak ada */ }
  if (auto.length) add('memori bawaan Claude Code', 'PERINGATAN', `${auto.length} berkas di ${autoDir} → pindahkan ke simpul docs/memory/f atau USER.md, lalu hapus (B-09)`);
  const full = plan.filter((r) => r.before !== undefined && !r.legacy && r.count >= 0.9 * r.limit && !(split && r.kind === 'project'));
  const warnings = full.map((r) => `${memoryPath(r)} ${r.count}/${r.limit} → node .claude/hooks/harness.mjs memori`);
  add('kapasitas memori', full.length ? 'PERINGATAN' : 'OK', warnings.join(' · ') || '< 90% batas');
  const junk = junkTopics(root);
  if (junk.length) add('topik kosong', 'INFO', `${junk.map((t) => t.rel).join(', ')} → tanpa berkas berisi, boleh dihapus`.slice(0, 400));
  const misnamed = misnamedTopics(root);
  if (misnamed.length) add('topik salah nama', 'INFO', `${misnamed.map((t) => t.rel).join(', ')} → berisi berkas; ganti nama sesuai isinya (git mv), jangan dihapus`.slice(0, 400));
  if (cfg.second_opinion.agy) {
    const a = sh('agy', ['--help']);
    const available = a.status === 0 || /Usage of agy/.test(`${a.stdout}${a.stderr}`);
    add('agy (opini kedua)', available ? 'OK' : 'PERINGATAN', a.error
      ? 'agy tidak ada di PATH → pasang Antigravity CLI, atau matikan second_opinion.agy'
      : 'pastikan pemakaian data dimatikan di Settings Antigravity (tidak bisa dicek dari sini)');
    if (!a.error && (cfg.second_opinion.model || cfg.second_opinion.model_audit || cfg.second_opinion.model_task)) {
      const probs = agy.checkModels(cfg, sh('agy', ['models']).stdout);
      const models = ['review', 'audit', 'task'].map((mode) => `${mode} ${agy.modelFor(cfg, mode) || 'bawaan'}`);
      add('model agy', probs.length ? 'PERINGATAN' : 'OK', probs.length ? probs.join(' · ') : models.join(' · '));
    }
  }
  const leftovers = ['docs/work', 'docs/topik', 'docs/reports', '.harness'].filter((p) => fs.existsSync(path.join(root, p)));
  if (leftovers.length) add('sisa 1.x', 'INFO', `${leftovers.join(', ')} → skill remap`);
  // --json: dibaca harness-update.mjs (tanpa mencocokkan teks tabel).
  if (flag('json')) console.log(JSON.stringify(rows.map(([cek, hasil, catatan]) => ({ cek, hasil, catatan }))));
  else if (interactive()) console.log(doctorView(root, cfg, { rows, fresh, present: cfg.services.length - bad.length, plan, split, detail: flag('detail') }));
  else console.log(table(['cek', 'hasil', 'catatan'], rows));
  if (rows.some((r) => r[1] === 'GAGAL')) process.exit(2);
}
