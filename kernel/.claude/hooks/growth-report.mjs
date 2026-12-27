import { growthDashboard, coverageNotes, dateHint } from './dashboard-growth.mjs';
import { interactive } from './terminal.mjs';
import path from 'node:path';
import { readJson, today } from './lib.mjs';
import { AGENTS, readMetrics } from './metrics-store.mjs';
import { pendingSessions } from './metrics-session.mjs';
import { sessionInventory } from './metrics-discover.mjs';
import { callRoles } from './dashboard-metrics.mjs';
import { autoCoverage, delegationSources } from './metrics-auto-store.mjs';
import { summarize } from './metrics-report.mjs';
import { patternCoverage } from './knowledge.mjs';
import { listTopics } from './topics.mjs';
import { table } from './format.mjs';

function parse(args, retention, die) {
  const options = { days: Math.min(30, retention), sections: [] };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (seen.has(key)) return die('Opsi growth berulang.');
    seen.add(key);
    switch (key) {
    case '--agent':
      options.agent = args[++i];
      if (!AGENTS.includes(options.agent)) return die('Peran agent tidak dikenal.');
      break;
    case '--days': {
      const n = args[++i];
      if (!/^[1-9]\d*$/.test(n) || Number(n) > retention) return die(`--days harus 1 sampai ${retention} hari.`);
      options.days = Number(n);
      break;
    }
    case '--json': options.json = true; break;
    case '--compare': options.compare = true; break;
    case '--review':
    case '--knowledge':
    case '--memory': options.sections.push(key.slice(2)); break;
    default: return die('Opsi growth tidak dikenal.');
    }
  }
  if (options.compare && 2 * options.days > retention) return die('Dua periode melebihi retensi. Kurangi --days.');
  return options;
}

const val = (n) => n ?? '—';
const pct = (n) => n == null ? '—' : n + '%';
const ratio = (a, b) => b ? `${a}/${b}` : '—';
function agents(items) {
  if (!items?.length) return;
  const work = items.map((t) => [
    t.agent, val(t.activity.bash), val(t.activity.read), val(t.activity.write), ratio(t.edits.matched, t.edits.classified), val(t.edits.unknown),
    val(t.duration_ms.total), val(t.input_tokens.total), val(t.output_tokens.total),
  ]);
  console.log('\nPeran · tulis = panggilan alat · sesuai = edit sesuai / terklasifikasi');
  console.log(table(['peran', 'Bash', 'baca', 'tulis', 'sesuai', 'tak terklasifikasi', 'ms', 'input', 'output'], work));
  const tasks = items.filter((t) => t.samples || t.launches.samples || t.links.samples).map((t) => [
    t.agent, ratio(t.links.matched, t.links.samples), t.launches.pending, val(t.completed), val(t.failed), val(t.timeout), val(t.cancelled), val(t.retry),
  ]);
  if (tasks.length) console.log('\n' + table(['peran', 'transkrip', 'menunggu', 'selesai', 'gagal', 'timeout', 'batal', 'ulang'], tasks));
}

function period(r, prior = false) {
  const rows = [];
  if (r.topics) {
    const { interventions: i, corrections: c } = r.topics;
    rows.push(['topik selesai', r.topics.closed],
      ...(!prior && r.topics.undated_all ? [['tanpa tanggal tutup yang valid', r.topics.undated_all + ' di seluruh arsip. ' + dateHint(r.topics)]] : []),
      ['intervensi terverifikasi', `rata-rata ${val(i.mean)} · sampel ${i.samples} · >3: ${val(i.above_target)} · tanpa data ${i.missing} · ${i.goal}`],
      ['pesan lanjutan teramati', `rata-rata ${val(i.observed_mean)} · sampel ${i.observed_samples} · cakupan transkrip belum dipastikan`],
      ['koreksi eksplisit', `rata-rata ${val(c.mean)} · sampel ${c.samples} · tanpa data ${c.missing}`]);
  }
  if (r.delegation?.by_agent.length) {
    const { tasks: t, edits: e, duration_ms: d, input_tokens: input, output_tokens: output } = r.delegation;
    const { links, launches, activity } = r.delegation;
    if (links.samples) rows.push(['panggilan per peran', callRoles(r.delegation.by_agent).map(([name, n]) => `${name} ${n}`).join(' · ')]);
    if (links.samples) rows.push(['transkrip terkait', `${pct(links.percent)} · ${ratio(links.matched, links.samples)} · hilang ${links.missing} · tidak diketahui ${links.unknown}`]);
    if (launches.samples) rows.push(['tugas asinkron', `${launches.samples} dimulai · ${launches.pending} tanpa hasil akhir dalam periode ini`]);
    if (launches.samples && launches.running !== undefined) rows.push(['status asinkron', `${launches.running} aktif · ${launches.unverified} belum terverifikasi`]);
    if (activity.samples) rows.push(['aktivitas berperan jelas', `${pct(activity.attributed_percent)} · ${ratio(activity.attributed, activity.samples)} · termasuk sesi utama`]);
    if (e.samples) rows.push(['edit terklasifikasi', `${pct(e.classified_percent)} · ${ratio(e.classified, e.samples)}`]);
    if (e.direct) rows.push(['edit langsung sesi utama', `${e.direct} · seharusnya lewat spesialis (T-01)`]);
    const { cache_read_input_tokens: read, cache_creation_input_tokens: creation } = r.delegation;
    if (read?.samples || creation?.samples) rows.push(['token cache', `baca ${val(read?.total)} · buat ${val(creation?.total)}`]);
    rows.push(['delegasi sesuai', `${pct(e.percent)} · ${ratio(e.matched, e.classified)} · tidak terklasifikasi ${val(e.unknown)} · ≥90% ${e.goal}`],
      ['percobaan tugas', `${t.samples} · selesai ${val(t.completed)} · gagal ${val(t.failed)} · timeout ${val(t.timeout)} · ulang ${val(t.retry)} · batal ${val(t.cancelled)}`],
      ['durasi tercatat', `${val(d.total)} ms · sampel ${d.samples}` + (d.samples ? ' · rata-rata ' + Math.round(d.total / d.samples) + ' ms' : '')],
      ['token tercatat', `input ${val(input.total)} (${input.samples}) · output ${val(output.total)} (${output.samples})`]);
  }
  if (r.review && r.events) {
    for (const [source, { findings: f, runs, escapes }] of Object.entries(r.review)) {
      rows.push([`review ${source}`, `${runs.samples} · gagal ${val(runs.failed)} · tidak tuntas ${val(runs.incomplete)} · masalah lolos terkonfirmasi ${val(escapes.confirmed)}`],
        [`presisi ${source}`, `${pct(f.percent)} · valid ${val(f.confirmed)} · ditolak ${val(f.rejected)} · belum diverifikasi ${val(f.unverified)}`]);
    }
    const p = r.drafts;
    rows.push(['penerimaan draf', `${pct(p.acceptance_percent)} · utuh ${val(p.applied)} · revisi ${val(p.modified)} · dibuang ${val(p.discarded)} · belum dinilai ${val(p.generated)}`],
      ['tes draf', `lulus ${val(p.tests.passed)} · gagal ${val(p.tests.failed)} · dilewati ${val(p.tests.skipped)}`]);
  }
  if (r.memory && r.events) {
    const { recalls, facts } = r.memory;
    rows.push(['pencarian menemukan hasil', `${pct(recalls.hit_percent)} · ${ratio(recalls.found, recalls.samples)}`],
      ['fakta acuan digunakan tepat', `${pct(facts.percent)} · ${ratio(facts.correct, facts.assessed)} · belum diverifikasi ${val(facts.unverified)}`]);
  }
  if (r.patterns && r.events) rows.push(['kepatuhan pola', `${pct(r.patterns.percent)} · ${ratio(r.patterns.matched, r.patterns.decided)} · belum diverifikasi ${val(r.patterns.unverified)}`]);
  console.log(`\n${r.from} → ${r.to} · ${r.events} catatan · ${r.versions.length ? 'versi pencatat ' + r.versions.join(', ') : 'belum ada catatan pada pilihan ini'}`);
  if (rows.length) console.log(table(['metrik', 'hasil'], rows));
  agents(r.delegation?.by_agent);
}

export function growthReport(root, cfg, args, die, overview) {
  const { retention_days: retention, enabled } = cfg.metrics;
  const options = parse(args, retention, die);
  const topics = listTopics(root);
  const { events, invalid, duplicates, autoSessions } = readMetrics(root, cfg);
  const now = Date.now();
  const version = readJson(path.join(root, '.claude', 'harness.version'))?.version;
  const data = {
    installed_version: typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : null,
    schema: 1, enabled, days: options.days, agent: options.agent ?? null,
    quality: { retention_days: retention, invalid, duplicates },
    current: summarize(topics, events, { ...options, now }),
  };
  if (data.current.topics) {
    const inventory = sessionInventory(root);
    const c = data.auto_coverage = autoCoverage(cfg, options.days, autoSessions, inventory);
    data.delegation_sources = delegationSources(events, data.current, inventory);
    if (c.enabled) {
      // Hanya metadata berkas. Sesi aktif dan sesi sebelum update juga bisa masuk hitungan.
      try {
        c.unprocessed = pendingSessions(root, cfg, autoSessions)
          .filter(({ modified }) => today(new Date(modified)) >= data.current.from && Date.parse(modified) <= now).length;
      } catch { c.unprocessed = null; }
    }
  }
  if (options.compare) data.previous = summarize(topics, events, { ...options, now, offset: options.days });
  if (data.current.patterns) {
    const { total, available } = patternCoverage(root, cfg);
    data.coverage_now = { total, available, missing: total - available };
  }
  if (options.json) return console.log(JSON.stringify(data, null, 2));
  if (interactive()) return console.log(growthDashboard(data, overview, { project: path.basename(root) }));
  if (!enabled) console.log('Pencatatan metrik lokal nonaktif.');
  console.log(`Growth · harness ${val(data.installed_version)} · ${options.agent ?? 'semua peran'} · — berarti belum ada data`);
  if (enabled && !events.length && !invalid) console.log('Belum ada catatan dalam retensi. Periksa sesi dengan metrics inspect.');
  if (data.coverage_now) console.log(`patterns.md saat ini: ${ratio(data.coverage_now.available, data.coverage_now.total)}`);
  if (data.auto_coverage) {
    const c = data.auto_coverage;
    if (c.enabled && c.observed) console.log('Impor otomatis · sesi dengan satu topik ' + ratio(c.recorded, c.observed));
    console.log(coverageNotes(c).join(' '));
  }
  const s = data.delegation_sources;
  if (s?.samples) console.log(`Sumber delegasi · ${data.days} hari · transkrip tersedia ${s.available} · riwayat tersimpan ${s.historical}`
    + (s.unknown ? ` · belum dapat dipastikan ${s.unknown}` : ''));
  period(data.current);
  if (data.previous) period(data.previous, true);
  console.log(`Retensi ${retention} hari · baris rusak ${invalid} · duplikat ${duplicates}`);
}
