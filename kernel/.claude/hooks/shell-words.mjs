// Pemecah perintah shell untuk guard: segmen, kata, dan path OS. Best-effort, bukan parser shell lengkap.
import os from 'node:os';
import path from 'node:path';

// Path dari perintah shell ke path OS: Git Bash `/c/x` → `C:/x`, `~` → home.
export function nativePath(p, platform = process.platform) {
  let x = String(p);
  if (x === '~' || x.startsWith('~/')) x = path.join(os.homedir(), x.slice(1));
  else if (/^\$\{?HOME\}?(\/|$)/.test(x)) x = path.join(os.homedir(), x.replace(/^\$\{?HOME\}?/, ''));
  if (platform === 'win32') { const m = /^\/([a-zA-Z])(\/.*)?$/.exec(x); if (m) x = `${m[1].toUpperCase()}:${m[2] || '/'}`; }
  return x;
}

// Pecah perintah menjadi segmen (&&, ||, ;, |, &, baris baru, subshell), menghormati kutip. `2>&1` dan `&>` bukan pemisah.
export function segments(cmd) {
  const out = []; let cur = ''; let q = null;
  const s = String(cmd);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\' && i + 1 < s.length) { cur += c + s[++i]; continue; }
    const amp = c === '&' && (s[i - 1] === '>' || s[i + 1] === '>');
    if (!amp && (c === ';' || c === '\n' || c === '|' || c === '&' || c === '(' || c === ')')) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Kata dalam satu segmen, kutip dibuang. Awalan VAR=x, sudo, command, exec, time dilewati.
export function words(seg) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q === '"' && c === '\\' && /["\\$`]/.test(seg[i + 1])) { cur += seg[++i]; continue; }
    if (q) { if (c === q) q = null; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (cur || has) out.push(cur);
  while (out.length && (/^[A-Za-z_]\w*=/.test(out[0]) || ['sudo', 'command', 'exec', 'time', 'nohup'].includes(out[0]))) out.shift();
  return out;
}
