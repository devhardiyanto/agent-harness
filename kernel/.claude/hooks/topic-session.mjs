import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CONFIG, loadConfig, today, writeAtomic } from './lib.mjs';

export const TOPICS_DIR = 'docs/topics';

// Topik sesi = path topik terakhir di input tool atau keluaran topic new/use; teks chat tidak dihitung.
// Dibaca bertahap (≤ READ_MAX per refresh, mulai dari ekor untuk sesi besar) agar status line tidak dibatalkan karena lambat.
const TOPIC_PATH = /docs[\\/]+topics[\\/]+(\d{4}-\d{2}-\d{2})[\\/]+([a-z0-9][a-z0-9_-]*)/gi;
const READ_MAX = 1024 * 1024;
function topicsIn(text) { const out = []; for (const m of String(text).matchAll(TOPIC_PATH)) out.push(`${m[1]}/${m[2].toLowerCase()}`); return out; }
function evidence(line, svcPath) {
  const found = { topics: [], svcs: [], skills: [] };
  if (!line.includes('topics') && !line.includes('"tool_use"') && !line.includes('"Skill"') && !line.includes('command-name')) return found;
  let j; try { j = JSON.parse(line); } catch { return found; }
  const mc = j && j.message && j.message.content;
  const content = Array.isArray(mc) ? mc : typeof mc === 'string' ? [{ type: 'text', text: mc }] : [];
  for (const c of content) {
    if (c && c.type === 'tool_use' && c.name === 'Skill' && c.input && c.input.skill) found.skills.push(String(c.input.skill));
    if (c && c.type === 'text' && typeof c.text === 'string') for (const m of c.text.matchAll(/<command-name>\/?([\w:.-]+)<\/command-name>/g)) found.skills.push(m[1]);
    if (c && c.type === 'tool_use') {
      const inp = JSON.stringify(c.input || {});
      found.topics.push(...topicsIn(inp));
      for (const m of inp.matchAll(svcPath)) found.svcs.push(m[1]);
    } else if (c && c.type === 'tool_result') {
      const t = Array.isArray(c.content) ? c.content.map((x) => (x && x.text) || '').join('\n') : String(c.content || '');
      for (const l of t.split(/\r?\n/)) if (/^(dibuat|sudah ada|dipakai): /.test(l)) found.topics.push(...topicsIn(l));
    }
  }
  return found;
}
// Tanggal terakhir tiap skill dipakai, untuk laporan growth (skill usang).
export const skillUsagePath = (root) => path.join(root, '.claude', 'state', 'skill-usage.json');
function recordSkillUse(root, names, date = today()) {
  const f = skillUsagePath(root);
  let u = {}; try { u = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* belum ada */ }
  for (const n of names) u[n.replace(/^.*:/, '')] = date;
  try { writeAtomic(f, JSON.stringify(u)); } catch { /* cache saja */ }
}
function servicePathPattern(dir) {
  const parts = dir.split(/[\\/]+/).filter((part) => part && part !== '.');
  const prefix = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+');
  return prefix ? new RegExp(`(?:^|[^\\w.-])${prefix}[\\\\/]+([A-Za-z0-9][\\w.-]*)`, 'g') : /(?!)/g;
}
export function sessionTopic(root, payload = {}, servicesDir = loadConfig(root).services_dir) {
  const tp = payload.transcript_path;
  const sid = String(payload.session_id || '').replace(/[^\w-]/g, '');
  if (!tp || !sid) return null;
  const stateDir = path.join(root, '.claude', 'state');
  const sf = path.join(stateDir, `topic-${sid}.json`);
  let st = { offset: -1, id: null, svcs: [] };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(sf, 'utf8')) }; } catch { /* belum ada */ }
  const serviceDir = typeof servicesDir === 'string' && servicesDir.trim() ? servicesDir : DEFAULT_CONFIG.services_dir;
  if ((st.servicesDir ?? DEFAULT_CONFIG.services_dir) !== serviceDir) st = { offset: -1, id: null, svcs: [] };
  let size = 0; try { size = fs.statSync(tp).size; } catch { return null; }
  if (st.offset < 0) { st.offset = Math.max(0, size - READ_MAX); st.lead = st.offset > 0; } // pertama kali: sesi besar mulai dari ekor
  else if (st.lead === undefined) st.lead = false;
  if (size < st.offset) st = { offset: 0, id: null, svcs: [] }; // transcript baru/terpotong
  st.servicesDir = serviceDir;
  if (size > st.offset) {
    const svcPath = servicePathPattern(serviceDir);
    const fd = fs.openSync(tp, 'r');
    try {
      const len = Math.min(size - st.offset, READ_MAX);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.offset);
      // Batas baris dicari di byte, bukan teks: ekor bisa terpotong di tengah karakter UTF-8.
      const skip = st.lead ? buf.indexOf(10) + 1 : 0;
      const end = buf.lastIndexOf(10);
      if (end >= skip && (!st.lead || skip > 0)) {
        const svcs = new Set(st.svcs || []);
        const used = new Set();
        for (const line of buf.subarray(skip, end).toString('utf8').split('\n')) {
          const f = evidence(line, svcPath);
          if (f.topics.length) { st.id = f.topics[f.topics.length - 1]; svcs.clear(); }
          for (const sv of f.svcs) svcs.add(sv);
          for (const sk of f.skills) used.add(sk);
        }
        if (used.size) recordSkillUse(root, [...used]);
        st.svcs = [...svcs];
        st.offset += end + 1;
        st.lead = false;
        try { writeAtomic(sf, JSON.stringify(st)); } catch { /* cache saja */ }
      } else if (len === READ_MAX) { st.offset += len; st.lead = buf[len - 1] !== 10; try { writeAtomic(sf, JSON.stringify(st)); } catch { /* abaikan */ } } // satu baris > READ_MAX
    } finally { fs.closeSync(fd); }
  }
  if (!st.id) return null;
  const [date, slug] = st.id.split('/');
  const dir = path.join(root, TOPICS_DIR, date, slug);
  return fs.existsSync(dir) ? { date, slug, id: st.id, dir, services: st.svcs || [] } : null;
}
