// Guard memori (B-08, B-09): simpul dan MEMORY.md hanya ditulis lewat Edit/Write, yang memeriksa batas dan isi.
// Tulis lewat shell, termasuk fungsi shell dengan path relatif dan skrip Python/Node, ditolak.
// Memori bawaan Claude Code (~/.claude/projects/<root>/memory/) tidak dipakai.
import path from 'node:path';
import { charCount } from './memory.mjs';
import { parseNode, NODE_TARGET, SUMMARY_TARGET } from './simpul.mjs';
import { posix } from './lib.mjs';

export const MEMORY_PATH = /(^|[\\/])(docs[\\/]+memory[\\/]+(MEMORY\.md|f[\\/]+[^\\/]+\.md)|\.harness[\\/]+USER\.md)$/i;
export const AUTO_MEMORY = /(^|[\\/])\.claude[\\/]+projects[\\/]+[^\\/]+[\\/]+memory([\\/]|$)/i;
const MENTION = /docs[\\/]+memory[\\/]+(f([\\/]|\b)|MEMORY\.md)|\.harness[\\/]+USER\.md|\.claude[\\/]+projects[\\/]+[^\\/\s'"]+[\\/]+memory/i;
const MEMORY_DIR = /(^|\/)(docs\/memory(\/f)?|\.claude\/projects\/[^/]+\/memory)(\/|$)/i;
// API tulis/hapus berkas di skrip interpreter (heredoc, -c, -e).
const SCRIPT_WRITE = new RegExp([
  /\bopen\s*\([^)]*,\s*(mode\s*=\s*)?['"]([wax]|r\+)[bt+]*['"]/, /\.write(_text|_bytes)?\s*\(/, /\bwrite(File|FileSync)\b|\bappendFile|createWriteStream/,
  /\b(rename|unlink|rm|copyFile)Sync\b/, /\bshutil\.|\bos\.(remove|rename|replace|unlink)\b/, /Set-Content|Out-File|Add-Content/,
].map((r) => r.source).join('|'));
const NULL_SINK = /^(\/dev\/null|nul|&\d?|-)$/i;
// Perintah yang menulis ke semua argumen, atau hanya ke argumen terakhir (tujuan).
const WRITES_ALL = new Set(['tee', 'mv', 'rm', 'touch', 'truncate', 'unlink', 'rmdir']);
const WRITES_LAST = new Set(['cp', 'ln', 'install', 'rsync']);

export const isMemoryDir = (dir) => MEMORY_DIR.test(posix(path.resolve(dir)));

// Target redirect `>`/`>>` dalam satu segmen, tanpa `2>&1` dan /dev/null.
function redirectTargets(seg) {
  const out = [];
  for (const m of seg.matchAll(/(?<![<>&=-])(?:\d|&)?>>?(?!=)\s*(["']?)([^\s"';&|<>]+)\1/g)) if (!NULL_SINK.test(m[2])) out.push(m[2]);
  return out;
}

const touchesMemory = (a) => MEMORY_PATH.test(a) || AUTO_MEMORY.test(a) || MENTION.test(a);

// Satu segmen shell menulis memori? `w` = kata segmen, `cwd` = direktori kerja setelah `cd`.
export function segmentWritesMemory(seg, w, cwd) {
  const targets = redirectTargets(seg);
  const cmd = w[0] === '{' ? w[1] : w[0];
  const sedInPlace = cmd === 'sed' && w.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'));
  const dd = cmd === 'dd' ? w.filter((a) => a.startsWith('of=')).map((a) => a.slice(3)) : [];
  const args = w.slice(w[0] === '{' ? 2 : 1).filter((a) => !a.startsWith('-'));
  const written = [...targets, ...dd, ...(WRITES_ALL.has(cmd) || sedInPlace ? args : WRITES_LAST.has(cmd) ? args.slice(-1) : [])];
  if (!written.length) return false;
  // Menghapus sisa memori bawaan setelah dipindah (B-09) boleh.
  if ((cmd === 'rm' || cmd === 'unlink') && written.every((a) => AUTO_MEMORY.test(a))) return false;
  // Di dalam folder memori, path relatif (`cat > "$1.md"`) juga berarti menulis memori.
  return isMemoryDir(cwd) || written.some(touchesMemory);
}

// Skrip interpreter yang menyebut path memori dan memakai API tulis.
export const scriptWritesMemory = (cmd, cwd) => SCRIPT_WRITE.test(cmd) && (MENTION.test(cmd) || isMemoryDir(cwd));

export const SHELL_REASON = 'memori ditulis lewat Edit/Write (dicek batas dan isinya), bukan lewat shell, fungsi shell, atau skrip.'
  + ' Hapus: node .claude/hooks/harness.mjs memori --hapus <simpul>.';
export const AUTO_REASON = 'memori bawaan Claude Code (~/.claude/projects/<root>/memory/) tidak dipakai (B-09).'
  + ' Fakta project → simpul docs/memory/f/<slug>.md; preferensi lintas root → ~/.harness/USER.md (skill belajar).';

// Target simpul (B-08): ringkasan ≤ 100 dan isi ≤ 400 karakter. Simpul lama yang sudah melewati target boleh diedit selama tidak bertambah panjang.
export function nodeTargetReason(prev, next) {
  const n = parseNode(next, 'x');
  const p = prev === null ? null : parseNode(prev, 'x');
  for (const [field, max, label] of [['ringkas', SUMMARY_TARGET, 'ringkas:'], ['isi', NODE_TARGET, 'isi simpul']]) {
    const len = charCount(n[field]);
    if (len > max && (!p || len > charCount(p[field]))) {
      return `${label} ${len}/${max} karakter. Padatkan dulu: satu fakta, subjek → aturan atau aksi; bukti panjang ke topik dan tautkan [[topik:<tanggal>/<slug>]].`;
    }
  }
  return null;
}
