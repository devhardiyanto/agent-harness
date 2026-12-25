// T-14: batas agent QA. Bukan sandbox: guard tidak tahu apakah sebuah tombol mengubah data.
import fs from 'node:fs';
import path from 'node:path';
import { nativePath, words } from './shell-words.mjs';
import { posix } from './lib.mjs';
import { permitFile, readPlan } from './qa-kirim.mjs';
import { access, markTab, tabOpen, visitReason, webUrl } from './qa-scope.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
// Skrip halaman untuk mengukur dan mengeklik saja. Permintaan lewat qa kirim, pindah halaman lewat navigate.
const REQUESTS = /\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import|Worker|open)\s*\(|\bnew\s+(?:XMLHttpRequest|Image)/;
const MOVES = /\blocation\s*=(?!=)|\blocation\.(?:assign|replace)|\.(?:href|src|srcset|action|formAction)\s*=(?!=)/;
const READ_ONLY = 'halaman ini hanya dilihat: jangan mengisi, mengetik, mengunggah, atau menjalankan skrip. Catat BELUM DIUJI.'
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
  const [node, script = '', qa, sub, file, ...rest] = /^[\w ./:"@+-]+$/.test(cmd.trim()) ? words(cmd) : [];
  const ours = node === 'node' && qa === 'qa' && !rest.length && !path.relative(harness, path.resolve(cwd, nativePath(script)));
  const status = !file && !/^(?:start|stop)$/.test(sub);
  if (!ours || (sub !== 'kirim' && !status)) {
    return `shell QA hanya untuk: node ${posix(harness)} qa [<service>], atau qa kirim <berkas.json di lampiran topik>.`
      + ' Membaca berkas pakai Read, Grep, Glob. Menulis pakai Write (T-14).';
  }
  if (sub !== 'kirim') return null;
  const target = path.resolve(cwd, nativePath(file ?? ''));
  const denied = file ? qaWriteReason(root, target) : 'sebutkan berkas permintaannya (T-14).';
  if (denied) return denied;
  let plan; try { plan = readPlan(target); } catch (e) { return `${e.message} (T-14).`; }
  for (const r of plan.requests) {
    const reason = visitReason(root, cfg, payload, r.target, r.writes);
    if (reason) return `${r.method} ${r.url}: ${reason}`;
  }
  fs.mkdirSync(path.dirname(permitFile(root, plan.hash)), { recursive: true });
  fs.writeFileSync(permitFile(root, plan.hash), '');
  return null;
}

// Yang boleh dibaca skrip di halaman mana pun: ukuran layar, judul, dan alamat.
const PAGE_FACT = '(?:(?:window|screen|visualViewport|document\\.(?:documentElement|body))\\.)?(?:(?:inner|outer|client|scroll|offset)(?:Width|Height|X|Y|Top|Left)|devicePixelRatio|width|height)'
  + '|(?:(?:window|document)\\.)?location\\.(?:href|origin|host|pathname)|document\\.(?:title|URL|readyState)';
const PLAIN_READ = new RegExp(`^[\\s[]*(?:${PAGE_FACT})(?:\\s*,\\s*(?:${PAGE_FACT}))*[\\s\\]]*;?\\s*$`);
const KEYS = /^(?:(?:shift\+)?tab|escape|page_?(?:up|down)|home|end|arrow(?:up|down|left|right)|up|down|left|right)(?:\s+|$)/i;

// Apakah aksi browser ini mengisi, mengetik, atau menjalankan sesuatu di halaman?
function changesPage(name, input) {
  if (['form_input', 'file_upload', 'upload_image', 'shortcuts_execute'].includes(name)) return true;
  if (name === 'javascript_tool') return !PLAIN_READ.test(String(input.text ?? input.code ?? ''));
  if (name !== 'computer') return false;
  if (['type', 'left_click_drag'].includes(input.action)) return true;
  return input.action === 'key' && !String(input.text ?? '').trim().split(/\s+/).every((k) => KEYS.test(k));
}

// Alasan menolak satu aksi Claude in Chrome, atau null.
export function qaBrowserReason(root, cfg, payload, tool = payload.tool_name, input = payload.tool_input) {
  const name = tool.replace(BROWSER_TOOL, '');
  if (Array.isArray(input.actions)) {
    for (const step of input.actions) {
      const reason = qaBrowserReason(root, cfg, payload, String(step?.name ?? step?.tool ?? ''), step?.input ?? step ?? {});
      if (reason) return reason;
    }
    return null;
  }
  const tab = String(input.tabId ?? 'utama');
  if (input.url !== undefined && !/^(?:back|forward)$/i.test(input.url)) {
    const url = webUrl(input.url);
    if (!url) return 'tulis URL lengkap, mis. http://localhost:3000/masuk atau https://contoh.com (T-14).';
    const reason = visitReason(root, cfg, payload, url);
    if (!reason) markTab(root, payload, tab, access(root, cfg, payload, url) === 'write');
    return reason;
  }
  if (!changesPage(name, input)) return null;
  if (!tabOpen(root, payload, tab)) return READ_ONLY;
  return name === 'javascript_tool' && [REQUESTS, MOVES].some((p) => p.test(String(input.text ?? input.code ?? '')))
    ? 'skrip halaman hanya untuk mengukur dan mengeklik. Kirim permintaan lewat harness.mjs qa kirim, pindah halaman lewat navigate (T-14).' : null;
}
