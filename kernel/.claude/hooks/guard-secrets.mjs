// S-07: secret di ~/.secrets hanya boleh menjadi nilai header di klien HTTP, tanpa pernah tampil.
import { words } from './shell-words.mjs';

// S-07: secret di ~/.secrets/<nama> hanya boleh dipakai sebagai nilai di klien HTTP, tanpa pernah tampil:
// `curl -H "Authorization: Bearer $(cat ~/.secrets/<nama>)" ...` atau `curl -H @~/.secrets/<nama>.header ...`.
const SECRETS_DIR = /(^|[\s"'=:@<(\/\\])\.secrets(?=[\/\\\s"')]|$)/;
const SECRETS_SUB = /\$\(\s*(?:cat\s+|<\s*)["']?[^\s)"']*\.secrets[\/\\][^\s)"']+["']?\s*\)/g;
const SECRETS_HDR = /(-H|--header)(\s+|=)["']?@[^\s"']*\.secrets[\/\\][^\s"']+["']?/g;
const HTTP_CLIENT = /^(curl|wget|xh|http|https)$/;
// Pecah per pernyataan (&&, ||, ;, |, &, baris baru), menghormati kutip; kurung tidak memecah.
function statements(s) {
  const out = []; let cur = ''; let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    const amp = c === '&' && (s[i - 1] === '>' || s[i + 1] === '>');
    if (!amp && (c === ';' || c === '\n' || c === '|' || c === '&')) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
export function checkSecrets(cmd) {
  if (!SECRETS_DIR.test(cmd)) return null;
  const how = 'Pakai secret hanya sebagai nilai di curl: -H "Authorization: Bearer $(cat ~/.secrets/<nama>)" (S-07). Isinya dibuat user sendiri.';
  const marked = cmd.replace(SECRETS_SUB, '\u0000S').replace(SECRETS_HDR, '\u0000S');
  for (const st of statements(marked)) {
    const w = words(st.replace(/\u0000S/g, 'X'));
    if (st.includes('\u0000S')) {
      if (!HTTP_CLIENT.test(w[0] || '')) return `secret ~/.secrets hanya boleh dipakai di dalam curl/wget, bukan di ${w[0] || 'perintah ini'}. ${how}`;
      const verbose = w.some((a) => a === '--verbose' || a === '--debug' || /^--trace/.test(a) || /^-[a-zA-Z]*v[a-zA-Z]*$/.test(a));
      if (verbose) return `curl -v/--verbose/--trace mencetak header, termasuk secret. Hapus flag itu.`;
    }
    if (SECRETS_DIR.test(st.replace(/\u0000S/g, '')) && !['ls', 'test', '['].includes(w[0])) return `membaca, mencetak, atau menulis ~/.secrets dilarang. ${how}`;
  }
  return null;
}
