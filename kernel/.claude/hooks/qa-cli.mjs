// Perintah harness.mjs qa: kesiapan service, server lokal, penanda pemakaian, dan permintaan uji.
import fs from 'node:fs';
import path from 'node:path';
import { table } from './format.mjs';
import { alive, qaRows, qaStatus } from './qa.mjs';
import { permitFile, readPlan, sendPlan } from './qa-kirim.mjs';
import { heldByOther, holder, inUse, release, take } from './qa-pakai.mjs';
import { serverUp, startServer, stopServer } from './qa-server.mjs';

// Jalankan satu perintah qa. die menghentikan proses dengan pesan galat.
export async function qaCli(root, cfg, args, die) {
  const known = [...new Set([...(cfg.services.length ? cfg.services : ['root']), ...Object.keys(cfg.qa.services)])];
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  if (['pakai', 'lepas'].includes(args[0])) {
    const [verb, name, purpose] = args;
    if (![...known, 'chrome'].includes(name) || (verb === 'pakai' && !purpose)) die('pakai: harness.mjs qa pakai chrome|<service> "<keperluan>" | qa lepas chrome|<service>');
    if (verb === 'pakai' && !session) die('tanda hanya bisa dibuat dari sesi Claude. Terminalmu tidak dihalangi tanda apa pun.');
    const up = await serverUp(root, name, cfg.qa.services[name]?.url);
    const reason = verb === 'pakai' ? take(root, name, session, { purpose, minutes: 120, up }) : release(root, name, session, { up, force: args.includes('--paksa') });
    if (reason) die(reason);
    console.log(`${name}: ${verb === 'pakai' ? `ditandai sedang dipakai ${up ? 'selama servernya hidup' : 'selama 2 jam'}` : 'dilepas'}`);
    return;
  }
  if (['start', 'stop'].includes(args[0])) {
    const names = args.length > 1 ? args.slice(1) : Object.keys(cfg.qa.services).filter((s) => cfg.qa.services[s].start);
    if (!names.length || names.some((s) => !known.includes(s))) die('pakai: harness.mjs qa start|stop [<service> ...] (perintahnya di qa.services.<svc>.start)');
    const run = async (s) => {
      const starting = args[0] === 'start';
      const up = await serverUp(root, s, cfg.qa.services[s]?.url);
      const marked = holder(root, s, up);
      // Sepuluh menit menutup masa bersiap. Sesudahnya tanda berlaku selama servernya hidup.
      const reason = starting ? take(root, s, session, { minutes: 10, up }) : heldByOther(root, s, session, up);
      if (reason && starting && await alive(cfg.qa.services[s]?.url)) return { ok: true, text: `sudah menjawab, boleh dipakai menguji tetapi jangan dimatikan. ${inUse(root, s, up).join('')}` };
      if (reason) return { ok: false, text: reason };
      const result = starting ? await startServer(root, s, cfg.qa.services[s], 100000) : await stopServer(root, s, cfg.qa.services[s]);
      // Start yang gagal hanya menghapus tanda buatannya sendiri.
      if (starting ? !result.ok && !result.starting && !marked : result.ok) release(root, s, session);
      return result;
    };
    const results = await Promise.all(names.map(async (s) => [s, await run(s)]));
    for (const [s, r] of results) console.log(`${s}: ${r.text}`);
    if (results.some(([, r]) => !r.ok)) process.exitCode = 1;
    return;
  }
  if (args[0] === 'kirim') {
    const file = path.resolve(args[1] ?? '');
    let plan; try { plan = readPlan(file); } catch (e) { die(e.message); }
    try { fs.unlinkSync(permitFile(root, plan.hash)); } catch { die('qa kirim dijalankan soren-qa setelah alamatnya diperiksa guard. Agent lain memakai curl, atau meminta soren-qa menguji.'); }
    const rows = await sendPlan(root, cfg, plan);
    const proof = file.replace(/(?:\.json)?$/, '.hasil.json');
    fs.writeFileSync(proof, JSON.stringify(rows, null, 1));
    const brief = (v) => (typeof v === 'string' ? v : JSON.stringify(v)).replace(/[\s|]+/g, ' ').slice(0, 160);
    console.log(table(['nama', 'permintaan', 'ke', 'status', 'ms', 'isi'], rows.map((r) => [r.nama, r.permintaan, r.ke, r.status, r.ms, brief(r.simpan ?? r.isi)])));
    console.log(`\nBukti lengkap: ${proof}`);
    return;
  }
  const svc = args[0];
  if (args.length > 1 || (svc && !known.includes(svc))) die('pakai: harness.mjs qa [<service terdaftar>] | qa start|stop [<service> ...] | qa pakai|lepas chrome|<service>');
  const rows = await qaStatus(root, cfg, svc ? [svc] : known);
  console.log(table(['service', 'alamat', 'server', 'uji tulis', 'nyala', 'user uji', 'permintaan di koleksi'], qaRows(rows)));
  const used = [...rows.flatMap((r) => inUse(root, r.svc, r.alive)), ...inUse(root, 'chrome')];
  if (used.length) console.log(`\n${used.join('\n')}`);
  if (rows.some((r) => !r.url)) console.log('\nAtur alamat: qa.services.<svc> di harness.config.json. "write": true hanya bila databasenya lokal.');
}
