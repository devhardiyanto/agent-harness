import { interactive } from './terminal.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './lib.mjs';
import * as memory from './memory.mjs';
import * as knowledge from './knowledge.mjs';
import * as simpul from './simpul.mjs';
import { listTopics, readFm, skillUsagePath } from './topics.mjs';
import { table, summaryHint } from './format.mjs';

export function growth(root, cfg, opt, die) {
  const L = cfg.learn;
  const userMd = memory.userMdPath();
  const mem = (file, limit) => {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return '-'; }
    const hint = memory.isLegacy(text) ? ' · format 1.x → harness.mjs memori --rapikan' : '';
    return `${memory.entries(text).length} fakta · ${memory.charCount(text)}/${limit} karakter${hint}`;
  };
  const usage = readJson(skillUsagePath(root), {}) || {};
  const skillsDir = path.join(root, '.claude', 'skills');
  const learned = [];
  try {
    for (const d of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      let t = ''; try { t = fs.readFileSync(path.join(skillsDir, d.name, 'SKILL.md'), 'utf8'); } catch { continue; }
      const fm = readFm(t);
      if (fm.asal === 'belajar') learned.push({ name: d.name, made: fm.dibuat || '-', used: usage[d.name] || null });
    }
  } catch { /* belum ada skill */ }
  const ageDays = (iso) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null);
  const stale = learned.filter((s) => { const a = ageDays(s.used || s.made); return a !== null && a > L.skill_unused_days; });
  const arsip = opt('arsip');
  if (arsip) {
    if (!learned.some((s) => s.name === arsip)) die(`skill ${arsip} bukan skill hasil belajar (asal: belajar)`);
    const to = path.join(root, 'docs', '_legacy', '_lama', 'skills', arsip);
    if (fs.lstatSync(to, { throwIfNoEntry: false })) return die(`arsip skill ${arsip} sudah ada. Periksa arsip sebelum mencoba lagi.`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(path.join(skillsDir, arsip), to);
    console.log(`diarsip: .claude/skills/${arsip} → docs/_legacy/_lama/skills/${arsip}`);
    return;
  }
  const topics = listTopics(root);
  const closed = topics.filter((t) => t.status === 'closed')
    .sort((a, b) => b.closed.localeCompare(a.closed) || b.id.localeCompare(a.id));
  const kor = [];
  for (const t of closed.slice(0, 10)) {
    const file = path.join(t.dir, 'summary.md');
    if (!fs.existsSync(file)) continue;
    const count = readFm(fs.readFileSync(file, 'utf8')).koreksi;
    if (/^\d+$/.test(count)) kor.push(Number(count));
  }
  const kn = cfg.services.map((s) => knowledge.serviceStatus(root, cfg, s));
  knowledge.writeCache(root, kn);
  const nodes = simpul.isSplit(root) ? simpul.listNodes(root) : null;
  const longWithoutSummary = nodes ? simpul.summaryStats(nodes).longWithoutSummary : 0;
  let projectMemory;
  if (nodes) {
    const ws = simpul.workingSet(root, cfg, nodes);
    const staleCount = simpul.staleNodes(root, cfg, Date.now(), nodes, ws).length;
    projectMemory = `${ws.total} simpul · working set ${ws.slugs.length} · ${ws.chars}/${ws.limit} karakter`;
    if (staleCount) projectMemory += ` · ${staleCount} lama tak dipakai → harness.mjs memori`;
  } else projectMemory = mem(memory.projectMdPath(root), L.memory_chars);
  const counts = { ok: 0, usang: 0, belum: 0, unknown: 0 };
  for (const row of kn) counts[knowledge.cacheState(row)]++;
  const pending = kn.reduce((n, r) => n + r.pending.length, 0);
  const open = topics.filter((t) => t.status === 'open').length;
  const imported = topics.filter((t) => t.status === 'impor').length;
  const corrections = kor.length
    ? `${kor.join(', ')} · rata-rata ${(kor.reduce((a, b) => a + b, 0) / kor.length).toFixed(1)}`
    : 'belum ada data (frontmatter koreksi: di summary.md)';
  if (interactive()) return {
    projectMemory, profile: mem(userMd, L.user_chars), longWithoutSummary, learned: learned.length, stale: stale.map((s) => s.name),
    counts, pending, open, imported, closed: closed.length,
  };
  console.log(table(['bagian', 'nilai'], [
    ['memori project', projectMemory],
    ...(longWithoutSummary ? [['simpul panjang', `INFO · ${summaryHint(longWithoutSummary)}`]] : []),
    ['profil user', mem(userMd, L.user_chars)],
    ['skill hasil belajar', learned.length ? learned.map((s) => `${s.name} (dipakai ${s.used || 'belum'})`).join(', ') : '0'],
    ['knowledge service', `${counts.ok} segar · ${counts.usang} usang · ${counts.belum} belum ada · ${counts.unknown} umur tidak terbaca · ${pending} menunggu merge`],
    ['topik', `${topics.length} total · ${open} terbuka · ${imported} impor (tanpa frontmatter) · ${closed.length} ditutup`],
    ['koreksi user per topik (10 terakhir, baru → lama)', corrections],
  ]));
  if (stale.length) console.log(`\nSkill tidak dipakai > ${L.skill_unused_days} hari: ${stale.map((s) => s.name).join(', ')} → arsip (tidak dihapus): harness.mjs growth --arsip <skill>`);
}
