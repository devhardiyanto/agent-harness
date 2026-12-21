// Ringkasan terminal memakai hasil pemeriksaan yang sama dengan tabel dan doctor --json.
import path from 'node:path';
import { dashboard } from './terminal.mjs';
import { cacheState } from './knowledge.mjs';

function view(name, root, cfg, options) {
  return dashboard('Agent Harness  ·  ' + name, `${path.basename(root)}  /  v${cfg.harness_version}`, options);
}

function capacity(out, rows, split) {
  for (const row of rows) {
    if (split && row.kind === 'project') continue;
    const label = row.kind === 'user' ? 'USER.md' : 'MEMORY.md';
    if (row.count === undefined) {
      out.stat(label, row.state);
      continue;
    }
    out.bar(label, row.count, row.limit);
    if (row.legacy) out.note(`${label} masih format 1.x → memori --rapikan`);
    else if (row.count >= row.limit * 0.9) {
      const left = row.limit - row.count;
      const state = left < 0 ? 'melebihi batas sebanyak ' + -left : 'tersisa ' + left;
      out.note(`${label} · ${state} karakter. Periksa fakta yang bisa digabungkan.`, 'warn');
    }
  }
}

export function doctorView(root, cfg, { rows, fresh, present, plan, split, detail }, options) {
  const out = view('Doctor', root, cfg, options);
  const count = (status) => rows.filter((r) => r[1] === status).length;
  out.section('Pemeriksaan').line(`${count('OK')} OK · ${count('INFO')} info · ${count('PERINGATAN')} peringatan · ${count('GAGAL')} gagal`);
  const total = cfg.services.length;
  if (total) out.bar('Service di disk', present, total).bar('Knowledge segar', fresh, total);
  for (const row of plan) {
    if (row.count !== undefined && !(split && row.kind === 'project')) out.bar(row.kind === 'user' ? 'USER.md' : 'MEMORY.md', row.count, row.limit);
  }
  for (const [status, title, kind] of [['GAGAL', 'Gagal', 'error'], ['PERINGATAN', 'Peringatan', 'warn'], ['INFO', 'Info', 'info'], ['OK', 'Terverifikasi', 'ok']]) {
    const group = rows.filter(([name, result, note]) => result === status && (detail || result !== 'OK' || (note && name !== 'kapasitas memori')));
    if (!group.length) continue;
    out.section(title);
    for (const [name, , note] of group) out.note(note ? name + ' · ' + note : name, kind);
  }
  if (!detail) out.line('Semua pemeriksaan → doctor --detail');
  return out.toString();
}

export function knowledgeView(root, cfg, rows, coverage, detail, options) {
  const out = view('Knowledge', root, cfg, options);
  if (!rows.length) return out.note('Belum ada service di harness.config.json.').toString();
  const filter = (status) => rows.filter((r) => cacheState(r) === status);
  const missing = filter('belum');
  const fresh = filter('ok');
  const unknown = filter('unknown');
  const stale = filter('usang').sort((a, b) => b.behind - a.behind);
  out.section('Cakupan dokumen')
    .bar('Ringkasan', rows.length - missing.length, rows.length)
    .bar('Segar', fresh.length, rows.length)
    .bar('Pola', coverage.available, coverage.total);
  if (stale.length) {
    out.section('Urutan tinjauan berdasarkan selisih commit');
    for (const r of stale) out.stat(r.svc, `${r.behind} commit · diperbarui ${r.updated || '—'}`);
  }
  if (missing.length) out.note('Belum ada ringkasan → bootstrap ' + missing.map((r) => r.svc).join(', '), 'warn');
  if (coverage.missing.length) out.note('Belum ada patterns.md → bootstrap lengkap ' + coverage.missing.join(', '), 'warn');
  if (unknown.length) out.note('Umur tidak terbaca, periksa baseline untuk ' + unknown.map((r) => r.svc).join(', '));
  const pending = rows.flatMap((r) => r.pending.map((p) => [r, p])).filter(([, p]) => detail || !p.merged);
  if (pending.length) {
    out.section('Status merge');
    for (const [r, p] of pending) out.note(`${r.svc} · ${p.branch}@${p.sha} · ${p.merged ? 'merged' : 'belum merged'}`, p.merged ? 'ok' : 'info');
  }
  if (detail) {
    out.section('Baseline');
    for (const r of rows) {
      const ref = r.base ? `${r.base}@${r.baseSha.slice(0, 7)} (${r.baseReason})` : 'baseline tidak tersedia';
      out.stat(r.svc, [r.state, r.updated || '—', ref].join(' · '));
    }
  } else out.line('Rincian per service → knowledge --detail');
  return out.toString();
}

export function memoryView(root, cfg, plan, network, options) {
  const out = view('Memori', root, cfg, options);
  if (network) {
    const { ws, arsip, synced, quality, stale } = network;
    out.section('Jaringan').stat('Simpul', ws.total).stat('Working set', ws.slugs.length).stat('Arsip', arsip);
    out.section('Kapasitas karakter').bar('Working set', ws.chars, ws.limit);
    capacity(out, plan, true);
    out.section('Kualitas');
    if (!synced) out.note('MEMORY.md tidak sesuai simpul → memori --bangun', 'warn');
    for (const issue of ws.issues) out.note('Simpul dilewati · ' + issue, 'warn');
    for (const [label, value] of quality) out.stat(label, value);
    if (stale.length) {
      out.section('Di luar working set');
      out.line(`Tidak dipakai > ${Number(cfg.learn.fact_unused_days) || 120} hari`);
      out.line(stale.map((n) => `${n.slug} (${n.dipakai})`).join(', '));
      out.note('Setelah persetujuan pengguna → memori --arsip <simpul>');
    }
  } else {
    out.section('Kapasitas karakter');
    capacity(out, plan, false);
    for (const r of plan) {
      if (r.entries !== undefined) out.stat(r.kind === 'user' ? 'Fakta profil' : 'Fakta project', r.entries);
    }
    if (!plan.some((r) => r.legacy) && plan.some((r) => r.kind === 'project' && r.entries)) out.note('Lihat rencana pemecahan → memori --pecah');
  }
  return out.toString();
}
