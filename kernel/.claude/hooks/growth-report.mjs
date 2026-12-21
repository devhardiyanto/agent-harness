import { AGENTS, readMetrics } from './metrics-store.mjs';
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
function period(r) {
  const rows = [];
  if (r.topics) {
    const { interventions: i, corrections: c } = r.topics;
    rows.push(['topik selesai', `${r.topics.closed} · tanpa tanggal di seluruh arsip: ${r.topics.undated_all}`],
      ['intervensi terverifikasi', `rata-rata ${val(i.mean)} · sampel ${i.samples} · >3: ${val(i.above_target)} · tanpa data ${i.missing} · ${i.goal}`],
      ['pesan lanjutan teramati', `rata-rata ${val(i.observed_mean)} · sampel ${i.observed_samples} · cakupan transkrip belum dipastikan`],
      ['koreksi eksplisit', `rata-rata ${val(c.mean)} · sampel ${c.samples} · tanpa data ${c.missing}`]);
  }
  if (r.delegation) {
    const { tasks: t, edits: e, duration_ms: d, input_tokens: input, output_tokens: output } = r.delegation;
    rows.push(['delegasi sesuai', `${pct(e.percent)} · ${ratio(e.matched, e.classified)} · tidak terklasifikasi ${val(e.unknown)} · ≥90% ${e.goal}`],
      ['percobaan tugas', `${t.samples} · selesai ${val(t.completed)} · gagal ${val(t.failed)} · timeout ${val(t.timeout)} · ulang ${val(t.retry)} · batal ${val(t.cancelled)}`],
      ['durasi tercatat', `${val(d.total)} ms · sampel ${d.samples}`],
      ['token tercatat', `input ${val(input.total)} (${input.samples}) · output ${val(output.total)} (${output.samples})`]);
  }
  if (r.delegation?.by_agent.length > 1) {
    for (const t of r.delegation.by_agent) {
      rows.push([t.agent, `${t.samples} percobaan · selesai ${t.completed} · gagal ${t.failed} · timeout ${t.timeout} · ulang ${t.retry} · batal ${t.cancelled}`]);
    }
  }
  if (r.review) {
    for (const [source, { findings: f, runs, escapes }] of Object.entries(r.review)) {
      rows.push([`review ${source}`, `${runs.samples} · gagal ${val(runs.failed)} · tidak tuntas ${val(runs.incomplete)} · masalah lolos terkonfirmasi ${val(escapes.confirmed)}`],
        [`presisi ${source}`, `${pct(f.percent)} · valid ${val(f.confirmed)} · ditolak ${val(f.rejected)} · belum diverifikasi ${val(f.unverified)}`]);
    }
    const p = r.drafts;
    rows.push(['penerimaan draf', `${pct(p.acceptance_percent)} · utuh ${val(p.applied)} · revisi ${val(p.modified)} · dibuang ${val(p.discarded)} · belum dinilai ${val(p.generated)}`],
      ['tes draf', `lulus ${val(p.tests.passed)} · gagal ${val(p.tests.failed)} · dilewati ${val(p.tests.skipped)}`]);
  }
  if (r.memory) {
    const { recalls, facts } = r.memory;
    rows.push(['pencarian menemukan hasil', `${pct(recalls.hit_percent)} · ${ratio(recalls.found, recalls.samples)}`],
      ['fakta acuan digunakan tepat', `${pct(facts.percent)} · ${ratio(facts.correct, facts.assessed)} · belum diverifikasi ${val(facts.unverified)}`]);
  }
  if (r.patterns) rows.push(['kepatuhan pola', `${pct(r.patterns.percent)} · ${ratio(r.patterns.matched, r.patterns.decided)} · belum diverifikasi ${val(r.patterns.unverified)}`]);
  console.log(`\n${r.from} → ${r.to} · ${r.events} catatan · versi ${r.versions.join(', ') || '—'}`);
  console.log(table(['metrik', 'hasil'], rows));
}

export function growthReport(root, cfg, args, die) {
  const { retention_days: retention, enabled } = cfg.metrics;
  const options = parse(args, retention, die);
  const topics = listTopics(root);
  const { events, invalid, duplicates } = readMetrics(root, cfg);
  const now = Date.now();
  const data = {
    schema: 1, enabled, days: options.days, agent: options.agent ?? null,
    quality: { retention_days: retention, invalid, duplicates },
    current: summarize(topics, events, { ...options, now }),
  };
  if (options.compare) data.previous = summarize(topics, events, { ...options, now, offset: options.days });
  if (data.current.patterns) {
    const { total, available } = patternCoverage(root, cfg);
    data.coverage_now = { total, available, missing: total - available };
  }
  if (options.json) return console.log(JSON.stringify(data, null, 2));
  if (!enabled) console.log('Pencatatan metrik lokal nonaktif.');
  console.log(`Growth · ${options.agent ?? 'semua peran'} · — berarti belum ada data`);
  if (data.coverage_now) console.log(`patterns.md saat ini: ${ratio(data.coverage_now.available, data.coverage_now.total)}`);
  period(data.current);
  if (data.previous) period(data.previous);
  console.log(`Retensi ${retention} hari · baris rusak ${invalid} · duplikat ${duplicates}`);
}
