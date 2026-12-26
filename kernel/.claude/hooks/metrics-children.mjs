// Hanya ikuti ID dari hasil panggilan. Abaikan outputFile, prompt dan jalur yang dikirim tool.
import fs from 'node:fs';
import path from 'node:path';

export function regular(file) {
  const stat = fs.lstatSync(file);
  return stat.isFile() && stat.nlink === 1;
}

function childPath(parent, id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  const base = path.basename(parent).slice(0, -6);
  if (!base || base === '.' || base === '..') return;
  const dir = path.join(path.dirname(parent), base);
  if (!fs.lstatSync(dir).isDirectory()) return;
  const children = path.join(dir, 'subagents');
  if (!fs.lstatSync(children).isDirectory()) return;
  const child = path.join(children, 'agent-' + id + '.jsonl');
  if (regular(child)) return child;
}

// Waktu perubahan terakhir dan jumlah byte semua transkrip anak. Hanya metadata, isinya tidak dibaca.
export function childrenState(parent) {
  try {
    const dir = path.join(parent.slice(0, -6), 'subagents');
    const files = fs.readdirSync(dir).filter((name) => /^agent-[\w-]+\.jsonl$/.test(name)).map((name) => fs.lstatSync(path.join(dir, name)));
    return [Math.floor(Math.max(0, ...files.map((stat) => stat.mtimeMs))), files.reduce((sum, stat) => sum + stat.size, 0)];
  } catch { return [0, 0]; }
}

export async function followChildren(parent, calls, scan, accept, start) {
  const owners = new Map();
  for (const call of calls.values()) {
    if (call.id) owners.set(call.id, owners.has(call.id) ? null : call);
  }
  for (const call of calls.values()) {
    let status = 'unknown';
    if (call.session && owners.get(call.id) === call && !call.conflict) {
      try {
        const file = childPath(parent, call.id);
        // Agent lama yang juga berhenti sebelum retensi tidak perlu dibaca.
        if (file && !(call.expired && fs.lstatSync(file).mtimeMs < start)) {
          const child = await scan(file, call);
          if (child.confirmed && !child.conflict) {
            accept(child);
            status = 'matched';
          }
        }
      } catch (error) {
        if (error.code === 'ENOENT') status = 'missing';
      }
    }
    call.link = status;
  }
}
