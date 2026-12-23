#!/usr/bin/env node
// Pemeriksa konsistensi repo. Deterministik, tanpa dependency, tanpa jaringan.
// Pakai:  node scripts/check-repo.mjs        (exit 1 bila ada yang gagal)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const has = (p) => fs.existsSync(path.join(ROOT, p));
const walk = (dir, out = []) => {
  const d = path.join(ROOT, dir);
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p.split(path.sep).join('/'));
  }
  return out;
};
const json = (p) => JSON.parse(read(p));

const results = [];
function check(name, fn) {
  const errs = [];
  try { fn((m) => errs.push(m)); } catch (e) { errs.push(`pemeriksaan error: ${e.message}`); }
  results.push({ name, errs });
}

// 1. JSON valid
check('JSON valid', (bad) => {
  for (const f of ['package.json', 'kernel/harness.config.json', 'kernel/.claude/settings.json', 'plugin/.claude-plugin/plugin.json', '.claude-plugin/marketplace.json']) {
    try { json(f); } catch (e) { bad(`${f}: ${e.message}`); }
  }
});

// 2. versi konsisten
check('versi konsisten (VERSION, package.json, config kernel, plugin.json, lib.mjs)', (bad) => {
  const v = read('VERSION').trim();
  const vals = {
    'package.json': json('package.json').version,
    'kernel/harness.config.json': json('kernel/harness.config.json').harness_version,
    'plugin/.claude-plugin/plugin.json': json('plugin/.claude-plugin/plugin.json').version,
  };
  if (!/^\d+\.\d+\.\d+$/.test(v)) bad(`VERSION bukan semver: "${v}"`);
  vals['kernel/.claude/hooks/lib.mjs'] = (/harness_version:\s*'([^']+)'/.exec(read('kernel/.claude/hooks/lib.mjs')) || [])[1];
  for (const [f, x] of Object.entries(vals)) if (x !== v) bad(`${f} = ${x}, VERSION = ${v}`);
});

// 3. skill: SKILL.md ada, name = nama folder, description terisi
const skillDirs = fs.existsSync(path.join(ROOT, 'plugin/skills')) ? fs.readdirSync(path.join(ROOT, 'plugin/skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
check('skill: SKILL.md valid dan namanya sama dengan folder', (bad) => {
  if (!skillDirs.length) bad('plugin/skills kosong');
  if (skillDirs.length > 14) bad(`terlalu banyak skill (${skillDirs.length}); batas 14`);
  for (const d of skillDirs) {
    const f = `plugin/skills/${d}/SKILL.md`;
    if (!has(f)) { bad(`${f} tidak ada`); continue; }
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(f));
    if (!m) { bad(`${f}: frontmatter tidak ada`); continue; }
    const name = /^name:\s*(.+)$/m.exec(m[1])?.[1].trim();
    const desc = /^description:\s*(.+)$/m.exec(m[1])?.[1].trim();
    if (name !== d) bad(`${f}: name "${name}" != folder "${d}"`);
    if (!desc) bad(`${f}: description kosong`);
  }
});

// 4. setiap /harness:<x> yang dirujuk adalah skill atau perintah hook yang dikenal
check('rujukan /harness:<perintah> menunjuk skill yang ada', (bad) => {
  const known = new Set(skillDirs); // perintah /harness:<x> = skill; tidak ada perintah lain (hook hanya memproses ketikan skill yang sama)
  const files = [...walk('kernel'), ...walk('plugin'), 'README.md', 'install.mjs'].filter((f) => /\.(md|mjs|json)$/.test(f));
  for (const f of files) {
    for (const m of read(f).matchAll(/(?<=^|[\s`"'])\/harness:([a-z][a-z-]*)/gm)) {
      if (!known.has(m[1])) bad(`${f}: /harness:${m[1]} tidak ada sebagai skill`);
    }
  }
});

// 5. modul yang sudah dibuang tidak boleh dirujuk lagi di kernel dan plugin
check('tidak ada rujukan ke modul yang dibuang (executor, dispatch, plane, lean, graphify)', (bad) => {
  const banned = /\/harness:(dispatch|plane|lean)\b|executor\.enabled|scripts\/executor|--with-executor|graphify|knowledge\/graph/i;
  for (const f of [...walk('kernel'), ...walk('plugin')].filter((x) => /\.(md|mjs|json)$/.test(x))) {
    const m = banned.exec(read(f));
    if (m) bad(`${f}: memuat "${m[0]}"`);
  }
});

// 6. hook yang dirujuk settings.json ada, dan sintaksnya valid
check('hook di settings.json ada dan sintaks Node valid', (bad) => {
  const st = read('kernel/.claude/settings.json');
  const names = new Set([...st.matchAll(/\.claude\/hooks\/([A-Za-z0-9_.-]+\.mjs)/g)].map((m) => m[1]));
  if (!names.size) bad('settings.json tidak merujuk hook apa pun');
  for (const n of names) if (!has(`kernel/.claude/hooks/${n}`)) bad(`hook ${n} dirujuk tetapi tidak ada`);
  for (const f of [...walk('kernel/.claude/hooks'), 'install.mjs', ...walk('scripts')].filter((x) => x.endsWith('.mjs'))) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
    if (r.status !== 0) bad(`${f}: ${(r.stderr || '').split('\n')[0]}`);
  }
});

// 7. kernel lengkap untuk installer, dan template work item lengkap
check('kernel lengkap (hook, skill topik/remap/summarize/bootstrap)', (bad) => {
  for (const f of [
    'AGENTS.md', 'CLAUDE.md', 'harness.config.json', '.claude/settings.json', '.claude/hooks/guard.mjs', '.claude/hooks/lib.mjs',
    '.claude/hooks/harness.mjs', '.claude/hooks/statusline.mjs', 'docs/_map.md', '.claude/skills/topic/SKILL.md', '.claude/skills/belajar/SKILL.md',
    '.claude/hooks/knowledge.mjs', '.claude/hooks/memory.mjs', '.claude/skills/remap/SKILL.md', '.claude/skills/summarize/SKILL.md', '.claude/skills/bootstrap/SKILL.md',
  ]) {
    if (!has(`kernel/${f}`)) bad(`kernel/${f} tidak ada`);
  }
  for (const f of walk('kernel/.claude/rules')) if (!read(f).trim()) bad(`${f} kosong`);
  // 1.11.0: ID rule (antislop R-xx): tiap butir rule ber-ID "X-NN.", unik lintas berkas; satu prefiks per berkas
  const seen = new Map();
  for (const f of walk('kernel/.claude/rules')) {
    let code = false; const prefixes = new Set();
    for (const l of read(f).split(/\r?\n/)) {
      if (l.startsWith('```')) code = !code;
      if (code || !/^- /.test(l)) continue;
      const m = /^- ([A-Z])-(\d{2})\. /.exec(l);
      if (!m) { bad(`${f}: butir tanpa ID "X-NN." → ${l.slice(0, 50)}`); continue; }
      prefixes.add(m[1]);
      const id = `${m[1]}-${m[2]}`;
      if (seen.has(id)) bad(`ID rule ${id} ganda: ${seen.get(id)} dan ${f}`); else seen.set(id, f);
    }
    if (prefixes.size > 1) bad(`${f}: lebih dari satu prefiks ID (${[...prefixes].join(',')})`);
  }
});

// 8. berkas yang selalu dimuat harus tetap kecil
check('AGENTS.md dan CLAUDE.md kernel tetap ramping (<= 80 baris)', (bad) => {
  for (const f of ['kernel/AGENTS.md', 'kernel/CLAUDE.md']) {
    const n = read(f).split(/\r?\n/).length;
    if (n > 80) bad(`${f}: ${n} baris (batas 80)`);
  }
});

// 9. marketplace menunjuk plugin yang ada
check('marketplace menunjuk plugin yang ada', (bad) => {
  const mk = json('.claude-plugin/marketplace.json');
  for (const p of mk.plugins || []) {
    const src = String(p.source || '').replace(/^\.\//, '');
    if (!has(`${src}/.claude-plugin/plugin.json`)) bad(`plugin "${p.name}": ${src}/.claude-plugin/plugin.json tidak ada`);
  }
});

// 10. hook memakai exec form (command "node" + args): tanpa shell, jalan sama di PowerShell dan Git Bash
check('hook settings.json memakai exec form (command: node + args)', (bad) => {
  const st = json('kernel/.claude/settings.json');
  for (const [ev, groups] of Object.entries(st.hooks || {})) for (const g of groups) for (const h of g.hooks || []) {
    if (h.command !== 'node' || !Array.isArray(h.args) || !h.args.length) bad(`${ev}: hook harus {command:"node", args:[...]} (ditemukan ${JSON.stringify(h.command)})`);
    else if (!/^\$\{CLAUDE_PROJECT_DIR\}\/\.claude\/hooks\/[\w.-]+\.mjs$/.test(h.args[0])) bad(`${ev}: args[0] bukan path hook di \${CLAUDE_PROJECT_DIR}: ${h.args[0]}`);
  }
  // Guard tetap memblokir kesalahan. Pencatatan di akhir sesi tidak boleh menjadi gerbang alur.
  const expected = { PreToolUse: 'guard.mjs', SessionEnd: 'metrics-auto.mjs' };
  for (const ev of Object.keys(st.hooks || {})) if (!Object.hasOwn(expected, ev)) bad(`hook ${ev} di luar kernel`);
  for (const [ev, name] of Object.entries(expected)) {
    const entries = (st.hooks?.[ev] || []).flatMap((group) => group.hooks || []);
    const [hook] = entries;
    if (entries.length !== 1 || hook.type !== 'command' || hook.args?.[0] !== '${CLAUDE_PROJECT_DIR}/.claude/hooks/' + name) bad(`${ev} harus menjalankan ${name} tepat sekali`);
    else if ((hook.onFailure === 'block') !== (ev === 'PreToolUse')) bad(`kebijakan kegagalan hook ${ev} tidak sesuai`);
  }
});

// 11. agent: frontmatter lengkap, model dikenal; scout/runner Haiku, lucia-rv/iris-au Opus; effort: sonnet high, opus medium (2.2.6)
check('agent: frontmatter valid dan routing model sesuai', (bad) => {
  const opus = 'claude-opus-5-6';
  const sonnet = 'claude-sonnet-5-6';
  if (json('kernel/.claude/settings.json').model !== opus) bad('model sesi utama harus ' + opus);
  const want = { scout: 'haiku', runner: 'haiku', 'lucia-rv': opus, 'iris-au': opus, 'nikola-be': sonnet, 'hana-fe': sonnet, 'freya-dba': sonnet, 'kofi-ops': sonnet, 'soren-qa': sonnet };
  const effortOf = { [sonnet]: 'high', [opus]: 'medium' };
  for (const f of walk('kernel/.claude/agents').filter((x) => x.endsWith('.md'))) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(f));
    if (!m) { bad(`${f}: frontmatter tidak ada`); continue; }
    const name = /^name:\s*(.+)$/m.exec(m[1])?.[1].trim();
    const model = /^model:\s*(.+)$/m.exec(m[1])?.[1].trim();
    if (!name || !/^description:\s*\S/m.test(m[1]) || !/^tools:\s*\S/m.test(m[1])) bad(`${f}: name/description/tools wajib`);
    if (model && ![sonnet, opus, 'haiku', 'inherit'].includes(model)) bad(`${f}: model "${model}" tidak dikenal`);
    if (want[name] && model !== want[name]) bad(`${f}: ${name} harus model ${want[name]} (ditemukan ${model || 'tidak ada'})`);
    if (want[name] && !/^omitClaudeMd:\s*true/m.test(m[1])) bad(`${f}: ${name} harus omitClaudeMd: true`);
    const effort = /^effort:\s*(.+)$/m.exec(m[1])?.[1].trim();
    if (effortOf[model] && effort !== effortOf[model]) bad(`${f}: model ${model} harus effort ${effortOf[model]} (ditemukan ${effort || 'tidak ada'})`);
  }
});

// 12. salinan antislop (1.19.0): hanya teks aturan; tanpa perintah unduh/jaringan, tanpa izin Bash, lisensi ikut, tercatat di THIRD_PARTY.md
check('salinan antislop bersih dan berlisensi', (bad) => {
  const dirs = fs.existsSync(path.join(ROOT, 'kernel/.claude/skills')) ? fs.readdirSync(path.join(ROOT, 'kernel/.claude/skills')).filter((d) => d.startsWith('antislop')) : [];
  if (!dirs.length) return;
  const HOSTS = /^https:\/\/(github\.com|web\.dev|www\.w3\.org|w3\.org|developer\.chrome\.com)\//;
  for (const d of dirs) for (const f of walk(`kernel/.claude/skills/${d}`)) {
    if (!/\.(md|txt)$|LICENSE|VERSION/.test(f)) bad(`${f}: hanya teks yang boleh disalin`);
    const t = read(f);
    if (/\bnpx\s|\bcurl\s+(-|https?:)|\bwget\s|pip install|npm i(nstall)?\s/.test(t)) bad(`${f}: memuat perintah unduh/pasang`);
    if (/^allowed-tools:.*Bash\(/m.test(t)) bad(`${f}: allowed-tools memuat Bash(...)`);
    for (const u of t.match(/https?:\/\/[^\s)`'"<>]+/g) || []) {
      if (!HOSTS.test(u) && !/^https?:\/\/(localhost|example\.)/.test(u) && !/^http:\/\/$/.test(u)) bad(`${f}: URL di luar host rujukan: ${u}`);
    }
  }
  if (!fs.existsSync(path.join(ROOT, 'kernel/.claude/skills/antislop/LICENSE'))) bad('kernel/.claude/skills/antislop/LICENSE tidak ada');
  if (!/antislop[\s\S]*MIT[\s\S]*35b54dc/i.test(fs.existsSync(path.join(ROOT, 'THIRD_PARTY.md')) ? read('THIRD_PARTY.md') : '')) bad('THIRD_PARTY.md tidak mencatat antislop (MIT, commit)');
});

// 13. tidak ada penanda "v1" pada nama produk/skill yang tampil ke user
check('tanpa penanda "v1" pada nama plugin, judul, dan skill', (bad) => {
  for (const f of ['plugin/.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'kernel/AGENTS.md', 'README.md']) {
    const first = f.endsWith('.md') ? read(f).split('\n')[0] : read(f);
    if (/harness[ -]?v1\b/i.test(first)) bad(`${f}: memuat penanda "v1"`);
  }
  for (const d of skillDirs) if (/v\d/.test(d)) bad(`skill ${d}: nama berpenanda versi`);
});

// 14. aturan jawaban ringkas dan kolom nama pada topik baru.
check('aturan jawaban ringkas dan nama deskriptif', (bad) => {
  const style = read('kernel/.claude/output-styles/harness.md');
  for (const marker of ['8 baris', 'Koreksi:', 'kode tanpa arti']) {
    if (!style.includes(marker)) bad(`output style belum memuat ${marker}`);
  }
  const examples = style.match(/^- Buruk: .+\r?\n- Baik: .+/gm) || [];
  for (const shape of ['Pohon', 'Jalur', 'Kartu']) if (!new RegExp(`^#### ${shape}\\b`, 'm').test(style)) bad(`output style belum memuat contoh bentuk ${shape}`);
  if (examples.length < 3) bad('output style perlu tiga pasangan contoh buruk/baik');
  const rules = read('kernel/.claude/rules/output.md');
  for (let id = 8; id <= 16; id++) {
    const code = `O-${String(id).padStart(2, '0')}`;
    if (!rules.includes(`- ${code}. `)) bad(`aturan ${code} belum ada`);
  }
  const topics = read('kernel/.claude/hooks/topics.mjs');
  for (const [name, tables] of [['TOPIC_MD', 2], ['PLAN_MD', 1]]) {
    const start = topics.indexOf(`const ${name} =`);
    const end = topics.indexOf('`;', start);
    const template = start >= 0 && end >= 0 ? topics.slice(start, end) : '';
    if (/^\|\s*#\s*\|/m.test(template) || (template.match(/^\| nama \|/gm) || []).length !== tables) {
      bad(`templat ${name} harus memakai kolom nama`);
    }
  }
});

// 15. format PR service dan laporan spesialis.
check('aturan titik perubahan PR dan laporan spesialis', (bad) => {
  const git = read('kernel/.claude/rules/git.md');
  const rule = git.split(/^- G-08\. /m)[1]?.split(/^- G-\d+\. /m)[0] || '';
  const template = /```markdown\r?\n([\s\S]*?)```/.exec(rule)?.[1] || '';
  for (const title of ['Ringkasan', 'Titik perubahan', 'Verifikasi', 'Risiko']) {
    if (!template.split(/\r?\n/).some((line) => line.trim() === `## ${title}`)) bad(`templat G-08 belum memuat bagian ${title}`);
  }
  for (const agent of ['nikola-be', 'hana-fe', 'freya-dba', 'kofi-ops']) {
    const guide = read(`kernel/.claude/agents/${agent}.md`);
    const report = guide.split(/^Laporan ke pemanggil:/m)[1] || '';
    if (!/^Titik perubahan:/m.test(report)) bad(`${agent}: format laporan belum memuat Titik perubahan`);
    for (const rule of ['test yang gagal', 'Hemat kode', 'satu kalimat tujuan', 'Komentar di dalam kode']) if (!guide.includes(rule)) bad(`${agent}: belum memuat "${rule}"`);
  }
  if (!/## Pendekatan/.test(read('kernel/.claude/hooks/topics.mjs'))) bad('templat topic.md belum memuat ## Pendekatan');
  if (!/Pendekatan/.test(read('kernel/AGENTS.md'))) bad('AGENTS.md belum meminta pendekatan sebelum rencana');
});

// 16. Batasi pemeriksaan ke langkah memori berjaringan.
check('target ringkasan dan perlindungan isi simpul', (bad) => {
  const skill = read('kernel/.claude/skills/belajar/SKILL.md');
  const section = skill.split(/^## 2b\. /m)[1]?.split(/^## /m)[0] || '';
  if (!/ringkas:.*≤\s*100\b/.test(section)) bad('belajar 2b perlu target ringkas ≤ 100 karakter');
  if (!/tanpa rujukan topik[^.]*jangan diubah/i.test(section)) bad('belajar 2b perlu melindungi isi tanpa rujukan topik');
});

check('tindak lanjut verdict reviewer', (bad) => {
  const rule = read('kernel/.claude/rules/orkestrator.md').split(/^- T-07\. /m)[1]?.split(/^- T-\d+\. /m)[0] || '';
  for (const verdict of ['clean', 'blockers', 'incomplete']) {
    if (!rule.includes('VERDICT: ' + verdict)) bad('T-07 belum menangani ' + verdict);
  }
  if (!rule.includes('harness.mjs review')) bad('T-07 belum mewajibkan catatan review sebelum push');
  if (!read('kernel/.claude/agents/lucia-rv.md').includes('tanpa BLOCKER dan MAJOR')) bad('lucia-rv: clean harus tanpa BLOCKER dan MAJOR');
});

check('serah terima dan verdict QA', (bad) => {
  const rule = read('kernel/.claude/rules/orkestrator.md').split(/^- T-14\. /m)[1]?.split(/^- T-\d+\. /m)[0] || '';
  const soren = read('kernel/.claude/agents/soren-qa.md');
  for (const v of ['clean', 'blockers', 'incomplete']) if (![rule, soren].every((t) => t.includes('VERDICT: ' + v))) bad('verdict QA belum lengkap: ' + v);
  if (!/^tools:.*mcp__claude-in-chrome__\*/m.test(soren) || !rule.includes('claude --chrome')) bad('uji UI harus lewat Claude in Chrome');
  for (const [a, dir] of [['nikola-be', 'docs/api/<svc>/'], ['hana-fe', 'acuan-ui/']]) if (!read(`kernel/.claude/agents/${a}.md`).includes(dir)) bad(`${a}: ${dir}`);
});

check('batas 300 baris per modul dan 200 karakter per baris', (bad) => {
  for (const file of ['install.mjs', ...walk('kernel'), ...walk('scripts')]) {
    if (!file.endsWith('.mjs')) continue;
    const lines = read(file).split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    if (lines.length > 300) bad(`${file} mencapai ${lines.length} baris`);
    lines.forEach((line, i) => {
      const size = [...line].length;
      if (size > 200) bad(`${file}:${i + 1} mencapai ${size} karakter`);
    });
  }
});

let failed = 0;
for (const r of results) {
  console.log(`${r.errs.length ? 'GAGAL' : 'OK   '}  ${r.name}`);
  for (const e of r.errs) console.log(`        - ${e}`);
  if (r.errs.length) failed++;
}
console.log(`\n${results.length - failed}/${results.length} pemeriksaan lulus.`);
process.exit(failed ? 1 : 0);
