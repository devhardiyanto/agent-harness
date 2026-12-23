// T-14: batas agent QA. Bukan sandbox: guard tidak tahu apakah sebuah tombol mengubah data.
import path from 'node:path';
import { nativePath, segments, words } from './shell-words.mjs';
import { posix } from './lib.mjs';
import { parseCurl } from './qa-curl.mjs';
import { access, isLocal, markTab, tabOpen, webUrl } from './qa-scope.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
const URLS = /\bhttps?:\/\/[^\s"'`<>\\)]+/gi;
const OUTSIDE = 'alamat ini belum disebut user di sesi ini dan tidak terdaftar di qa.services. Minta user menyebut alamatnya di chat (T-14).';
const READ_ONLY = 'halaman di luar lokal hanya dilihat: jangan mengisi, mengetik, mengunggah, atau menjalankan skrip.'
  + ' Halaman lokal: buka alamatnya dengan navigate di tab baru. Selain itu catat BELUM DIUJI. User mengizinkan lewat qa.services.<svc>.write (T-14).';
const NO_WRITE = 'uji tulis belum diizinkan untuk alamat ini. Catat BELUM DIUJI. User mengizinkannya lewat qa.services.<svc>.write (T-14).';

const KEYWORD = /^(?:do|then|else|if|while|until|!|\{)$/;
const READER = /^(?:cat|head|tail|grep|ls|wc|jq|cut|tr|diff|echo|printf|pwd|cd|sleep|seq|date|true|false|test|\[|for|done|fi|\}|\$)?$/;
const GIT_READ = /^(?:status|diff|log|show|rev-parse|ls-files|grep|blame)$/;

// QA hanya menulis bukti di lampiran topik. Berkas sementara boleh di /tmp.
export function qaWriteReason(root, file, cwd = root) {
  const rel = posix(path.relative(root, path.resolve(cwd, nativePath(file))));
  return file === '/dev/null' || path.posix.normalize(file).startsWith('/tmp/') || /^docs\/topics\/\d{4}-\d{2}-\d{2}\/[^/]+\/lampiran\/./.test(rel)
    ? null : 'soren-qa hanya menulis bukti di docs/topics/<topik>/lampiran/ (T-14).';
}

// Pisahkan pengalihan output dari perintah, tanpa menyentuh tanda > di dalam kutip.
function redirects(seg) {
  const files = [];
  const rest = seg.replace(/"(?:\\.|[^"\\])*"|'[^']*'|[\d&]?>>?\|?\s*(&\d|"[^"]*"|'[^']*'|[^\s<>]+)/g, (all, target) => {
    if (!target) return all;
    if (!target.startsWith('&')) files.push(target.replace(/["']/g, ''));
    return ' ';
  });
  return { files, args: words(rest) };
}

// Apakah perintah selain curl ini hanya membaca?
function readsOnly(name, args) {
  if (name === 'node') return /(?:^|\/)\.claude\/hooks\/harness\.mjs$/.test(posix(args[0] ?? '')) && args[1] === 'qa';
  if (name !== 'git') return READER.test(name);
  const git = args[0] === '-C' ? args.slice(2) : args;
  return GIT_READ.test(git[0]) && !git.some((a) => /^--(?:output|ext-diff|textconv|open-files)|^-O/.test(a));
}

// Alasan menolak perintah shell QA, atau null. Yang boleh hanya curl, membaca, dan harness.mjs qa.
export function qaShellReason(root, cfg, payload, cmd) {
  if (/\b\w+_proxy=/i.test(cmd)) return 'curl QA tanpa proxy (T-14).';
  let cwd = payload.cwd || root;
  const line = cmd.replace(/\\\r?\n/g, ' ');
  const nested = [...line.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].map((m) => m[1] ?? m[2]);
  for (const seg of [line, ...nested].flatMap(segments)) {
    const { files, args } = redirects(seg);
    while (KEYWORD.test(args[0])) args.shift();
    const name = args.shift() ?? '';
    if (name === 'cd') cwd = path.resolve(cwd, nativePath(args[0] ?? '.'));
    const call = /^curl(?:\.exe)?$/i.test(name) ? parseCurl(args) : null;
    const denied = [...files, ...(call?.files ?? [])].map((f) => qaWriteReason(root, f, cwd)).find(Boolean);
    if (denied) return denied;
    if (!call) {
      if (readsOnly(name, args)) continue;
      return `"${name}" tidak dipakai saat QA. Shell hanya untuk curl, membaca, dan harness.mjs qa. Tulis bukti dengan Write (T-14).`;
    }
    if (call.unknown) return `opsi curl "${call.unknown}" tidak dipakai saat QA, termasuk -L, proxy, dan --config (T-14).`;
    if (!call.urls.length || !call.urls.every((u) => /^https?:/i.test(u) && webUrl(u))) {
      return 'tulis URL lengkap di perintah curl, mis. http://localhost:8000/api/x, tanpa variabel (T-14).';
    }
    const levels = call.urls.map((u) => access(root, cfg, payload, webUrl(u)));
    if (levels.includes(null)) return OUTSIDE;
    if (call.writes && levels.includes('read')) return NO_WRITE;
  }
  return null;
}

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
  const script = name === 'javascript_tool' ? String(input.text ?? input.code ?? '').match(URLS) ?? [] : [];
  if (script.some((u) => !webUrl(u) || !access(root, cfg, payload, webUrl(u)))) return OUTSIDE;
  if (input.url !== undefined && !/^(?:back|forward)$/i.test(input.url)) {
    const url = webUrl(input.url);
    if (!url) return 'tulis URL lengkap, mis. http://localhost:3000/masuk atau https://contoh.com (T-14).';
    const level = access(root, cfg, payload, url);
    if (!level) return OUTSIDE;
    markTab(root, payload, tab, isLocal(url) || level === 'write');
    return null;
  }
  return changesPage(name, input) && !tabOpen(root, payload, tab) ? READ_ONLY : null;
}
