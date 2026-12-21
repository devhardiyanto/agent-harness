import { dashboard } from './terminal.mjs';

const labels = {
  lifecycle: { completed: 'selesai', failed: 'gagal', timeout: 'timeout', cancelled: 'batal', running: 'aktif', unverified: 'belum terverifikasi' },
  identities: { specialist: 'spesialis', alias: 'alias', builtin: 'bawaan', plugin: 'plugin', missing: 'tanpa peran', unrecognized: 'tak dikenal' },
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

function sessions(ui, data, detail) {
  ui.section('Sesi terbaru');
  for (const s of data.sessions.slice(0, detail ? undefined : 5)) {
    if (s.error) {
      ui.note(s.session + ' · tidak dapat dibaca', 'warn');
      continue;
    }
    const roles = Object.entries(s.agents).map(([agent, n]) => agent + ' ' + n).join(', ');
    ui.stat(s.session, roles || 'tanpa delegasi');
    if (!detail) continue;
    ui.line(s.modified + ' · ' + s.matched + '/' + s.calls + ' transkrip terhubung');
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
    for (const [role, n] of Object.entries(s.agents)) roles.set(role, (roles.get(role) ?? 0) + n);
  }
  ui.stat('Panggilan', num(calls));
  if (calls) {
    ui.bar('Transkrip terkait', count('matched'), calls);
    ui.bar('Peran dikenali', calls - (roles.get('unknown') ?? 0), calls);
    ui.section('Delegasi');
    const sorted = [...roles].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
    for (const [role, n] of sorted) ui.bar(role, n, calls);
    const identity = breakdown('identities', totals(rows, 'identities'));
    if (identity) ui.line(identity);
  }

  const tasks = totals(rows, 'lifecycle');
  ui.section('Tugas dan aktivitas');
  ui.line(breakdown('lifecycle', tasks) || 'Tidak ada status tugas.');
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
