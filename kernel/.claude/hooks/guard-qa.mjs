// T-14: batas agent QA. Bukan sandbox: guard tidak tahu apakah sebuah tombol mengubah data.
import fs from 'node:fs';
import path from 'node:path';
import { nativePath, words } from './shell-words.mjs';
import { posix } from './lib.mjs';
import { heldByOther } from './qa-pakai.mjs';
import { permitFile, readPlan } from './qa-kirim.mjs';
import { EXAMPLE, measuresOnly } from './qa-script.mjs';
import { access, markTab, tabOpen, visitReason, webUrl } from './qa-scope.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
const READ_ONLY = 'halaman ini hanya dilihat: jangan mengisi, mengetik, atau mengunggah. Catat BELUM DIUJI.'
  + ' Bila alamatnya sudah punya write: true di qa.services, buka lagi di tab baru (T-14).';

// Alasan menolak berkas yang akan ditulis QA, atau null.
export function qaWriteReason(root, file, cwd = root) {
  const rel = posix(path.relative(root, path.resolve(cwd, nativePath(file))));
  return /^docs\/topics\/\d{4}-\d{2}-\d{2}\/[^/]+\/lampiran\/./.test(rel) ? null : 'soren-qa hanya menulis di docs/topics/<topik>/lampiran/ (T-14).';
}

// Shell QA hanya satu perintah harness tanpa tanda khusus, sehingga tidak ada tata bahasa shell yang perlu ditebak.
export function qaShellReason(root, cfg, payload, cmd) {
  const harness = path.join(root, '.claude/hooks/harness.mjs');
  const cwd = payload.cwd || root;
  // "~" di tengah nama tidak diuraikan shell, mis. RUNNER~1 di Windows.
  const [node, script = '', qa, sub, file, ...rest] = /^(?:[\w ./:"@+-]|(?<=\w)~)+$/.test(cmd.trim()) ? words(cmd) : [];
  const ours = node === 'node' && qa === 'qa' && !rest.length && !path.relative(harness, path.resolve(cwd, nativePath(script)));
  const status = !file && !/^(?:start|stop)$/.test(sub);
  if (!ours || (sub !== 'kirim' && !status)) {
    return `shell QA hanya untuk: node ${posix(path.relative(cwd, harness))} qa [<service>], atau qa kirim <berkas.json di lampiran topik>.`
      + ' Membaca berkas pakai Read, Grep, Glob. Menulis pakai Write (T-14).';
  }
  if (sub !== 'kirim') return null;
  const target = path.resolve(cwd, nativePath(file ?? ''));
  const denied = file ? qaWriteReason(root, target) : 'sebutkan berkas permintaannya (T-14).';
  if (denied) return denied;
  let plan; try { plan = readPlan(target); } catch (e) { return `${e.message} (T-14).`; }
  for (const r of plan.requests) {
    const reason = visitReason(root, cfg, payload, r.target, r.writes);
    if (reason) return `${r.method} ${r.url}${r.heavy ? ' (serentak, header metode, atau lebih dari 5 kali ke path yang sama)' : ''}: ${reason}`;
  }
  fs.mkdirSync(path.dirname(permitFile(root, plan.hash)), { recursive: true });
  fs.writeFileSync(permitFile(root, plan.hash), '');
  return null;
}

const KEYS = /^(?:(?:shift\+)?tab|escape|page_?(?:up|down)|home|end|arrow(?:up|down|left|right)|up|down|left|right)(?:\s+|$)/i;

// Apakah aksi browser ini mengisi, mengetik, atau mengunggah?
function changesPage(name, input) {
  if (['form_input', 'file_upload', 'upload_image', 'shortcuts_execute'].includes(name)) return true;
  if (name !== 'computer') return false;
  if (['type', 'left_click_drag'].includes(input.action)) return true;
  return input.action === 'key' && !String(input.text ?? '').trim().split(/\s+/).every((k) => KEYS.test(k));
}

// Alasan menolak satu aksi Claude in Chrome, atau null.
export function qaBrowserReason(root, cfg, payload, tool = payload.tool_name, input = payload.tool_input) {
  const name = tool.replace(BROWSER_TOOL, '');
  if (name === 'browser_batch') {
    if (!Array.isArray(input.actions)) return 'browser_batch butuh daftar actions (T-14).';
    for (const step of input.actions) {
      const reason = qaBrowserReason(root, cfg, payload, String(step?.name ?? step?.tool ?? ''), step?.input ?? step ?? {});
      if (reason) return reason;
    }
    return null;
  }
  const held = heldByOther(root, 'chrome', payload.session_id);
  if (held) return held;
  const tab = String(input.tabId ?? 'utama');
  if (input.url !== undefined && !/^(?:back|forward)$/i.test(input.url)) {
    const url = webUrl(input.url);
    if (!url) return 'tulis URL lengkap, mis. http://localhost:3000/masuk atau https://contoh.com (T-14).';
    const reason = visitReason(root, cfg, payload, url);
    if (reason) return reason;
    if (name === 'navigate') markTab(root, payload, tab, access(root, cfg, payload, url) === 'write');
  }
  if (name === 'javascript_tool' && !measuresOnly(String(input.text ?? input.code ?? ''))) {
    return `skrip halaman hanya untuk mengukur, dalam bentuk ini: ${EXAMPLE} atau [innerWidth, document.documentElement.scrollWidth].`
      + ' Klik, isi form, dan pindah halaman lewat tool browser. Permintaan lewat harness.mjs qa kirim (T-14).';
  }
  return changesPage(name, input) && !tabOpen(root, payload, tab) ? READ_ONLY : null;
}
