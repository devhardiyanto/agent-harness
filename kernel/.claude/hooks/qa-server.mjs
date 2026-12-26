// Menyalakan service lokal dari perintah yang didaftarkan user, lalu mematikan hanya yang dinyalakan di sini.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readJson, writeAtomic } from './lib.mjs';
import { alive } from './qa.mjs';
import { locked } from './qa-pakai.mjs';

const dir = (root) => path.join(root, '.claude/state');
const file = (root, svc) => path.join(dir(root), `qa-server-${svc}.json`);
// Satu berkas per service, supaya dua sesi tidak saling menimpa. Sampai 2.16.0 semuanya di qa-servers.json.
const saved = (root, svc) => readJson(file(root, svc), null) ?? readJson(path.join(dir(root), 'qa-servers.json'), {})?.[svc];

// Waktu mulai proses, atau '' bila tidak berjalan. Nomor proses saja bisa sudah dipakai program lain.
function startedAt(pid) {
  if (process.platform === 'linux') {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ');
      return stat[0] === 'Z' ? '' : stat[19];
    } catch { return ''; }
  }
  const [cmd, args] = process.platform === 'win32'
    ? ['powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).StartTime.Ticks`]] : ['ps', ['-o', 'lstart=', '-p', String(pid)]];
  return (spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true }).stdout ?? '').trim();
}
const running = (server) => !!server?.started && startedAt(server.pid) === server.started;

// Apakah server yang dinyalakan harness, atau alamatnya, masih hidup?
export const serverUp = async (root, svc, url) => running(saved(root, svc)) || (!!url && await alive(url));

// Nyalakan service dari qa.services.<svc>.start dan tunggu sampai alamatnya menjawab.
export async function startServer(root, svc, entry, waitMs) {
  if (!entry?.start) return { ok: false, text: `perintah belum didaftarkan. Isi qa.services.${svc}.start` };
  if (await alive(entry.url)) return { ok: true, text: 'sudah hidup, tidak dinyalakan ulang' };
  let failed = false;
  const start = () => locked(root, `server-${svc}`, () => {
    if (running(saved(root, svc))) return;
    fs.mkdirSync(dir(root), { recursive: true });
    const log = fs.openSync(path.join(dir(root), `qa-${svc}.log`), 'w');
    const child = spawn(entry.start, { cwd: root, shell: true, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    child.on('error', () => { failed = true; });
    child.on('exit', (code) => { failed = code !== 0; });
    child.unref();
    fs.closeSync(log);
    writeAtomic(file(root, svc), JSON.stringify({ pid: child.pid, started: startedAt(child.pid) }));
  });
  // Kunci yang ditinggal proses mati baru bisa diambil setelah sepuluh detik. Tiap percobaan menunggu satu detik.
  let busy = start();
  for (let i = 0; busy && i < 12; i++) busy = start();
  if (busy) return { ok: false, text: 'belum dinyalakan, proses lain masih memegang kuncinya. Jalankan lagi perintah yang sama' };
  const log = `.claude/state/qa-${svc}.log`;
  for (const until = Date.now() + waitMs; Date.now() < until;) {
    if (await alive(entry.url)) return { ok: true, text: 'hidup' };
    // Keluar dengan kode 0 berarti perintah menyalakan layanan di latar, mis. docker compose up -d.
    if (failed) return { ok: false, text: `berhenti sebelum siap. Baca ${log}` };
    await new Promise((done) => { setTimeout(done, 1000); });
  }
  return { ok: false, starting: true, text: `masih menyala. Jalankan lagi perintah yang sama, atau baca ${log}` };
}

// Matikan service yang dinyalakan startServer. Catatannya dihapus setelah proses dan alamatnya berhenti.
export async function stopServer(root, svc, entry) {
  const server = saved(root, svc);
  if (!server?.pid) return { ok: true, text: 'tidak dinyalakan oleh harness, dibiarkan' };
  const forget = (text) => {
    // Catatan kosong menutupi catatan lama di qa-servers.json. Server yang baru dinyalakan proses lain dibiarkan.
    locked(root, `server-${svc}`, () => { if (saved(root, svc)?.pid === server.pid) writeAtomic(file(root, svc), '{}'); });
    return { ok: true, text };
  };
  if (!running(server)) return forget('perintah awalnya sudah selesai. Bila server masih hidup, matikan sendiri');
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true });
  else { try { process.kill(-server.pid, 'SIGTERM'); } catch { /* berhenti lebih dulu */ } }
  // Shell induk bisa berhenti lebih dulu daripada server di bawahnya.
  const up = async () => running(server) || (!!entry?.url && await alive(entry.url));
  for (let i = 0; i < 20 && await up(); i++) await new Promise((done) => { setTimeout(done, 250); });
  return await up() ? { ok: false, text: `masih hidup setelah diminta berhenti. Hentikan proses ${server.pid} dan turunannya secara manual` } : forget('dimatikan');
}
