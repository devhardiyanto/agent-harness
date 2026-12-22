import fs from 'node:fs';
import path from 'node:path';
import { cmpVer } from '../util.mjs';
import { mergeSettings } from './settings.mjs';

const DROP_1X = ['allow_paths', 'protected_paths', 'schema_paths', 'gate', 'checks', 'quick', 'amend', 'ship', 'context', 'knowledge', 'baseline', 'store',
  'align', 'stop_gate', 'session_item', 'orchestrator', 'handoff', 'intent', 'recap', 'memory', 'playbooks', 'pilot', 'tidy', 'item', 'bidang', 'growth', 'plane', 'executor'];

export function renderStage({ target, kernel, version, stamp, services, worktrees = [], servicesDir, mode, update, slug,
  previous, projectName, rootBranch, owned, warnings }) {
  const { hadV1, config: oldCfg, version: installedVer } = previous;
  const staging = path.join(target, '.harness-staging');
  fs.mkdirSync(staging, { recursive: true });
  const stage = fs.mkdtempSync(path.join(staging, stamp + '-'));
  try {
    fs.cpSync(kernel, stage, { recursive: true });
    // config
    const cfgP = path.join(stage, 'harness.config.json');
    const defaults = JSON.parse(fs.readFileSync(cfgP, 'utf8'));
    // Pasang ulang/update di atas v1: nilai config milik user menang atas bawaan kernel (root_branch, protected_branches, gate, checks, baseline, blok modul lama, dst.).
    // Kunci baru dari kernel tetap masuk lewat penggabungan mendalam; array diganti utuh oleh nilai user.
    const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
    const merge = (a, b) => Object.fromEntries(Object.entries({ ...a, ...b }).map(([key, value]) =>
      [key, Object.hasOwn(b, key) && Object.hasOwn(a, key) && isObj(a[key]) && isObj(value) ? merge(a[key], value) : value]));
    const cfg = hadV1 ? merge(defaults, oldCfg) : defaults;
    // 2.0: kunci config 1.x (alur work item, gate, memori lama, Plane) tidak dipakai lagi; dibuang agar config bersih.
    for (const k of DROP_1X) delete cfg[k];
    if (cfg.tui) { delete cfg.tui.ask; delete cfg.tui.menu; }
    // 2.0.2: 'tenang' adalah bawaan lama, bukan pilihan user → ikut bawaan baru 'kapsul' sekali saat naik dari < 2.0.2.
    if (cfg.tui && cfg.tui.theme === 'tenang' && hadV1 && installedVer && cmpVer(installedVer, '2.0.2') < 0) cfg.tui.theme = 'kapsul';
    cfg.harness_version = version;
    cfg.services_dir = servicesDir;
    cfg.project = projectName || (hadV1 && oldCfg.project) || path.basename(target);
    cfg.root_branch = rootBranch || (hadV1 && oldCfg.root_branch) || 'main';
    const oldServices = hadV1 && Array.isArray(oldCfg.services) ? oldCfg.services : [];
    // Worktree di services_dir bukan service; nama yang tercatat dari update lama ikut dibuang.
    cfg.services = [...new Set([...oldServices, ...services.map((s) => s.name)])].filter((n) => !worktrees.includes(n));
    cfg.layout = cfg.services.length ? 'multi-repo' : 'single';
    fs.writeFileSync(cfgP, JSON.stringify(cfg, null, 2) + '\n');
    // peta draft
    const mapP = path.join(stage, 'docs', '_map.md');
    let map = fs.readFileSync(mapP, 'utf8');
    const rows = services.map((s) => `| ${s.name} | ${s.stack} | UNKNOWN | UNKNOWN | UNKNOWN | ${s.branch} |`).join('\n');
    map = map.replace('|---|---|---|---|---|---|\n', `|---|---|---|---|---|---|\n${rows}${rows ? '\n' : ''}`).replace('updated: null', `updated: ${new Date().toISOString().slice(0, 10)}`);
    if (fs.existsSync(path.join(target, 'docs', '_map.md'))) map = fs.readFileSync(path.join(target, 'docs', '_map.md'), 'utf8'); // peta hasil onboard milik user
    fs.writeFileSync(mapP, map);
    // rule per service
    for (const s of services) {
      const body = `---\npaths:\n  - "${servicesDir}/${s.name}/**"\n---\n# Service: ${s.name}\n\n- Stack (terdeteksi installer, belum diverifikasi): ${s.stack}\n- Branch default: ${s.branch}\n` +
        `- Sebelum mengedit: baca \`docs/knowledge/${s.name}/summary.md\` dan \`patterns.md\` bila ada; bila belum ada, jalankan skill bootstrap ringkas sesuai B-05.\n` +
        `- Perintah terdeteksi: ${s.commands.length ? s.commands.map((c) => `\`${c}\``).join(', ') : 'UNKNOWN'}\n` +
        `- Edit kode hanya oleh agent spesialis, dengan akun git service ini (\`.claude/rules/git.md\`).\n`;
      // svc-*.md hasil verifikasi/penyuntingan user (stack sebenarnya, baseline, perintah terbukti, aturan migrasi) tidak boleh kembali ke templat deteksi.
      const mine = path.join(target, '.claude', 'rules', `svc-${s.name}.md`);
      let rule = body;
      if (hadV1 && fs.existsSync(mine)) {
        const old = fs.readFileSync(mine, 'utf8');
        // Hanya pindahkan pola templat bawaan di frontmatter.
        const pattern = /^(---\r?\npaths:\r?\n  - ")source-code(\/[^"\r\n]+")(?=\r?\n---)/;
        rule = old.replace(pattern, (match, prefix, suffix) =>
          suffix === `/${s.name}/**"` ? prefix + servicesDir + suffix : match);
      }
      fs.writeFileSync(path.join(stage, '.claude', 'rules', `svc-${s.name}.md`), rule);
    }
    const setP = path.join(stage, '.claude', 'settings.json');
    const st = mergeSettings(JSON.parse(fs.readFileSync(setP, 'utf8')), { target, hadV1, layout: cfg.layout, warnings });
    fs.writeFileSync(setP, JSON.stringify(st, null, 2) + '\n');
    fs.writeFileSync(path.join(stage, '.claude', 'harness.manifest.json'), JSON.stringify({
      version, files: [...owned].filter((f) => !/harness\.(version|manifest)/.test(f)).sort(),
    }, null, 2) + '\n');
    fs.writeFileSync(path.join(stage, '.claude', 'harness.version'), JSON.stringify({
      version, installed_at: new Date().toISOString(), installer_repo: slug, mode: update ? 'update' : mode,
      ...(update && installedVer ? { previous: installedVer } : {}),
    }, null, 2) + '\n');
    // verifikasi staging
    for (const f of ['AGENTS.md', 'CLAUDE.md', 'harness.config.json', '.claude/settings.json', 'docs/_map.md',
      '.claude/hooks/guard.mjs', '.claude/hooks/lib.mjs', '.claude/hooks/metrics-auto.mjs', '.claude/hooks/metrics-session.mjs']) {
      if (!fs.existsSync(path.join(stage, f))) throw new Error(`staging tidak lengkap: ${f}`);
    }
    JSON.parse(fs.readFileSync(setP, 'utf8')); JSON.parse(fs.readFileSync(cfgP, 'utf8'));
    return stage;
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}
