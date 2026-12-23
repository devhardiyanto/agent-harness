// T-14: batas agent QA. Alamat di luar lokal hanya dilihat, kecuali user mengizinkan uji tulis di qa.services.
// Best-effort seperti guard lain: guard tidak tahu apakah sebuah tombol mengubah data. Itu dibatasi lewat instruksi agent.
import path from 'node:path';
import { segments, words } from './shell-words.mjs';
import { posix } from './lib.mjs';
import { access, isLocal, markTab, tabOpen, webUrl } from './qa-scope.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
const URLS = /\bhttps?:\/\/[^\s"'`<>\\)]+/gi;
const WRITE_FLAG = /^(?:-d|-F|-T|--data(?:-\w+)*|--json|--form(?:-\w+)*|--upload-file|--post-data|--post-file)(?:=|$)|^-[sSifkvgjN]*[dFT]/;
const CLIENT = /^(?:curl|wget)(?:\.exe)?$/i;
const OUTSIDE = 'alamat ini belum disebut user di sesi ini dan tidak terdaftar di qa.services. Minta user menyebut alamatnya di chat (T-14).';
const READ_ONLY = 'halaman di luar lokal hanya dilihat: jangan mengisi, mengetik, mengunggah, atau menjalankan skrip.'
  + ' Halaman lokal: buka alamatnya dengan navigate di tab baru. Selain itu catat BELUM DIUJI. User mengizinkan lewat qa.services.<svc>.write (T-14).';

function method(args) {
  for (let i = 0; i < args.length; i++) {
    const inline = /^(?:-[sSifkvgjN]*X|--request=|--method=)(.+)$/.exec(args[i]);
    if (inline) return inline[1].toUpperCase();
    if (/^-[sSifkvgjN]*X$|^--(?:request|method)$/.test(args[i])) return (args[i + 1] ?? '').toUpperCase();
  }
  const get = args.some((a) => ['-G', '--get', '-I', '--head'].includes(a));
  return !get && args.some((a) => WRITE_FLAG.test(a)) ? 'POST' : 'GET';
}

export function qaShellReason(root, cfg, payload, cmd) {
  for (const seg of segments(cmd)) {
    const [name = '', ...args] = words(seg);
    const program = posix(name).split('/').pop();
    if (/^(?:bru|newman|httpie|http|https|xh)$/i.test(program) || (/^(?:npx|pnpx|bunx)$/i.test(program) && args.some((a) => /usebruno|newman/i.test(a)))) {
      return 'soren-qa menjalankan koleksi API lewat curl agar alamat dan metodenya bisa diperiksa (T-14).';
    }
    if (!CLIENT.test(program)) {
      if ((seg.match(URLS) ?? []).some((u) => !isLocal(webUrl(u)))) return 'akses jaringan ke alamat luar hanya lewat curl atau Claude in Chrome (T-14).';
      continue;
    }
    // Isi permintaan dan header boleh memuat URL lain, mis. menguji pengalihan. Yang diperiksa tujuannya.
    const targets = args.filter((a, i) => /^(?:--url=)?https?:/i.test(a) && !['-e', '--referer', '-H', '--header', '-d', '--data', '--json'].includes(args[i - 1]));
    if (!targets.length) return 'tulis URL lengkap di perintah curl, mis. http://localhost:8000/api/x, tanpa variabel (T-14).';
    if (args.some((a) => ['-L', '--location', '--location-trusted', '-K', '--config'].includes(a) || /^-[sSifkvgjN]*L/.test(a))) {
      return 'curl QA tanpa -L atau --config: pengalihan bisa keluar dari alamat yang diizinkan (T-14).';
    }
    const writes = !['GET', 'HEAD', 'OPTIONS'].includes(method(args));
    for (const target of targets) {
      const url = webUrl(target.replace(/^--url=/, ''));
      const level = url && access(root, cfg, payload, url);
      if (!level) return OUTSIDE;
      if (writes && level !== 'write') return 'uji tulis belum diizinkan untuk alamat ini. Catat BELUM DIUJI. User mengizinkannya lewat qa.services.<svc>.write (T-14).';
    }
  }
  return null;
}

// Membaca ukuran layar dan alamat aman di halaman mana pun: rantai properti tanpa pemanggilan atau penugasan.
const PLAIN_READ = /^[\w$.\s,[\]{}:'"]{1,300}$/;
const KEYS = /^(?:(?:shift\+)?tab|escape|page_?(?:up|down)|home|end|arrow(?:up|down|left|right)|up|down|left|right)(?:\s+|$)/i;

function changesPage(name, input) {
  if (['form_input', 'file_upload', 'upload_image', 'shortcuts_execute'].includes(name)) return true;
  if (name === 'javascript_tool') return !PLAIN_READ.test(String(input.text ?? input.code ?? ''));
  if (name !== 'computer') return false;
  if (['type', 'left_click_drag'].includes(input.action)) return true;
  return input.action === 'key' && !String(input.text ?? '').trim().split(/\s+/).every((k) => KEYS.test(k));
}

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

export function qaWriteReason(root, file) {
  const rel = posix(path.relative(root, path.resolve(root, file)));
  return /^docs\/topics\/\d{4}-\d{2}-\d{2}\/[^/]+\/lampiran\/./.test(rel) ? null : 'soren-qa hanya menulis bukti di docs/topics/<topik>/lampiran/ (T-14).';
}
