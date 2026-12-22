// T-14: agent QA hanya menyentuh aplikasi lokal. Chrome membawa login asli user, jadi alamat lain ditolak sebelum dibuka.
// Best-effort seperti guard lain. Klik tautan keluar dari halaman tidak terlihat di sini dan dibatasi lewat instruksi agent.
import path from 'node:path';
import { segments, words } from './shell-words.mjs';
import { posix } from './lib.mjs';

export const QA_AGENT = 'soren-qa';
export const BROWSER_TOOL = /^mcp__claude-in-chrome__/;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const URLS = /\bhttps?:\/\/[^\s"'`<>\\)]+/gi;
const WRITE_FLAG = /^(?:-d|-F|-T|--data(?:-\w+)*|--json|--form(?:-\w+)*|--upload-file|--post-data|--post-file)(?:=|$)|^-[sSifkvgjN]*[dFT]/;
const CLIENT = /^(?:curl|wget)(?:\.exe)?$/i;

export function localUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && LOCAL.has(url.hostname) && !url.username ? url : null;
  } catch { return null; }
}

function method(args) {
  for (let i = 0; i < args.length; i++) {
    const inline = /^(?:-[sSifkvgjN]*X|--request=|--method=)(.+)$/.exec(args[i]);
    if (inline) return inline[1].toUpperCase();
    if (/^-[sSifkvgjN]*X$|^--(?:request|method)$/.test(args[i])) return (args[i + 1] ?? '').toUpperCase();
  }
  const get = args.some((a) => ['-G', '--get', '-I', '--head'].includes(a));
  return !get && args.some((a) => WRITE_FLAG.test(a)) ? 'POST' : 'GET';
}

// Uji tulis hanya untuk service yang ditandai user, karena API lokal bisa tersambung ke database bersama.
function writable(cfg, url) {
  return Object.values(cfg.qa?.services ?? {}).some((s) => s?.write === true && localUrl(s.url)?.origin === url.origin);
}

export function qaShellReason(cfg, cmd) {
  const outside = 'soren-qa hanya boleh menguji alamat lokal (T-14).';
  for (const seg of segments(cmd)) {
    const [name = '', ...args] = words(seg);
    const program = posix(name).split('/').pop();
    // Isi permintaan curl boleh memuat URL luar, mis. menguji pengalihan. Tujuannya tetap harus lokal.
    const targets = CLIENT.test(program) ? args.map((a) => a.replace(/^--url=/, '')).filter((a) => /^https?:/i.test(a)) : (seg.match(URLS) ?? []);
    if (targets.some((u) => !localUrl(u))) return outside;
    if (/^(?:bru|newman|httpie|http|https|xh)$/i.test(program) || (/^(?:npx|pnpx|bunx)$/i.test(program) && args.some((a) => /usebruno|newman/i.test(a)))) {
      return 'soren-qa menjalankan koleksi API lewat curl agar alamat dan metodenya bisa diperiksa (T-14).';
    }
    if (!CLIENT.test(program)) continue;
    const urls = targets.map(localUrl);
    if (!urls.length) return 'tulis URL lokal lengkap di perintah curl, mis. http://localhost:8000/api/x, tanpa variabel (T-14).';
    if (args.some((a) => ['-L', '--location', '--location-trusted', '-K', '--config'].includes(a) || /^-[sSifkvgjN]*L/.test(a))) {
      return 'curl QA tanpa -L atau --config: pengalihan bisa keluar dari alamat lokal (T-14).';
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method(args)) && !urls.every((u) => writable(cfg, u))) {
      return 'uji tulis belum diizinkan untuk alamat ini. Catat BELUM DIUJI. User menandai service aman lewat qa.services.<svc>.write (T-14).';
    }
  }
  return null;
}

export function qaBrowserReason(input) {
  const visit = (value, key) => {
    if (typeof value === 'string') {
      if (key === 'url' && !/^(?:back|forward)$/i.test(value) && !localUrl(value)) return true;
      return [...value.matchAll(URLS)].some((m) => !localUrl(m[0]));
    }
    return value && typeof value === 'object' ? Object.entries(value).some(([k, v]) => visit(v, Array.isArray(value) ? key : k)) : false;
  };
  return visit(input, '') ? 'soren-qa hanya boleh membuka halaman lokal dengan URL lengkap, mis. http://localhost:3000/masuk (T-14).' : null;
}

export function qaWriteReason(root, file) {
  const rel = posix(path.relative(root, path.resolve(root, file)));
  return /^docs\/topics\/\d{4}-\d{2}-\d{2}\/[^/]+\/lampiran\/./.test(rel) ? null : 'soren-qa hanya menulis bukti di docs/topics/<topik>/lampiran/ (T-14).';
}
