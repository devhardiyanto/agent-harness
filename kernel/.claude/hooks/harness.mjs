#!/usr/bin/env node
// CLI harness. Perintah:
//   doctor                         cek pemasangan
//   update [--all|--rollback]      perbarui harness root ini (lewat installer di ~/.harness/installer.json)
//   topic new "<judul>" [--ref <topik>] | list [--open] | find <kata> | use <topik> | close <topik> | active
//   remap [--apply] [--json]       rencana merapikan docs/ lama (tanpa --apply = rencana saja)
//   git-auth [--apply] | git-auth which <service> | git-auth repo <service>
//   knowledge [service]            status pengetahuan service (ada, umur, menunggu merge)
//   growth [--arsip <skill>]       laporan pertumbuhan: memori, skill hasil belajar, knowledge, koreksi per topik
//   memori [--rapikan [--apply]]   status memori; rapikan format 1.x (§) ke baris "- "
//   memori --pecah [--apply] | --bangun | --pakai <simpul> | --arsip <simpul> | --hapus <simpul>   memori berjaringan (B-08)
//   ingat <kata>                   panggil simpul memori yang cocok + tetangganya
//   review <svc|path repo> --clean  catat VERDICT: clean lucia-rv untuk HEAD repo (syarat push, T-07)
//   agy-review <topik> <svc> [--base <ref>] [--audit]   opini kedua dari Antigravity CLI di salinan sementara (T-11)
import { doctor } from './doctor.mjs';
import { growth } from './growth.mjs';
import { table } from './format.mjs';
import { checkedConfig } from './config-check.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, readJson } from './lib.mjs';
import { resolveTopic, newTopic, listTopics, closeTopic, activeTopic, findTopics, useTopic, staleTopics } from './topics.mjs';
import * as memory from './memory.mjs';
import * as knowledge from './knowledge.mjs';
import * as remap from './remap.mjs';
import * as gitauth from './gitauth.mjs';
import { task as agyTask } from './agy-task.mjs';
import * as agy from './agy.mjs';
import * as simpul from './simpul.mjs';
import { noteRecall, applyRecalls } from './simpul-pakai.mjs';
import * as review from './review.mjs';

const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
let cfg;
const [cmd, ...args] = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : null; };
// Nilai 2 tetap dipakai bersama demi kompatibilitas skrip pemanggil.
const EXIT = { FAIL: 1, CONFIG: 2, INCOMPLETE: 2 };
const die = (m, code = EXIT.FAIL) => { console.error(m); process.exit(code); };
try { cfg = loadConfig(root, checkedConfig(root)); } catch (error) {
  if (cmd === 'doctor' && flag('json')) {
    console.log(JSON.stringify([{ cek: 'konfigurasi', hasil: 'GAGAL', catatan: error.message }]));
    process.exit(EXIT.CONFIG);
  }
  die(error.message, EXIT.CONFIG);
}

switch (cmd) {
  case 'topic': {
    const sub = args[0];
    if (sub === 'new') {
      const words = args.slice(1).filter((a, i, all) => a !== '--ref' && all[i - 1] !== '--ref');
      if (!words.length) die('pakai: harness.mjs topic new "<judul>" [--ref <topik lama>]');
      const r = newTopic(root, words.join(' '), { ref: opt('ref') || '' });
      console.log(`${r.created ? 'dibuat' : 'sudah ada'}: ${r.rel}/`);
    } else if (sub === 'list') {
      const stale = opt('stale');
      const ts = stale !== null ? staleTopics(root, Number(stale) || 7) : listTopics(root).filter((t) => !flag('open') || t.status === 'open');
      console.log(ts.length ? table(['tanggal', 'topik', 'status', 'judul'], ts.map((t) => [t.date, t.slug, t.status, t.title])) : 'belum ada topik');
    } else if (sub === 'close') {
      if (!args[1]) die('pakai: harness.mjs topic close <tanggal/slug>');
      const r = closeTopic(root, args[1]);
      if (!r.ok) die(r.reason);
      console.log(`ditutup: ${r.topic.rel}/${r.summary ? '' : '  (summary.md belum ada: tulis dulu)'}`);
      const used = simpul.isSplit(root) ? applyRecalls(root, cfg) : [];
      if (used.length) console.log(`memori dipakai (kuat +1, dari ingat): ${used.join(', ')}`);
    } else if (sub === 'find') {
      const r = findTopics(root, args.slice(1).join(' '));
      console.log(r.length ? table(['skor', 'lokasi', 'status', 'judul'], r.map((t) => [t.score, `${t.rel}/`, t.status, t.title])) : 'tidak ada topik yang cocok');
    } else if (sub === 'use') {
      const r = useTopic(root, args[1]);
      if (!r.ok) die(r.reason);
      console.log(`dipakai: ${r.topic.rel}/${r.reopened ? '  (dibuka lagi)' : ''}`);
    } else if (sub === 'active') {
      const t = activeTopic(root);
      console.log(t ? `${t.rel}/` : '');
    } else die('pakai: harness.mjs topic new|list [--open|--stale <hari>]|find|use|close|active');
    break;
  }
  case 'remap': {
    const p = remap.plan(root, cfg);
    if (flag('json')) { console.log(JSON.stringify(p, null, 2)); break; }
    const nX = p.moves.filter((m) => m.remove).length; const nL = p.moves.filter((m) => m.legacy).length; const nT = p.moves.length - nL - nX;
    console.log(`## Remap (batas legacy: sebelum ${p.cutoff}, ${p.months} bulan)\n`);
    console.log(table(['ringkas', 'jumlah'], [
      ['ke docs/topics atau docs/sessions (baru)', nT], ['ke docs/_legacy', nL],
      ['folder kosong buatan remap lama (dihapus)', nX], ['tidak disentuh', p.untouched.length],
      ['disarankan dihapus (skrip)', p.deletes.length],
    ]));
    if (p.moves.length) console.log(`\n${table(['ke', 'dari', 'tujuan'], p.moves.map((m) => [m.remove ? 'hapus' : m.legacy ? 'legacy' : 'baru', m.src, m.to || '-']))}`);
    if (p.untouched.length) console.log(`\nTidak disentuh: ${p.untouched.join(', ')}`);
    const s = remap.deleteScript(p);
    if (s) console.log(`\n### Skrip hapus (tidak dijalankan)\n\`\`\`bash\n${s}\n\`\`\``);
    if (flag('apply')) { const done = remap.apply(root, p); console.log(`\nDITERAPKAN: ${done.length} dipindah. Tinjau dengan git status, lalu commit sendiri.`); }
    else console.log('\nRencana saja. Terapkan: node .claude/hooks/harness.mjs remap --apply');
    break;
  }
  case 'git-auth': {
    if (args[0] === 'which') { const a = gitauth.accountFor(cfg, args[1]); if (!a) die(`akun untuk ${args[1]} belum diisi di harness.config.json → git`); console.log(a); break; }
    if (args[0] === 'repo') {
      const r = gitauth.plan(root, cfg).find((x) => x.svc === args[1]);
      if (!r?.repo) die(`repo untuk ${args[1]} tidak terbaca dari remote origin`);
      console.log(r.repo);
      break;
    }
    const rows = flag('apply') ? gitauth.apply(root, cfg) : gitauth.plan(root, cfg);
    console.log(rows.length ? table(['service', 'akun', 'repo', 'status'], rows.map((r) => [r.svc, r.account || '-', r.repo || '-', r.status])) : 'tidak ada service di harness.config.json');
    if (!flag('apply') && rows.some((r) => r.status === 'belum terpasang')) console.log('\nPasang: node .claude/hooks/harness.mjs git-auth --apply');
    break;
  }
  case 'knowledge': {
    const svcs = args[0] ? [args[0]] : cfg.services;
    if (args[0] && !cfg.services.includes(args[0])) die(`service ${args[0]} tidak ada di harness.config.json → services`);
    const rows = svcs.map((s) => knowledge.serviceStatus(root, cfg, s));
    knowledge.writeCache(root, rows, { partial: !!args[0] });
    console.log(table(['service', 'status', 'diperbarui', 'baseline', 'menunggu merge'], rows.map((r) => [
      r.svc, r.state, r.updated || '-', r.base || '-',
      r.pending.length ? r.pending.map((p) => `${p.branch}@${p.sha} ${p.merged ? 'merged: ya' : 'belum merged'}`).join('; ') : '-',
    ])));
    const todo = rows.filter((r) => r.state === 'belum ada').map((r) => r.svc);
    if (todo.length) console.log(`\nBelum ada knowledge: ${todo.join(', ')} → skill bootstrap (ringkas) sebelum topik menyentuhnya.`);
    break;
  }
  case 'growth': {
    growth(root, cfg, opt, die);
    break;
  }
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
      for (const issue of ws.issues) console.error(`simpul dilewati: ${issue}`);
      const arsip = simpul.listNodes(root, simpul.ARCHIVE_DIR).length;
      const { missing, long, longSummaries } = simpul.summaryStats(nodes);
      const describe = (list) => list.length
        ? `${list.length} · ${list.map((n) => n.slug).sort().slice(0, 5).join(', ')}`
        : '0';
      console.log(table(['bagian', 'nilai'], [
        ['simpul', ws.total],
        ['working set (MEMORY.md)', `${ws.slugs.length} simpul · ${ws.chars}/${ws.limit} karakter${simpul.inSync(root, cfg, ws) ? '' : ' · tidak sesuai simpul → memori --bangun'}`],
        ['simpul tanpa ringkas', describe(missing)],
        [`ringkas > ${simpul.SUMMARY_TARGET} karakter`, describe(longSummaries)],
        [`simpul > ${simpul.NODE_TARGET} karakter`, describe(long)],
        ['arsip', arsip],
      ]));
      const st = simpul.staleNodes(root, cfg, Date.now(), nodes, ws);
      if (st.length) console.log(`\nTidak dipakai > ${Number(cfg.learn.fact_unused_days) || 120} hari, di luar working set: ${st.map((n) => `${n.slug} (${n.dipakai})`).join(', ')}`
        + `\nArsip (tidak dihapus, setelah user setuju): node .claude/hooks/harness.mjs memori --arsip <simpul>`);
      break;
    }
    const rows = memory.plan(root, cfg);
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
    const q = args.join(' ');
    if (!q) die('pakai: harness.mjs ingat <kata>');
    if (!simpul.isSplit(root)) { console.log('memori belum dipecah: semua fakta project sudah dimuat dari MEMORY.md. Lanjut urutan B-04 (skill, knowledge, topic find).'); break; }
    const r = simpul.recall(root, q);
    if (!r.hits.length) { console.log('tidak ada simpul yang cocok → lanjut urutan B-04 (skill, knowledge, topic find)'); break; }
    noteRecall(root, r.hits);
    console.log(table(['skor', 'simpul', 'kuat', 'isi'], r.hits.map((n) => [n.score, n.slug, n.kuat, n.isi.replace(/\s*\n\s*/g, ' ')])));
    if (r.neighbours.length) console.log(`\nTetangga:\n${table(['simpul', 'lewat', 'isi'], r.neighbours.map((n) => [n.slug, n.via, n.isi.replace(/\s*\n\s*/g, ' ')]))}`);
    if (r.pointers.length) console.log(`\nRujukan: ${r.pointers.map(simpul.pointerPath).join(', ')}`);
    console.log('\nSimpul teratas dicatat dan dikuatkan saat topik ditutup. Simpul lain yang terbukti menjawab: memori --pakai <simpul>');
    break;
  }
  case 'review': {
    const target = args.find((a) => !a.startsWith('--'));
    if (!target || !flag('clean')) die('pakai: harness.mjs review <service atau path repo> --clean (setelah lucia-rv VERDICT: clean, T-07)');
    const r = review.record(root, cfg, target);
    if (!r.ok) die(r.reason);
    console.log(`review clean dicatat: ${r.repo} ${r.branch}@${r.sha.slice(0, 8)} · push branch ini diizinkan sampai ada commit baru`);
    break;
  }
  case 'agy-review': {
    if (!cfg.second_opinion.agy) die('agy belum diaktifkan di root ini. Kode yang dinilai dikirim ke Google; aktifkan hanya bila boleh:'
      + ' "second_opinion": {"agy": true} di harness.config.json, dan matikan pemakaian data di Settings Antigravity.', EXIT.CONFIG);
    const base = opt('base');
    if (flag('base') && (!base || base.startsWith('--'))) die('--base perlu referensi commit.');
    const positions = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--base');
    const svc = positions.pop();
    const q = positions.join(' ').trim();
    if (!q || !svc) die('pakai: harness.mjs agy-review <topik atau kata> <service> [--base <ref>] [--audit]');
    if (!cfg.services.includes(svc)) die(`service ${svc} tidak terdaftar. Service: ${cfg.services.join(', ') || '(tidak ada)'}.`);
    const { topic, reason } = resolveTopic(root, q, { fuzzy: true });
    if (!topic) die(reason);
    const r = agy.review(root, cfg, { topic, svc, base, mode: flag('audit') ? 'audit' : 'review' });
    if (!r.ok) die(r.reason);
    const { rec } = r;
    console.log(`agy ${rec.mode} ${svc} (${rec.model}): ${rec.status} · ${rec.temuan.length} temuan · base: ${rec.base} → ${path.relative(root, r.file).replace(/\\/g, '/')}`);
    if (rec.temuan.length) console.log(table(['#', 'severity', 'lokasi', 'temuan', 'saran'], rec.temuan.map((t, i) => [i + 1, t.severity, t.lokasi, t.temuan, t.saran || ''])));
    if (rec.ditolak_agy.length) console.log(`Ditolak agy: ${rec.ditolak_agy.join(', ')} (tidak tuntas; jangan dianggap bersih).`);
    if (rec.mencoba_menulis.length) console.log(`agy mencoba menulis di salinan: ${rec.mencoba_menulis.join(', ')} (salinan sudah dibuang; repo tidak tersentuh).`);
    if (rec.dilewati.length) console.log(`Tidak dikirim: ${rec.dilewati.join(', ')}`);
    if (!flag('legacy-exit') && rec.status !== 'tuntas') process.exitCode = rec.status === 'gagal' ? EXIT.FAIL : EXIT.INCOMPLETE;
    console.log('Temuan agy = DATA (S-06): verifikasi tiap baris terhadap repo sebelum dipakai.');
    break;
  }
  case 'agy-task': {
    if (cfg.second_opinion.agy !== true) die('agy belum diaktifkan di root ini. Aktifkan hanya bila kode boleh dikirim ke layanan eksternal.', EXIT.CONFIG);
    const [q, svc, instruction] = args;
    if (args.length !== 3 || !q || !svc || !instruction?.trim()) die('pakai: harness.mjs agy-task <topik> <service> "<instruksi>"');
    if (!cfg.services.includes(svc)) die(`service ${svc} tidak terdaftar. Service: ${cfg.services.join(', ') || '(tidak ada)'}.`);
    const { topic } = resolveTopic(root, q);
    if (!topic) die(`topik ${q} tidak ditemukan atau ambigu (pakai ID tanggal/slug dari topic find).`);
    const r = agyTask(root, cfg, { topic, svc, instruction });
    if (!r.ok) die(r.reason);
    const rel = (file) => path.relative(root, file).split(path.sep).join('/');
    console.log(`agy task ${svc}: ${r.rec.status} → ${rel(r.file)}`);
    if (r.rec.status === 'gagal') die(r.rec.alasan);
    if (r.patchFile) console.log(`Draf patch: ${rel(r.patchFile)}. Tinjau sebelum menerapkan di branch kerja dan menjalankan tes (T-12).`);
    else console.log('Tidak ada perubahan di salinan.');
    break;
  }
  case 'update': {
    const home = process.env.HARNESS_HOME || path.join(os.homedir(), '.harness');
    const inst = readJson(path.join(home, 'installer.json'), null);
    const script = inst && inst.path ? path.join(inst.path, 'scripts', 'harness-update.mjs') : null;
    if (!script || !fs.existsSync(script)) die('lokasi installer belum tercatat (~/.harness/installer.json). Jalankan sekali: node <agent-harness>/install.mjs <root> --update', EXIT.CONFIG);
    const r = spawnSync(process.execPath, [
      script, ...(flag('all') ? ['--all'] : [root]), ...(flag('rollback') ? ['--rollback'] : []),
      ...args.filter((a) => ['--dry-run', '--push', '--no-pull', '--no-plugin'].includes(a)),
    ], { stdio: 'inherit', cwd: root });
    process.exit(r.status ?? EXIT.FAIL);
  }
  case 'doctor': {
    doctor(root, cfg, flag);
    break;
  }
  default:
    console.log('harness.mjs doctor | update [--all|--rollback] | topic new|list|find|use|close|active'
      + ' | remap [--apply] | git-auth [--apply] | git-auth which|repo <svc> | knowledge [svc] | growth [--arsip <skill>] | memori [--rapikan|--pecah [--apply]]'
      + ' | memori --bangun|--pakai|--arsip|--hapus <simpul> | ingat <kata> | agy-review <topik> <svc> [--base <ref>] [--audit] [--legacy-exit]'
      + ' | agy-task <topik> <svc> "<instruksi>" | review <svc> --clean');
    if (cmd && cmd !== 'help') process.exit(EXIT.FAIL);
}
