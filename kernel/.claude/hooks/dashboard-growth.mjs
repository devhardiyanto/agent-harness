import { dashboard } from './terminal.mjs';
import { breakdown, callRoles } from './dashboard-metrics.mjs';

const num = (n) => n == null ? '—' : n.toLocaleString('id-ID');
const period = (r) => r.from + ' → ' + r.to;

// Tampilkan dua nilai asli agar perbandingan tetap bermakna saat periode sebelumnya bernilai nol.
function trend(current, previous, unit = '') {
  const value = (n) => n == null ? '—' : num(n) + unit;
  if (previous === undefined || (current == null && previous == null)) return value(current);
  const arrow = current == null || previous == null ? '·' : current > previous ? '↑' : current < previous ? '↓' : '=';
  return value(current) + '  ' + arrow + '  sebelumnya ' + value(previous);
}

function overview(ui, info) {
  ui.section('Project');
  ui.stat('Memori', info.projectMemory);
  ui.stat('Profil pengguna', info.profile);
  ui.stat('Skill hasil belajar', num(info.learned));
  ui.stat('Topik', info.open + ' terbuka · ' + info.imported + ' impor · ' + info.closed + ' ditutup');
  const { ok, usang, belum, unknown } = info.counts;
  ui.bar('Knowledge segar', ok, ok + usang + belum + unknown);
  if (usang + belum + unknown) ui.note(usang + ' usang · ' + belum + ' belum ada · ' + unknown + ' belum diketahui. Jalankan knowledge.', 'warn');
  if (info.pending) ui.note(info.pending + ' perubahan masih menunggu merge.');
  if (info.longWithoutSummary) ui.note(info.longWithoutSummary + ' simpul panjang tanpa ringkasan. Jalankan memori.');
  if (info.stale.length) ui.note('Tinjau skill lama sebelum growth --arsip <skill> · ' + info.stale.join(', '));
}

// Cakupan dihitung dari sesi yang sudah diperiksa. Sesi lain tidak masuk penyebut.
export function coverageNotes(c) {
  if (!c.enabled) return ['Impor otomatis nonaktif.'];
  const extra = c.unprocessed === null ? ['Inventaris sesi tidak dapat dibaca.'] : c.unprocessed
    ? ['Berkas sesi tanpa pemeriksaan terbaru: ' + c.unprocessed + '. Termasuk sesi aktif, ditutup paksa, atau dihitung sebelum update atau perubahan pemetaan. Jalankan metrics sync.'] : [];
  if (!c.observed) return ['Belum ada sesi yang diperiksa dalam periode ini.', ...extra];
  const notes = ['Cakupan hanya menghitung sesi yang sudah diperiksa pada periode ini.'];
  notes.push('Ambigu ' + c.ambiguous + ' · tanpa topik ' + c.unlinked + ' · impor manual ' + c.manual + ' · gagal ' + c.failed);
  if (c.ambiguous || c.unlinked) notes.push('Sesi ambigu dan tanpa topik masuk total project, bukan angka per topik.');
  if (c.failed) {
    const { failed_available: available = 0, failed_missing: missing = 0, failed_unknown: unknown = 0 } = c;
    notes.push('Snapshot sesi gagal tidak menyumbang angka. Transkrip tersedia ' + available + ' · tanpa transkrip ' + missing + (unknown ? ' · belum dapat dipastikan ' + unknown : '') + '.');
    if (available) notes.push('Jalankan metrics sync untuk mencoba lagi.');
    if (missing) notes.push('Snapshot tanpa transkrip tidak bisa dihitung ulang dan hilang setelah retensi. Sebelum 2.16.3, sesi yang ditutup sebelum sempat ditulis juga tercatat di sini.');
  }
  return [...notes, ...extra];
}

export function dateHint(topics) {
  const issues = topics.closed_date_issues;
  const counts = issues ? 'Kosong ' + issues.missing + ' · tidak valid ' + issues.invalid + '. ' : '';
  return counts + 'Jalankan topic dates untuk melihat usulan dari bukti yang ada.';
}

function delegation(ui, d, prior) {
  const { tasks: t, links, launches, activity, edits } = d;
  ui.section('Delegasi');
  if (links.samples) {
    ui.bar('Transkrip terkait', links.matched, links.samples);
    for (const [name, count] of callRoles(d.by_agent)) ui.bar(name + ' · panggilan', count, links.samples);
  }
  if (activity.samples) ui.bar('Peran dikenali', activity.attributed, activity.samples);
  ui.bar('Edit terklasifikasi', edits.classified, edits.samples);
  ui.bar('Edit sesuai', edits.matched, edits.classified);
  if (edits.direct) ui.note(edits.direct + ' edit service langsung oleh sesi utama. Seharusnya lewat spesialis (T-01).', 'warn');
  ui.stat('Target ≥90%', edits.goal);
  if (prior) ui.stat('Kesesuaian', trend(edits.percent, prior.edits.percent, '%'));
  if (edits.unknown) ui.note('Ada edit tanpa klasifikasi. Periksa peran dan pemetaan service sebelum mengimpor sesi baru.', 'warn');
  if (links.unknown || links.missing) ui.note('Periksa transkrip anak lewat metrics inspect --detail.', 'warn');
  if (t.samples || prior?.tasks.samples) {
    ui.stat('Tugas selesai', trend(t.completed, prior?.tasks.completed));
    ui.line('Gagal ' + num(t.failed) + ' · timeout ' + num(t.timeout) + ' · batal ' + num(t.cancelled) + ' · ulang ' + num(t.retry));
    const duration = d.duration_ms;
    if (duration.samples) {
      ui.stat('Durasi tercatat', num(duration.total) + ' ms · ' + duration.samples + ' sampel');
      ui.stat('Rata-rata per sampel', num(Math.round(duration.total / duration.samples)) + ' ms');
    }
  }
  if (launches.samples) ui.stat('Tugas asinkron', num(launches.running) + ' aktif · ' + num(launches.unverified ?? launches.pending) + ' belum terverifikasi');
  const identities = breakdown('identities', d.identities);
  if (identities) ui.line(identities);

  ui.section('Aktivitas dan token');
  ui.line('Bash ' + num(activity.bash) + ' · baca ' + num(activity.read) + ' · tulis ' + num(activity.write));
  const writes = breakdown('writes', d.writes);
  if (writes) ui.line(writes);
  ui.stat('Token masuk', trend(d.input_tokens.total, prior?.input_tokens.total));
  ui.stat('Token keluar', trend(d.output_tokens.total, prior?.output_tokens.total));
  ui.stat('Cache baca / buat', num(d.cache_read_input_tokens?.total) + ' / ' + num(d.cache_creation_input_tokens?.total));
  if (d.by_agent.length) {
    ui.section('Aktivitas per peran');
    for (const a of d.by_agent.toSorted((a, b) => b.activity.samples - a.activity.samples)) {
      if (a.activity.samples) ui.bar(a.agent, a.activity.samples, activity.samples);
      if (a.samples || a.launches.samples || a.links.samples) {
        ui.stat(a.agent + ' · tugas', num(a.completed) + ' selesai · ' + num(a.failed) + ' gagal · ' + num(a.timeout) + ' timeout · ' + num(a.cancelled) + ' batal');
      }
      if (a.input_tokens.samples || a.output_tokens.samples) {
        ui.stat(a.agent + ' · token', num(a.input_tokens.total) + ' masuk · ' + num(a.output_tokens.total) + ' keluar');
      } else if (!a.activity.samples) ui.stat(a.agent, a.samples + ' percobaan · ' + a.links.samples + ' panggilan');
    }
  }
}

function reviews(ui, r, previous) {
  ui.section('Review dan draf');
  for (const [source, { findings, escapes, runs }] of Object.entries(r.review)) {
    const prior = previous?.review[source];
    ui.stat(source + ' · review', trend(runs.samples, prior?.runs.samples));
    if (runs.failed || runs.incomplete) ui.note('Gagal ' + runs.failed + ' · tidak tuntas ' + runs.incomplete, 'warn');
    if (findings.samples || prior?.findings.samples) {
      ui.stat('Presisi', trend(findings.percent, prior?.findings.percent, '%'));
      ui.line('Valid ' + num(findings.confirmed) + ' · ditolak ' + num(findings.rejected) + ' · belum diverifikasi ' + num(findings.unverified));
    }
    if (escapes.confirmed) ui.note(escapes.confirmed + ' masalah lolos terkonfirmasi.', 'warn');
  }
  const p = r.drafts;
  if (p.samples || previous?.drafts.samples) {
    ui.stat('Draf diterima', trend(p.acceptance_percent, previous?.drafts.acceptance_percent, '%'));
    ui.line('Utuh ' + num(p.applied) + ' · revisi ' + num(p.modified) + ' · dibuang ' + num(p.discarded) + ' · belum dinilai ' + num(p.generated));
  }
  if (p.tests.samples) ui.stat('Tes draf', num(p.tests.passed) + ' lulus · ' + num(p.tests.failed) + ' gagal · ' + num(p.tests.skipped) + ' dilewati');
}

export function growthDashboard(data, summary, options) {
  const { current: r, previous, quality, coverage_now: coverage } = data;
  const heading = (options?.project || 'Project') + ' / v' + (data.installed_version ?? '—') + ' · ' + period(r);
  const ui = dashboard('Agent Harness · Growth · ' + (data.agent ?? 'semua peran'), heading, options);
  if (previous) ui.line('Periode pembanding · ' + period(previous));
  ui.stat('Catatan', trend(r.events, previous?.events));
  if (r.versions.length) ui.stat('Versi pencatat', r.versions.join(', '));
  if (!data.enabled) ui.note('Pencatatan metrik lokal nonaktif.', 'warn');
  else if (!r.events) ui.note('Belum ada catatan untuk pilihan ini. Jalankan metrics inspect.');
  if (quality.invalid || quality.duplicates) ui.note('Periksa penyimpanan melalui doctor. Baris rusak ' + quality.invalid + ' · duplikat ' + quality.duplicates, 'warn');
  if (summary) overview(ui, summary);
  if (data.auto_coverage) {
    const c = data.auto_coverage;
    ui.section('Cakupan impor otomatis');
    if (c.enabled && c.observed) ui.bar('Sesi dengan satu topik', c.recorded, c.observed);
    for (const note of coverageNotes(c)) ui.note(note);
  }
  const sources = data.delegation_sources;
  if (sources?.samples) {
    ui.section('Sumber delegasi · ' + data.days + ' hari');
    ui.bar('Transkrip tersedia', sources.available, sources.samples);
    if (sources.historical) ui.bar('Riwayat tersimpan', sources.historical, sources.samples);
    if (sources.unknown) ui.bar('Belum dapat dipastikan', sources.unknown, sources.samples);
  }
  if (r.topics) {
    const { corrections, interventions } = r.topics;
    ui.section('Topik');
    ui.stat('Selesai', trend(r.topics.closed, previous?.topics.closed));
    ui.stat('Koreksi per topik', trend(corrections.mean, previous?.topics.corrections.mean));
    ui.stat('Intervensi per topik', trend(interventions.mean, previous?.topics.interventions.mean));
    ui.stat('Target ≤3', interventions.goal);
    ui.line('Sampel koreksi ' + corrections.samples + ' · intervensi terverifikasi ' + interventions.samples);
    if (r.topics.undated_all) {
      ui.note(r.topics.undated_all + ' topik tanpa tanggal tutup yang valid di seluruh arsip dikecualikan.');
      ui.note(dateHint(r.topics));
    }
  }
  if (r.delegation?.by_agent.length || previous?.delegation?.by_agent.length) delegation(ui, r.delegation, previous?.delegation);
  if (r.review) {
    const hasReview = (period) => period && (period.drafts.samples || period.drafts.tests.samples ||
      Object.values(period.review).some((r) => r.runs.samples || r.findings.samples || r.escapes.samples));
    if (hasReview(r) || hasReview(previous)) reviews(ui, r, previous);
    else if (!r.delegation) ui.note('Belum ada data review atau draf.');
  }
  if (r.memory || r.patterns) ui.section([r.memory && 'Memori', r.patterns && 'Knowledge'].filter(Boolean).join(' dan '));
  if (r.memory) {
    const { recalls, facts } = r.memory;
    ui.bar('Pencarian berhasil', recalls.found, recalls.samples);
    ui.bar('Fakta tepat', facts.correct, facts.assessed);
    if (previous) ui.stat('Akurasi fakta', trend(facts.percent, previous.memory.facts.percent, '%'));
    if (facts.unverified) ui.note('Verifikasi penggunaan ' + facts.unverified + ' fakta terhadap acuan.');
  }
  if (coverage) ui.bar('Pola tersedia kini', coverage.available, coverage.total);
  if (coverage?.missing) ui.note(coverage.missing + ' service belum punya pola. Periksa knowledge.');
  if (r.patterns) {
    ui.bar('Kepatuhan pola', r.patterns.matched, r.patterns.decided);
    if (previous) ui.stat('Sesuai pola', trend(r.patterns.percent, previous.patterns.percent, '%'));
  }
  ui.note('Retensi ' + quality.retention_days + ' hari · — berarti data belum tersedia.');
  return ui.toString();
}
