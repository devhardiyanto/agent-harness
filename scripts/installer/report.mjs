const log = (s = '') => console.log(s);

export function table(head, rows) {
  log(`| ${head.join(' | ')} |`); log(`|${head.map(() => '---').join('|')}|`);
  for (const r of rows) log(`| ${r.join(' | ')} |`);
}

export function printReport({ mode, services, tag, isGit, stamp, branch, committed, warnings, leftovers, legacyBlocks }) {
  log('\n## Selesai');
  table(['item', 'nilai'], [
    ['mode', mode], ['service terdeteksi', services.map((s) => s.name).join(', ') || '-'],
    ['cadangan', tag ? `tag ${tag}` : isGit ? '(repo tanpa commit)' : `.harness-backup-${stamp}/`],
    ['branch', branch || '-'], ['commit', committed ? 'ya' : 'tidak'],
    ['plugin', 'global (scope user): dipasang sekali per mesin, bukan per project'],
  ]);
  if (warnings.length) log(`\nPeringatan:\n${warnings.map((w) => `- ${w}`).join('\n')}`);
  log('\n## Langkah berikutnya (kamu)');
  log('1. Plugin (/harness:init, /harness:update) global sekali per mesin:  node scripts/update-all.mjs --setup-plugin. Lewati bila sudah.');
  log('2. Cek:  node .claude/hooks/harness.mjs doctor');
  log('3. Akun git service: isi "git": {"default_account": "<akun>"} di harness.config.json, lalu  node .claude/hooks/harness.mjs git-auth --apply');
  log('4. Data 1.x (docs/work, sesi lama): di sesi claude ketik  /remap');
  log('5. Pakai: jelaskan tujuan sesi di pesan pertama; agent membuat topik di docs/topics/.');
  if (leftovers.length || legacyBlocks.length) log(`\nCatatan: sisa modul lama (${[...leftovers, ...legacyBlocks.map((k) => `config.${k}`)].join(', ')}) dibiarkan apa adanya.`
    + ` Executor dan dispatch sudah dibuang di harness ini; hapus sendiri bila tidak diperlukan.`);
  if (tag) log(`\nKembali ke harness lama kapan saja:  git switch -c lama ${tag}`);
}
