// T-14: batas agent QA di browser. Bukan sandbox: guard tidak tahu apakah sebuah tombol mengubah data.
import { access, markTab, tabOpen, visitReason, webUrl } from './qa-scope.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
const URLS = /(?:\bhttps?:)?\/\/[^\s"'`<>\\)]+/gi;
const READ_ONLY = 'halaman ini hanya dilihat: jangan mengisi, mengetik, mengunggah, atau menjalankan skrip. Catat BELUM DIUJI.'
  + ' Bila alamatnya sudah punya write: true di qa.services, buka lagi di tab baru (T-14).';

// Membaca ukuran layar dan alamat aman di halaman mana pun: rantai properti tanpa pemanggilan atau penugasan.
const PLAIN_READ = /^[\w$.\s,[\]{}:'"]{1,300}$/;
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
  const targets = name === 'javascript_tool' ? String(input.text ?? input.code ?? '').match(URLS) ?? [] : [];
  return targets.map((u) => visitReason(root, cfg, payload, webUrl(u.replace(/^\/\//, 'http://')), true)).find(Boolean) ?? null;
}
