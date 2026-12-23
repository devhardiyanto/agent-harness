// Menyalakan service lokal dari perintah yang didaftarkan user, lalu mematikan hanya yang dinyalakan di sini.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readJson, writeAtomic } from './lib.mjs';
import { alive } from './qa.mjs';

const dir = (root) => path.join(root, '.claude/state');
const file = (root) => path.join(dir(root), 'qa-servers.json');
// PID bisa dipakai ulang setelah komputer dinyalakan ulang.
const boot = () => Math.round((Date.now() / 1000 - os.uptime()) / 60);
const saved = (root) => Object.fromEntries(Object.entries(readJson(file(root), {}) ?? {}).filter(([, s]) => Math.abs(s.boot - boot()) <= 2));
const running = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export async function startServer(root, svc, entry, waitMs) {
  if (!entry?.start) return { ok: false, text: `perintah belum didaftarkan. Isi qa.services.${svc}.start` };
  if (await alive(entry.url)) return { ok: true, text: 'sudah hidup, tidak dinyalakan ulang' };
  const servers = saved(root);
  let failed = false;
  if (!servers[svc] || !running(servers[svc].pid)) {
    fs.mkdirSync(dir(root), { recursive: true });
    const log = fs.openSync(path.join(dir(root), `qa-${svc}.log`), 'w');
    const child = spawn(entry.start, { cwd: root, shell: true, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    child.on('error', () => { failed = true; });
    child.on('exit', (code) => { failed = code !== 0; });
    child.unref();
    fs.closeSync(log);
    servers[svc] = { pid: child.pid, boot: boot() };
    writeAtomic(file(root), JSON.stringify(servers));
  }
  const log = `.claude/state/qa-${svc}.log`;
  for (const until = Date.now() + waitMs; Date.now() < until;) {
    if (await alive(entry.url)) return { ok: true, text: 'hidup' };
    // Keluar dengan kode 0 berarti perintah menyalakan layanan di latar, mis. docker compose up -d.
    if (failed) return { ok: false, text: `berhenti sebelum siap. Baca ${log}` };
    await new Promise((done) => { setTimeout(done, 1000); });
  }
  return { ok: false, text: `masih menyala. Jalankan lagi perintah yang sama, atau baca ${log}` };
}

export function stopServer(root, svc) {
  const servers = saved(root);
  const pid = servers[svc]?.pid;
  if (!pid) return { ok: true, text: 'tidak dinyalakan oleh harness, dibiarkan' };
  delete servers[svc];
  if (!running(pid)) {
    writeAtomic(file(root), JSON.stringify(servers));
    return { ok: true, text: 'perintah awalnya sudah selesai. Bila server masih hidup, matikan sendiri' };
  }
  let stopped = true;
  if (process.platform === 'win32') stopped = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).status === 0;
  else { try { process.kill(-pid, 'SIGTERM'); } catch { stopped = false; } }
  if (!stopped) return { ok: false, text: `gagal dimatikan. Hentikan proses ${pid} secara manual` };
  writeAtomic(file(root), JSON.stringify(servers));
  return { ok: true, text: 'dimatikan' };
}
