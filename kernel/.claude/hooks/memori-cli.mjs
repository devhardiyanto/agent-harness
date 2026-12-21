// CLI memori: `memori [--rapikan|--pecah|--bangun|--pakai|--arsip|--hapus|--audit]` dan `ingat <kata>` (B-06 sampai B-09).
import { randomUUID } from 'node:crypto';
import { metricTopic } from './metrics-review.mjs';
import { recordMetric } from './metrics-store.mjs';
import { interactive } from './terminal.mjs';
import { memoryView } from './dashboard-health.mjs';
import { table } from './format.mjs';
import * as memory from './memory.mjs';
import * as simpul from './simpul.mjs';
import { noteRecall } from './simpul-pakai.mjs';
import { audit, auditIssues, auditRows } from './memori-audit.mjs';

export function memoriCli(cmd, root, cfg, args, { flag, opt, die }) {
  switch (cmd) {
  case 'memori': {
    const target = opt('pakai') || opt('arsip') || opt('hapus');
    if (flag('pakai') || flag('arsip') || flag('hapus')) {
      if (!target || target.startsWith('--')) die('pakai: harness.mjs memori --pakai|--arsip|--hapus <simpul>');
      if (!simpul.isSplit(root)) die('memori belum dipecah: node .claude/hooks/harness.mjs memori --pecah');
      const r = flag('pakai') ? simpul.use(root, cfg, target) : flag('arsip') ? simpul.archive(root, cfg, target) : simpul.remove(root, cfg, target);
      if (!r.ok) die(r.reason);
      const file = `${simpul.FACT_DIR}/${target}.md`;
      const action = flag('pakai') ? `dipakai: ${target} (kuat ${r.kuat})`
        : flag('arsip') ? `diarsip: ${file} → ${r.to}` : `dihapus: ${file} (riwayat di git)`;
      console.log(`${action} · working set ${r.ws.slugs.length}/${r.ws.total} simpul, ${r.ws.chars}/${r.ws.limit} karakter`);
      break;
    }
    if (flag('audit')) {
      if (!simpul.isSplit(root)) die('memori belum dipecah: node .claude/hooks/harness.mjs memori --pecah');
      const a = audit(root, cfg);
      console.log(table(['cek', 'hasil'], auditRows(a)));
      console.log(auditIssues(a)
        ? '\nHanya laporan; tidak ada berkas yang diubah. Perbaiki lewat Edit atau skill belajar setelah user setuju, lalu memori --bangun.'
        : '\nTidak ada masalah.');
      break;
    }
    if (flag('bangun')) {
      if (!simpul.isSplit(root)) die('memori belum dipecah: node .claude/hooks/harness.mjs memori --pecah');
      const ws = simpul.build(root, cfg);
      for (const issue of ws.issues) console.error(`simpul dilewati: ${issue}`);
      console.log(`MEMORY.md disusun ulang: working set ${ws.slugs.length}/${ws.total} simpul, ${ws.chars}/${ws.limit} karakter`);
      break;
    }
    if (flag('pecah')) {
      const p = simpul.splitPlan(root, cfg);
      if (!p.ok) die(p.reason);
      console.log(table(['#', 'simpul', 'tag', 'asal', 'isi'], p.rows.map((r, i) => [
        i + 1, `${simpul.FACT_DIR}/${r.slug}.md`, r.tag.join(', ') || '-', r.asal,
        r.isi.length > 70 ? `${r.isi.slice(0, 70)}…` : r.isi,
      ])));
      if (!flag('apply')) {
        console.log(`\n${p.rows.length} simpul (kuat 1). Tautan tidak ditebak: diisi skill belajar, atau minta "tautkan memori".`
          + `\nTerapkan: node .claude/hooks/harness.mjs memori --pecah --apply (cadangan: .claude/state/MEMORY.md.bak)`);
        break;
      }
      const ws = simpul.splitApply(root, cfg, p);
      console.log(`\nDITERAPKAN: ${p.rows.length} simpul di ${simpul.FACT_DIR}/ · working set ${ws.slugs.length}/${ws.total} simpul, ${ws.chars}/${ws.limit} karakter.`
        + ` Tinjau dengan git status/diff, lalu commit docs/ sendiri. Batal: hapus folder docs/memory/f/, lalu git checkout -- docs/memory/MEMORY.md`);
      break;
    }
    if (simpul.isSplit(root)) {
      const nodes = simpul.listNodes(root);
      const ws = simpul.workingSet(root, cfg, nodes);
      const arsip = simpul.listNodes(root, simpul.ARCHIVE_DIR).length;
      const { missing, long, longSummaries } = simpul.summaryStats(nodes);
      const describe = (list) => list.length
        ? `${list.length} · ${list.map((n) => n.slug).sort().slice(0, 5).join(', ')}`
        : '0';
      const quality = [
        ['simpul tanpa ringkas', describe(missing)],
        [`ringkas > ${simpul.SUMMARY_TARGET} karakter`, describe(longSummaries)],
        [`simpul > ${simpul.NODE_TARGET} karakter`, describe(long)],
      ];
      const st = simpul.staleNodes(root, cfg, Date.now(), nodes, ws);
      const synced = simpul.inSync(root, cfg, ws);
      if (interactive()) {
        console.log(memoryView(root, cfg, memory.plan(root, cfg), { ws, arsip, synced, quality, stale: st }));
        break;
      }
      for (const issue of ws.issues) console.error(`simpul dilewati: ${issue}`);
      console.log(table(['bagian', 'nilai'], [
        ['simpul', ws.total],
        ['working set (MEMORY.md)', `${ws.slugs.length} simpul · ${ws.chars}/${ws.limit} karakter${synced ? '' : ' · tidak sesuai simpul → memori --bangun'}`],
        ...quality,
        ['arsip', arsip],
      ]));
      if (st.length) console.log(`\nTidak dipakai > ${Number(cfg.learn.fact_unused_days) || 120} hari, di luar working set: ${st.map((n) => `${n.slug} (${n.dipakai})`).join(', ')}`
        + `\nArsip (tidak dihapus, setelah user setuju): node .claude/hooks/harness.mjs memori --arsip <simpul>`);
      break;
    }
    const rows = memory.plan(root, cfg);
    if (interactive() && !flag('rapikan')) {
      console.log(memoryView(root, cfg, rows));
      break;
    }
    console.log(table(['berkas', 'status', 'fakta', 'karakter sekarang → setelah rapikan'], rows.map((r) => [
      r.file, r.state, r.entries ?? '-', r.before === undefined ? '-' : `${r.before} → ${r.after} / ${r.limit}`,
    ])));
    const legacy = rows.filter((r) => r.legacy);
    for (const r of rows.filter((x) => x.count !== undefined && !x.legacy && x.count >= 0.9 * x.limit)) {
      console.log(`\n${r.file} ${r.count}/${r.limit} karakter. Pindahkan/gabungkan dulu: ${memory.describeCandidates(memory.trimCandidates(r.text))}`);
    }
    if (!flag('rapikan')) {
      if (legacy.length) console.log('\nFormat 1.x: node .claude/hooks/harness.mjs memori --rapikan');
      else if (rows.some((r) => r.kind === 'project' && r.entries))
        console.log('\nMemori masih satu berkas: node .claude/hooks/harness.mjs memori --pecah (rencana dulu, aturan B-08)');
      break;
    }
    if (!legacy.length) { console.log('\nTidak ada yang perlu dirapikan.'); break; }
    if (!flag('apply')) {
      for (const r of legacy) console.log(`\n### ${r.file} (setelah rapikan)\n${r.next.split('\n').slice(0, 12).join('\n')}${r.next.split('\n').length > 12 ? '\n…' : ''}`);
      console.log('\nTerapkan: node .claude/hooks/harness.mjs memori --rapikan --apply (cadangan: ~/.harness/USER.md.bak, .claude/state/MEMORY.md.bak)');
      break;
    }
    for (const f of memory.apply(rows)) console.log(`dirapikan: ${f}`);
    for (const r of legacy) if (r.after > r.limit) console.log(`peringatan: ${r.file} ${r.after}/${r.limit} karakter → gabungkan atau hapus fakta usang (skill belajar)`);
    break;
  }
  case 'ingat': {
    const explicit = args[0] === '--topic';
    const q = args.slice(explicit ? 2 : 0).join(' ');
    if (!q) die('pakai: harness.mjs ingat <kata>');
    if (!simpul.isSplit(root)) { console.log('memori belum dipecah: semua fakta project sudah dimuat dari MEMORY.md. Lanjut urutan B-04 (skill, knowledge, topic find).'); break; }
    const r = simpul.recall(root, q);
    const topic = cfg.metrics.enabled && metricTopic(root, explicit ? args[1] : undefined);
    if (topic) recordMetric(root, cfg, { type: 'recall', source: 'harness', topic, id: randomUUID(),
      status: r.hits.length ? 'found' : 'missed', value: r.hits.length });
    if (!r.hits.length) { console.log('tidak ada simpul yang cocok → lanjut urutan B-04 (skill, knowledge, topic find)'); break; }
    noteRecall(root, r.hits);
    console.log(table(['skor', 'simpul', 'kuat', 'isi'], r.hits.map((n) => [n.score, n.slug, n.kuat, n.isi.replace(/\s*\n\s*/g, ' ')])));
    if (r.neighbours.length) console.log(`\nTetangga:\n${table(['simpul', 'lewat', 'isi'], r.neighbours.map((n) => [n.slug, n.via, n.isi.replace(/\s*\n\s*/g, ' ')]))}`);
    if (r.pointers.length) console.log(`\nRujukan: ${r.pointers.map(simpul.pointerPath).join(', ')}`);
    console.log('\nSimpul teratas dicatat dan dikuatkan saat topik ditutup. Simpul lain yang terbukti menjawab: memori --pakai <simpul>');
    break;
  }
  }
}
