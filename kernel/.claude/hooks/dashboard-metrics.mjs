import { dashboard } from './terminal.mjs';

const labels = {
  lifecycle: { completed: 'selesai', failed: 'gagal', timeout: 'timeout', cancelled: 'batal', running: 'aktif', unverified: 'belum terverifikasi' },
  identities: { specialist: 'spesialis', alias: 'alias', builtin: 'bawaan', plugin: 'plugin', missing: 'tanpa identitas', unrecognized: 'tak dikenal' },
  unverifiedReasons: {
    missingId: 'ID tidak ada', ambiguousId: 'ID ambigu', noNotice: 'tanpa notifikasi',
    toolMismatch: 'ID alat berbeda', missingTool: 'ID alat tidak ada', early: 'notifikasi terlalu awal', conflict: 'bukti bertentangan',
  },
  queueXml: { structure: 'struktur', duplicate: 'duplikat', identity: 'identitas', status: 'status', metadata: 'metadata' },
  dedup: { message: 'pesan', tool: 'alat', overlap: 'induk/anak', conflict: 'konflik' },
  writes: { source: 'kode', documentation: 'dokumen', metadata: 'metadata', other: 'lain' },
};

function sum(rows, get) {
  const numbers = rows.map(get).filter(Number.isFinite);
  return numbers.length ? numbers.reduce((total, n) => total + n, 0) : null;
}

function totals(rows, group) {
  return Object.fromEntries(Object.keys(labels[group]).map((k) => [k, sum(rows, (s) => s[group]?.[k])]));
}

export function breakdown(key, counts) {
  return Object.entries(labels[key]).filter(([k]) => counts?.[k] > 0).map(([k, name]) => name + ' ' + counts[k]).join(' · ');
}

const num = (n) => n == null ? '—' : n.toLocaleString('id-ID');

// Pada skema 1 semua selain spesialis tersimpan sebagai unknown. Jenisnya hanya diketahui dari identitas panggilan.
function roleCounts({ agents, identities }, kinds = ['builtin', 'plugin']) {
  const counts = { ...agents };
  for (const kind of kinds) {
    const n = Math.min(counts.unknown ?? 0, identities?.[kind] ?? 0);
    if (!n) continue;
    counts[labels.identities[kind]] = n;
    counts.unknown -= n;
  }
  return Object.entries(counts).filter(([, n]) => n > 0);
}

const unnamed = ['builtin', 'plugin', 'missing', 'unrecognized'];

// Jumlah panggilan per peran dari laporan Growth, terbanyak lebih dulu.
export function callRoles(agents) {
  return agents.flatMap((a) => roleCounts({ agents: { [a.agent]: a.links.samples }, identities: a.identities }, unnamed)).sort((a, b) => b[1] - a[1]);
}

export function roleList(session) {
  return roleCounts(session).map(([agent, n]) => agent + ' ' + n).join(', ');
}

// lifecycle mencakup panggilan induk. counts.task dapat mencakup tugas bertingkat.
function finalCount(tasks) {
  return ['completed', 'failed', 'timeout', 'cancelled'].reduce((n, key) => n + (tasks?.[key] ?? 0), 0);
}

export function resultSummary(session) {
  const { lifecycle, calls, counts } = session;
  if (!lifecycle) return 'hasil ' + counts.task + ' · tanpa hasil ' + (session.pending - (session.pendingEdits ?? 0));
  const final = finalCount(lifecycle);
  const ratio = (n, d) => d ? n + '/' + d : '—';
  const reasons = breakdown('unverifiedReasons', session.unverifiedReasons);
  const text = 'Hasil akhir ' + ratio(final, calls) + ' · berhasil ' + ratio(lifecycle.completed ?? 0, final);
  return reasons ? text + ' · alasan belum terverifikasi · ' + reasons : text;
}

// Jumlah catatan XML induk sebelum dipasangkan dengan tugas. Tampilkan hanya penghitung yang dikenal.
export function queueSummary(counts) {
  if (!counts) return '';
  const keys = Object.keys(labels.queueXml);
  if (!['accepted', ...keys].every((key) => Number.isSafeInteger(counts[key]) && counts[key] >= 0)) return '';
  const rejected = keys.reduce((n, key) => n + counts[key], 0);
  const total = counts.accepted + rejected;
  const title = 'XML antrean induk sebelum korelasi · ' + total + ' catatan';
  if (!total) return title;
  const summary = title + ' · diterima ' + counts.accepted + ' · ditolak ' + rejected;
  return rejected ? summary + ' (' + breakdown('queueXml', counts) + ')' : summary;
}

function sessions(ui, data, detail) {
  ui.section('Sesi terbaru');
  for (const s of data.sessions.slice(0, detail ? undefined : 5)) {
    if (s.error) {
      ui.note(s.session + ' · tidak dapat dibaca', 'warn');
      continue;
    }
    ui.stat(s.session, roleList(s) || 'tanpa delegasi');
    if (!detail) continue;
    ui.line(s.modified + ' · ' + s.matched + '/' + s.calls + ' transkrip terhubung');
    if (s.calls) ui.line(resultSummary(s));
    const queue = queueSummary(s.queueXml);
    if (queue) ui.line(queue);
    ui.line('Pesan ' + s.counts.message + ' · edit service ' + s.counts.edit + ' · Bash ' + s.activity.bash + ' · baca ' + s.activity.read + ' · tulis ' + s.activity.write);
    ui.line('Token masuk ' + num(s.tokens.input) + ' · keluar ' + num(s.tokens.output) + ' · cache baca ' + num(s.cache?.read) + ' · buat ' + num(s.cache?.creation));
    ui.line('Baris ' + num(s.lines) + ' · rusak ' + s.invalid + ' · dilewati ' + s.skipped + ' · duplikat ' + s.duplicates);
    for (const [key, title] of Object.entries({ lifecycle: 'Tugas', identities: 'Identitas', writes: 'Tulis', dedup: 'Duplikat' })) {
      const line = breakdown(key, s[key]);
      if (line) ui.line(title + ' · ' + line);
    }
  }
  if (!detail) ui.note('Gunakan --detail untuk rincian setiap sesi atau --json untuk otomasi.');
}

export function metricsDashboard(data, { detail, project, version, explicit, ...options } = {}) {
  const rows = data.sessions.filter((s) => !s.error);
  const ui = dashboard('Agent Harness · Inspeksi sesi', (project || 'Project') + ' / v' + (version ?? '—') + ' · hanya baca', options);
  ui.stat('Sesi diperiksa', rows.length + '/' + data.total);
  if (data.failed) ui.note(data.failed + ' sesi tidak dapat dibaca. Periksa akses berkas.', 'warn');
  if (!rows.length) {
    if (!data.total) ui.note('Belum ada sesi. Periksa CLAUDE_CONFIG_DIR atau pilih --transcript.');
    return ui.toString();
  }

  const count = (key) => sum(rows, (s) => s[key]);
  const calls = count('calls');
  const roles = new Map();
  for (const s of rows) {
    for (const [role, n] of roleCounts(s)) roles.set(role, (roles.get(role) ?? 0) + n);
  }
  ui.stat('Panggilan', num(calls));
  if (calls) {
    ui.bar('Transkrip terkait', count('matched'), calls);
    ui.bar('Kategori dikenali', calls - (roles.get('unknown') ?? 0), calls);
    ui.section('Delegasi');
    const sorted = [...roles].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
    for (const [role, n] of sorted) ui.bar(role, n, calls);
    const identity = breakdown('identities', totals(rows, 'identities'));
    if (identity) ui.line(identity);
  }

  const tasks = totals(rows, 'lifecycle');
  ui.section('Tugas dan aktivitas');
  if (calls && rows.every((s) => !s.calls || s.lifecycle)) {
    const final = finalCount(tasks);
    ui.bar('Hasil akhir', final, calls);
    ui.bar('Berhasil dari hasil akhir', tasks.completed ?? 0, final);
  }
  const reasons = breakdown('unverifiedReasons', totals(rows, 'unverifiedReasons'));
  ui.line(breakdown('lifecycle', tasks) || 'Tidak ada status tugas.');
  if (reasons) ui.line('Belum terverifikasi · ' + reasons);
  const toolCounts = ['bash', 'read', 'write'].map((key) => sum(rows, (s) => s.activity[key]));
  const toolTotal = toolCounts.reduce((total, n) => total + n, 0);
  if (toolTotal) {
    for (const [i, label] of ['Bash', 'Baca', 'Tulis'].entries()) ui.bar(label, toolCounts[i], toolTotal);
  } else ui.line('Tidak ada panggilan Bash, baca, atau tulis.');
  const writes = breakdown('writes', totals(rows, 'writes'));
  if (writes) ui.line(writes);
  ui.stat('Edit service berhasil', num(sum(rows, (s) => s.counts.edit)));
  ui.section('Token tercatat');
  ui.stat('Masuk / keluar', num(sum(rows, (s) => s.tokens.input)) + ' / ' + num(sum(rows, (s) => s.tokens.output)));
  ui.stat('Cache baca / buat', num(sum(rows, (s) => s.cache?.read)) + ' / ' + num(sum(rows, (s) => s.cache?.creation)));
  ui.stat('Sampel', num(sum(rows, (s) => s.counts.usage)));
  ui.section('Kualitas data');
  ui.stat('Baris rusak', num(count('invalid')));
  ui.stat('Duplikat', num(count('duplicates')));
  const dedup = totals(rows, 'dedup');
  if (count('duplicates')) ui.line(breakdown('dedup', dedup));
  if (dedup.conflict || count('invalid')) ui.note('Periksa konflik atau baris rusak sebelum mengimpor.', 'warn');
  if (count('missing') || count('unknown')) ui.note('Periksa berkas anak dan identitas sesi lewat --detail.', 'warn');
  if (tasks.unverified) ui.note('Sebagian tugas belum punya bukti akhir. Verifikasi sebelum menilai tingkat keberhasilan.', 'warn');
  sessions(ui, data, detail);
  ui.note('Impor hanya sesi yang membahas satu topik.');
  const selector = explicit ? '--transcript <berkas.jsonl>' : '--session <8 digit hex>';
  ui.line('node .claude/hooks/harness.mjs metrics <tanggal/slug> ' + selector + ' --with-subagents');
  return ui.toString();
}
