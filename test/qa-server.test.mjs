import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { startServer } from '../kernel/.claude/hooks/qa-server.mjs';
import { hook, hx, jr, project, wr } from './helpers.mjs';

test('T-14: qa start menunggu siap, qa stop hanya mematikan yang dinyalakan harness', async (t) => {
  const root = project({ v1: true });
  const probe = http.createServer();
  await new Promise((done) => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  const config = jr(root, 'harness.config.json');
  const save = (svc) => wr(root, 'harness.config.json', JSON.stringify({ ...config, qa: { services: { api: svc } } }));
  const url = `http://127.0.0.1:${port}`;
  wr(root, 'layanan.mjs', `import http from 'node:http'; http.createServer((_, r) => r.end()).listen(${port}, '127.0.0.1');`);
  save({ url, start: 'node layanan.mjs' });
  t.after(() => hx(root, 'qa', 'stop', 'api'));
  const alive = () => fetch(url).then(() => true, () => false);
  assert.match(hx(root, 'qa', 'start').stdout, /api: hidup/);
  assert.equal(await alive(), true);
  assert.match(hx(root, 'qa', 'start', 'api').stdout, /sudah hidup/);
  assert.match(hx(root, 'qa', 'stop').stdout, /api: dimatikan/);
  for (let i = 0; i < 30 && await alive(); i++) await new Promise((done) => { setTimeout(done, 100); });
  assert.equal(await alive(), false);
  assert.match(hx(root, 'qa', 'stop').stdout, /tidak dinyalakan oleh harness/);
  // Nomor proses yang sudah dipakai program lain tidak boleh dimatikan.
  const other = spawn('node', ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' });
  t.after(() => other.kill());
  wr(root, '.claude/state/qa-server-api.json', JSON.stringify({ pid: other.pid, started: 'lain' }));
  assert.match(hx(root, 'qa', 'stop', 'api').stdout, /sudah selesai/);
  assert.equal(other.exitCode, null);
  process.kill(other.pid, 0);
  if (process.platform !== 'win32') {
    wr(root, 'bandel.mjs', `process.on('SIGTERM', () => {}); import http from 'node:http'; http.createServer((_, r) => r.end()).listen(${port}, '127.0.0.1');`);
    // Tanpa exec, shell induk berhenti lebih dulu daripada servernya.
    for (const start of ['exec node bandel.mjs', 'cd . && node bandel.mjs; true']) {
      save({ url, start });
      assert.match(hx(root, 'qa', 'start').stdout, /api: hidup/);
      const { pid } = jr(root, '.claude/state/qa-server-api.json');
      assert.match(hx(root, 'qa', 'stop').stdout, /masih hidup/);
      process.kill(-pid, 'SIGKILL');
      for (let i = 0; i < 30 && await alive(); i++) await new Promise((done) => { setTimeout(done, 100); });
    }
  }
  save({ url, start: 'node tidak-ada.mjs' });
  const gagal = hx(root, 'qa', 'start');
  assert.equal(gagal.status, 1);
  assert.match(gagal.stdout, /berhenti sebelum siap/);
  save({ url });
  assert.match(hx(root, 'qa', 'start', 'api').stdout, /belum didaftarkan/);
});

test('T-15: satu sesi memakai Chrome atau server pada satu waktu', async (t) => {
  const root = project({ v1: true });
  const port = await new Promise((done) => { const p = http.createServer().listen(0, '127.0.0.1', () => { const n = p.address().port; p.close(() => done(n)); }); });
  wr(root, 'layanan.mjs', `import http from 'node:http'; http.createServer((_, r) => r.end()).listen(${port}, '127.0.0.1');`);
  wr(root, 'harness.config.json', JSON.stringify({ ...jr(root, 'harness.config.json'), qa: { services: { api: { url: `http://127.0.0.1:${port}`, start: 'node layanan.mjs' } } } }));
  const as = (session, ...args) => {
    const r = spawnSync('node', [path.join(root, '.claude/hooks/harness.mjs'), 'qa', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_SESSION_ID: session } });
    return r.stdout + r.stderr;
  };
  t.after(() => as('', 'stop', 'api'));
  const look = (session_id) => hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', session_id, agent_type: 'soren-qa', tool_name: 'mcp__claude-in-chrome__read_page', tool_input: { tabId: 1 } });
  assert.match(as('sesi-a', 'pakai', 'chrome'), /<keperluan>/);
  assert.match(as('sesi-a', 'pakai', '../x', 'uji'), /<keperluan>/);
  assert.match(as('sesi-a', 'pakai', 'chrome', 'uji login'), /ditandai/);
  assert.match(as('sesi-a', 'pakai', 'chrome', 'uji login'), /ditandai/);
  assert.match(as('sesi-b', 'pakai', 'chrome', 'uji lain'), /sesi sesi-a untuk "uji login"/);
  assert.match(as('sesi-b'), /chrome sedang dipakai/);
  assert.equal(look('sesi-a').status, 0);
  assert.match(look('sesi-b').stderr, /uji login/);
  assert.match(as('sesi-b', 'lepas', 'chrome'), /sedang dipakai/);
  assert.match(as('sesi-b', 'lepas', 'chrome', '--paksa'), /dilepas/);
  assert.equal(look('sesi-b').status, 0);
  // Sesi yang mati tanpa melepas tidak mengunci selamanya.
  wr(root, '.claude/state/pakai-chrome.json', JSON.stringify({ session: 'sesi-a', purpose: 'lama', until: Date.now() - 1 }));
  assert.match(as('sesi-b', 'pakai', 'chrome', 'uji'), /ditandai/);
  // Dua sesi yang berebut tanda kedaluwarsa: tepat satu yang menang.
  const pakai = path.join(root, '.claude/hooks/qa-pakai.mjs');
  const race = `import { take } from ${JSON.stringify(pathToFileURL(pakai).href)}; const [root, id, at] = process.argv.slice(1); while (Date.now() < at); console.log(take(root, 'chrome', id, { purpose: 'uji', minutes: 1 }) ? 'kalah' : 'menang');`;
  for (let i = 0; i < 5; i++) {
    wr(root, '.claude/state/pakai-chrome.json', JSON.stringify({ session: 'lama', purpose: 'lama', until: 1 }));
    const at = String(Date.now() + 400);
    const results = await Promise.all(['r1', 'r2'].map((id) => new Promise((done) => {
      const p = spawn('node', ['--input-type=module', '-e', race, root, id, at]); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.on('close', () => done(out.trim()));
    })));
    assert.deepEqual(results.sort(), ['kalah', 'menang']);
  }
  assert.match(as('', 'pakai', 'chrome', 'uji'), /hanya bisa dibuat dari sesi Claude/);
  // start yang gagal tidak menghapus tanda yang sudah ada.
  wr(root, 'harness.config.json', JSON.stringify({ ...jr(root, 'harness.config.json'), services: ['api', 'tanpa'] }));
  as('sesi-a', 'pakai', 'tanpa', 'uji manual');
  assert.match(as('sesi-a', 'start', 'tanpa'), /belum didaftarkan/);
  assert.match(as('', 'tanpa'), /uji manual/);
  assert.match(as('sesi-a', 'start', 'api'), /api: hidup/);
  assert.match(as('sesi-b', 'stop', 'api'), /sedang dipakai/);
  // Lewat waktu, tanda tetap berlaku selama servernya hidup.
  const expire = () => wr(root, '.claude/state/pakai-api.json', JSON.stringify({ ...jr(root, '.claude/state/pakai-api.json'), until: 1 }));
  expire();
  assert.match(as('sesi-b', 'start', 'api'), /boleh dipakai menguji.*sesi sesi-a/);
  assert.doesNotMatch(as('sesi-b', 'start', 'api'), /Tunggu/);
  assert.match(as('sesi-a', 'pakai', 'api', 'uji login'), /selama servernya hidup/);
  expire();
  for (const verb of ['stop', 'lepas']) assert.match(as('sesi-b', verb, 'api'), /selama servernya hidup/);
  assert.match(as('sesi-b', 'api'), /selama servernya hidup/);
  // Server mati: masa bersiap masih melindungi tanda, sesudahnya sesi lain boleh mulai.
  const { pid } = jr(root, '.claude/state/qa-server-api.json');
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']); else process.kill(-pid);
  for (let i = 0; i < 40 && await fetch(`http://127.0.0.1:${port}`).then(() => true, () => false); i++) await new Promise((done) => { setTimeout(done, 100); });
  wr(root, '.claude/state/pakai-api.json', JSON.stringify({ session: 'sesi-a', purpose: 'server lokal', until: Date.now() + 60000 }));
  assert.match(as('sesi-b', 'start', 'api'), /sedang dipakai/);
  expire();
  assert.match(as('sesi-b', 'start', 'api'), /api: hidup/);
  assert.match(as('sesi-b', 'stop', 'api'), /dimatikan/);
  assert.match(as('sesi-b', 'stop', 'api'), /tidak dinyalakan/);
  // Server sesi lain yang belum menjawab tidak disebut hidup.
  wr(root, '.claude/state/pakai-api.json', JSON.stringify({ session: 'sesi-a', purpose: 'server lokal', until: Date.now() + 60000 }));
  assert.doesNotMatch(as('sesi-b', 'start', 'api'), /boleh dipakai/);
  as('sesi-a', 'lepas', 'api');
  const slow = await startServer(root, 'api', { url: `http://127.0.0.1:${port}`, start: 'node -e "setTimeout(() => {}, 20000)"' }, 1500);
  assert.equal(slow.starting, true);
});

test('T-15: dua sesi menyalakan service bersamaan tanpa kehilangan catatan server', async (t) => {
  const root = project({ v1: true });
  const free = () => new Promise((done) => { const p = http.createServer().listen(0, '127.0.0.1', () => { const { port } = p.address(); p.close(() => done(port)); }); });
  const ports = [await free(), await free()];
  wr(root, 'layanan.mjs', "import http from 'node:http'; http.createServer((_, r) => r.end()).listen(+process.argv[2], '127.0.0.1');");
  const entry = (port) => ({ url: `http://127.0.0.1:${port}`, start: `node layanan.mjs ${port}` });
  wr(root, 'harness.config.json', JSON.stringify({ ...jr(root, 'harness.config.json'), qa: { services: { api: entry(ports[0]), web: entry(ports[1]) } } }));
  const run = (session, ...args) => new Promise((done) => {
    let text = '';
    const child = spawn('node', [path.join(root, '.claude/hooks/harness.mjs'), 'qa', ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_SESSION_ID: session } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { text += d; });
    child.on('close', () => done(text));
  });
  t.after(() => run('', 'stop', 'api', 'web'));
  for (let i = 0; i < 4; i++) {
    for (const text of await Promise.all([run('a', 'start', 'api'), run('b', 'start', 'web')])) assert.match(text, /: hidup/);
    for (const text of await Promise.all([run('a', 'stop', 'api'), run('b', 'stop', 'web')])) assert.match(text, /: dimatikan/);
  }
  // Kunci yang dilepas sebentar kemudian ditunggu, bukan langsung ditolak.
  const lock = path.join(root, '.claude/state/pakai-api.json.lock');
  fs.mkdirSync(lock);
  setTimeout(() => fs.rmdirSync(lock), 600);
  assert.match(await run('a', 'pakai', 'api', 'uji'), /ditandai/);
  // Kunci server yang ditinggal proses mati diambil alih, lalu servernya benar-benar dinyalakan.
  const abandoned = path.join(root, '.claude/state/pakai-server-api.json.lock');
  fs.mkdirSync(abandoned);
  fs.utimesSync(abandoned, new Date(), new Date(Date.now() - 8000));
  assert.match(await run('a', 'start', 'api'), /api: hidup/);
  assert.match(await run('a', 'stop', 'api'), /dimatikan/);
  // Service yang sama dari dua proses hanya menyalakan satu server.
  const twice = await Promise.all([run('a', 'start', 'api'), run('a', 'start', 'api')]);
  for (const text of twice) assert.match(text, /hidup/);
  assert.match(await run('a', 'stop', 'api'), /dimatikan/);
  // Server yang dinyalakan 2.16.0 tetap dikenali setelah update.
  await run('a', 'start', 'api');
  const own = '.claude/state/qa-server-api.json';
  wr(root, '.claude/state/qa-servers.json', JSON.stringify({ api: jr(root, own) }));
  fs.unlinkSync(path.join(root, own));
  assert.match(await run('a', 'stop', 'api'), /dimatikan/);
  assert.match(await run('a', 'stop', 'api'), /tidak dinyalakan oleh harness/);
});
