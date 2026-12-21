// Inspeksi satu project. Impor terpisah dan hanya untuk satu sesi yang dipilih pengguna.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { interactive } from './terminal.mjs';
import { metricsDashboard, breakdown } from './dashboard-metrics.mjs';
import { metricHash } from './metrics-store.mjs';

const usage = 'Pakai metrics inspect [--limit 1..50 | --session <8 digit hex> | --transcript <berkas.jsonl>] [--detail] [--json]';

function options(args) {
  const flags = new Map();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (flags.has(key)) throw new Error(usage);
    if (key === '--json' || key === '--detail') flags.set(key, true);
    else if (['--limit', '--session', '--transcript'].includes(key) && args[i + 1]?.trim() && !args[i + 1].startsWith('--')) flags.set(key, args[++i]);
    else throw new Error(usage);
  }
  const limit = flags.get('--limit') ?? '5';
  if (flags.size - Number(flags.has('--json')) - Number(flags.has('--detail')) > 1 || !/^(?:[1-9]|[1-4]\d|50)$/.test(limit)) throw new Error(usage);
  return { limit: Number(limit), file: flags.get('--transcript'), session: flags.get('--session'), json: flags.has('--json'), detail: flags.has('--detail') };
}

function describe(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || !/\.jsonl$/i.test(file)) return null;
  // Jangan cetak nama untuk berkas ekspor yang dapat memuat nama pengguna atau topik.
  const name = path.basename(file);
  const uuid = /^([0-9a-f]{8})-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.jsonl$/i.exec(name);
  const session = uuid ? uuid[1].toLowerCase() : metricHash(name).slice(0, 8);
  return { file, session, modified: stat.mtime.toISOString() };
}

function list(root) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const projects = path.join(home, 'projects');
  const dir = path.join(projects, path.resolve(root).replace(/[^a-zA-Z0-9]/g, '-'));
  try {
    for (const part of [home, projects, dir]) {
      const stat = fs.lstatSync(part, { throwIfNoEntry: false });
      if (!stat) return [];
      if (!stat.isDirectory()) throw new Error();
    }
    return fs.readdirSync(dir).filter((name) => /\.jsonl$/i.test(name))
      .map((name) => describe(path.join(dir, name))).filter(Boolean)
      .sort((a, b) => b.modified.localeCompare(a.modified) || a.session.localeCompare(b.session));
  } catch {
    throw new Error('Direktori sesi tidak dapat dibaca. Periksa CLAUDE_CONFIG_DIR dan hindari symlink.');
  }
}

export function resolveSession(root, prefix) {
  if (!/^[0-9a-f]{8}$/i.test(prefix)) throw new Error(usage);
  // Periksa semua sesi, termasuk yang tidak muncul dalam batas tampilan.
  const matches = list(root).filter(({ session }) => session === prefix.toLowerCase());
  if (matches.length !== 1) throw new Error('Sesi tidak ditemukan atau ambigu. Pilih berkas dengan --transcript.');
  return matches[0].file;
}

function describeOne(file) {
  try {
    const entry = describe(file);
    if (entry) return entry;
  } catch { /* path lokal tidak dicetak */ }
  throw new Error('Pilih berkas JSONL reguler yang dapat dibaca.');
}

function format(data, explicit, detail) {
  if (!data.total) return 'Belum ada sesi di project ini. Periksa CLAUDE_CONFIG_DIR atau pilih berkas dengan --transcript.';
  const lines = [`Inspeksi lokal · ${data.sessions.length}/${data.total} sesi · hanya baca`];
  for (const s of data.sessions) {
    if (!s.error && !detail && data.sessions.length > 1) {
      const roles = Object.entries(s.agents).map(([name, n]) => name + ' ' + n).join(', ') || 'tanpa peran';
      const pending = s.pending - (s.pendingEdits ?? 0);
      lines.push(`${s.session} · ${roles} · terkait ${s.matched}/${s.calls} · hasil ${s.counts.task} · tanpa hasil ${pending} · edit ${s.counts.edit} · rusak ${s.invalid}`);
      continue;
    }
    lines.push('', `${s.session} · diperbarui ${s.modified}`);
    if (s.error) {
      lines.push('Transkrip tidak dapat dibaca.');
      continue;
    }
    const roles = Object.entries(s.agents).map(([agent, n]) => `${agent} ${n}`).join(', ');
    lines.push(
      `Panggilan ${s.calls} · terhubung ${s.matched} · hilang ${s.missing} · tidak diketahui ${s.unknown} · subagent ${s.subagents}`,
      `Peran ${roles || '—'} · tugas dengan hasil ${s.counts.task} · tugas tanpa hasil akhir ${s.pending - (s.pendingEdits ?? 0)} · edit tertunda ${s.pendingEdits ?? 0}`,
      `Pesan ${s.counts.message} · edit service ${s.counts.edit} · Bash ${s.activity.bash} · baca ${s.activity.read} · tulis ${s.activity.write}`,
      `Token masuk ${s.tokens.input ?? '—'} · keluar ${s.tokens.output ?? '—'} · sampel ${s.counts.usage}`,
      `Baris ${s.lines} · rusak ${s.invalid} · dilewati ${s.skipped} · duplikat ${s.duplicates}`,
    );
    if (detail) {
      lines.push('Token cache baca ' + (s.cache?.read ?? '—') + ' · buat ' + (s.cache?.creation ?? '—'));
      for (const key of ['lifecycle', 'identities', 'writes', 'dedup']) {
        const text = breakdown(key, s[key]);
        if (text) lines.push(text);
      }
    }
  }
  if (!detail) lines.push('Gunakan --detail untuk rincian atau --json untuk otomasi.');
  if (data.failed < data.sessions.length) {
    const selector = explicit ? '--transcript <berkas.jsonl>' : '--session <8 digit hex>';
    lines.push('', 'Impor hanya setelah memastikan seluruh sesi membahas satu topik.',
      `node .claude/hooks/harness.mjs metrics <tanggal/slug> ${selector} --with-subagents`);
  }
  return lines.join('\n');
}

export async function inspectSessions(root, cfg, args, inspect) {
  const { file, session, limit, json, detail } = options(args);
  const explicit = file || (session && resolveSession(root, session));
  const entries = explicit ? [describeOne(explicit)] : list(root);
  const data = { schema: 1, total: entries.length, sessions: [], failed: 0 };
  for (const { file: input, session, modified } of entries.slice(0, limit)) {
    try {
      const report = await inspect(input);
      data.sessions.push({ session, modified, ...report });
    } catch {
      if (explicit) throw new Error('Transkrip tidak dapat diperiksa. Periksa format dan izin baca.');
      data.failed++;
      data.sessions.push({ session, modified, error: 'unreadable' });
    }
  }
  if (json) return JSON.stringify(data, null, 2);
  if (interactive()) return metricsDashboard(data, { detail, project: path.basename(root), explicit: !!file, version: cfg.harness_version });
  return format(data, !!file, detail);
}
