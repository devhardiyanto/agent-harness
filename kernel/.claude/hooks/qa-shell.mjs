// T-14: shell agent QA. Hanya bentuk perintah sederhana, lalu hanya program yang dikenal.
import path from 'node:path';
import { nativePath, segments, words } from './shell-words.mjs';
import { posix } from './lib.mjs';
import { parseCurl } from './qa-curl.mjs';
import { visitReason, webUrl } from './qa-scope.mjs';

const NO_FILE = 'soren-qa hanya menulis bukti di docs/topics/<topik>/lampiran/ (T-14). Berkas sementara di /tmp/. Setelah cd, pakai path lengkap.';
const NOT_SIMPLE = 'pakai bentuk sederhana: tanpa subshell, $(...), "<", heredoc, atau {a,b}. Variabel ditulis di dalam kutip ganda. Token: "$(cat ~/.secrets/<nama>)" (T-14).';
const KEYWORD = /^(?:do|then|else|elif|if|while|until|!)$/;
const VARIABLE = /^(?!\w*proxy)[a-z_]\w*$/;
const plain = /^(?:cat|head|tail|grep|ls|wc|jq|cut|tr|diff|echo|pwd|cd|sleep|seq|date|true|false|done|fi)$/;
const has = (args, pattern) => args.some((a) => pattern.test(a));

// Program selain daftar plain boleh bila argumennya terbukti hanya membaca.
const READ_ONLY = {
  for: (args) => VARIABLE.test(args[0]),
  wait: (args) => !has(args, /\D/),
  printf: (args) => !/^-|\$/.test(args[0]),
  // Operatornya harus tertulis: "-v" lewat variabel menjalankan isi indeks array.
  '[': (args) => args.at(-1) === ']' && ((args.length === 3 && /^-[defnsz]$/.test(args[0])) || (args.length === 4 && /^(?:!?=|-(?:eq|ne|lt|le|gt|ge))$/.test(args[1]))),
  sort: (args) => !has(args, /^-[^-]*o|^--[co]|\$/),
  uniq: (args) => !has(args, /\$/) && args.filter((a) => !a.startsWith('-')).length <= 1,
  sed: (args) => args[0] === '-n' && /^\d+(?:,\d+)?p$/.test(args[1]) && !has(args.slice(2), /^-|\$/),
  find: (args) => !has(args, /^-(?:exec|ok|delete|fprint|fls)|\$/),
  git: (args, dirs) => {
    const [sub, ...rest] = args[0] === '-C' ? args.slice(2) : args;
    if (!dirs(args[0] === '-C' ? args[1] : null)) return false;
    return (sub === 'branch' && rest.join() === '--show-current') || /^(?:status|diff|log|show|rev-parse|ls-files|grep|blame)$/.test(sub) && !has(rest, /^--(?:ou|op|ext|text)|^-[^-]*O|\$/);
  },
};

const outside = (rel) => rel === '..' || /^\.\.[\\/]/.test(rel) || path.isAbsolute(rel);

// Alasan menolak berkas yang akan ditulis QA, atau null.
export function qaWriteReason(root, file, cwd = root) {
  if (file === '/dev/null') return null;
  const native = nativePath(file);
  if (!cwd && !path.isAbsolute(native)) return NO_FILE;
  const rel = posix(path.relative(root, path.resolve(cwd ?? root, native)));
  if (outside(rel)) return path.posix.normalize(file).startsWith('/tmp/') ? null : NO_FILE;
  return /^docs\/topics\/\d{4}-\d{2}-\d{2}\/[^/]+\/lampiran\/./.test(rel) ? null : NO_FILE;
}

// Git hanya di folder project yang tidak bisa ditulis QA, karena .git/config dapat menjalankan program.
function gitDirs(root, base, moves) {
  const trusted = (dir) => !/^-|\$/.test(dir) && !outside(path.relative(root, path.resolve(base, nativePath(dir))))
    && qaWriteReason(root, path.resolve(base, nativePath(dir), 'x')) !== null;
  return (target) => (target ? !moves.length && trusted(target) : moves.length <= 1 && ['.', ...moves].every(trusted));
}

// Perintah tanpa komentar, atau null bila bentuknya tidak bisa diperiksa dengan pasti.
function simpleCommand(cmd) {
  const text = cmd.replace(/\$\(cat ~\/\.secrets\/[\w.-]+\)/g, 'TOKEN')
    .replace(/"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|(^|[ \t\n;&|])#[^\n]*/g, (all, before) => before ?? (/^\\\n/.test(all) || all.startsWith('#') ? ' ' : all));
  let expands = false;
  const bare = text.replace(/"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]/g, (part) => {
    if (part[0] === '"') expands ||= /`|\$[[(]|\$\{(?!\w+\})/.test(part.replace(/\\[\s\S]/g, ''));
    return 'Q';
  });
  return expands || /["'`()<]|[^\S \t\n]|\$(?!\?)|\{[^\s}]*(?:,|\.\.)/.test(bare) ? null : text;
}

// Pisahkan berkas tujuan pengalihan dari kata-kata perintah.
function redirects(seg) {
  const files = [];
  const rest = seg.replace(/"(?:\\[\s\S]|[^"\\])*"|'[^']*'|[\d&]?>>?\|?\s*((?:"[^"]*"|'[^']*'|[^\s<>"'])+)/g, (all, target) => {
    if (!target) return all;
    if (!/^&(?:\d|-)$/.test(target)) files.push(target.replace(/^&|["']/g, ''));
    return ' ';
  });
  // Kata pembuka palsu menahan words() membuang awalan seperti VAR=x dan time.
  return { files, args: words(`x ${rest}`).slice(1) };
}

// Alasan menolak satu panggilan curl, atau null.
function curlReason(call, visit) {
  if (call.unknown) return `opsi curl "${call.unknown}" tidak dipakai saat QA, termasuk -L, proxy, dan --config. -w tanpa variabel, @, atau %output; cetak variabel dengan echo terpisah (T-14).`;
  const urls = call.urls.map(webUrl);
  if (!urls.length || urls.includes(null)) return 'tulis URL lengkap di perintah curl, mis. http://localhost:8000/api/x. Host tidak boleh berupa variabel (T-14).';
  return urls.map((url) => visit(url, call.writes)).find(Boolean) ?? null;
}

// Alasan menolak perintah shell QA, atau null.
export function qaShellReason(root, cfg, payload, cmd) {
  const text = simpleCommand(cmd.replace(/\r\n/g, '\n'));
  if (text === null) return NOT_SIMPLE;
  const calls = segments(text).map(redirects);
  for (const { args } of calls) while (KEYWORD.test(args[0])) args.shift();
  const base = payload.cwd || root;
  const moves = calls.filter(({ args }) => args[0] === 'cd').map(({ args }) => args[1] ?? '~');
  const cwd = moves.length ? null : base;
  const dirs = gitDirs(root, base, moves);
  const harness = path.join(root, '.claude/hooks/harness.mjs');
  for (const { files, args: [name = '', ...args] } of calls) {
    const call = /^curl(?:\.exe)?$/.test(name) ? parseCurl(args) : null;
    const denied = [...files, ...(call?.files ?? [])].map((f) => (/[\\$#]/.test(f) ? NO_FILE : qaWriteReason(root, f, cwd))).find(Boolean);
    if (denied) return denied;
    if (call) {
      const reason = curlReason(call, (url, write) => visitReason(root, cfg, payload, url, write));
      if (reason) return reason;
      continue;
    }
    const assigns = /^\w+=/.test(name) && [name, ...args].every((a) => a.includes('=') && VARIABLE.test(a.split('=')[0]));
    const status = name === 'node' && args[1] === 'qa' && args.length <= 3 && !/^(?:start|stop)$/.test(args[2])
      && (cwd || path.isAbsolute(nativePath(args[0]))) && !path.relative(harness, path.resolve(base, nativePath(args[0])));
    if (name && !plain.test(name) && !assigns && !status && !(Object.hasOwn(READ_ONLY, name) && READ_ONLY[name](args, dirs))) {
      return `"${name}" dengan argumen itu tidak dipakai saat QA. Shell hanya untuk curl, membaca, git baca di folder project,`
        + ` dan node ${posix(harness)} qa [<service>]. Variabel memakai huruf kecil. Tulis bukti dengan Write (T-14).`;
    }
  }
  return null;
}
