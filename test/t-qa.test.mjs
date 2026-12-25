import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer } from '../kernel/.claude/hooks/qa-server.mjs';
import { hook, hx, jr, project, wr } from './helpers.mjs';
import { qaBrowserReason, qaShellReason, qaWriteReason } from '../kernel/.claude/hooks/guard-qa.mjs';
import { EXAMPLE } from '../kernel/.claude/hooks/qa-script.mjs';
import { mentioned, webUrl } from '../kernel/.claude/hooks/qa-scope.mjs';

const cfg = { qa: { services: {
  api: { url: 'http://localhost:8000', write: true }, web: { url: 'http://localhost:5173' }, staging: { url: 'https://staging.test', write: true },
} } };
const typed = (content, extra = {}) => ({ type: 'user', promptSource: 'typed', message: { content }, ...extra });
function session(...rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-scope-'));
  const file = path.join(root, 'sesi.jsonl');
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n'));
  return { root, payload: { session_id: 's1', transcript_path: file } };
}
const s = session(typed('cek www.situs.test ya, desktop dan ponsel'));
const LAMPIRAN = 'docs/topics/2026-01-01/a/lampiran';
const send = (where, requests, file = `${LAMPIRAN}/uji.json`) => {
  const target = path.join(where.root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify({ permintaan: requests }));
  return qaShellReason(where.root, cfg, where.payload, `node .claude/hooks/harness.mjs qa kirim ${file}`);
};

test('T-14: shell QA hanya menerima perintah harness.mjs qa', () => {
  const here = s.root.replaceAll('\\', '/');
  const shell = (cmd, payload = s.payload) => qaShellReason(s.root, cfg, payload, cmd);
  for (const cmd of ['node .claude/hooks/harness.mjs qa', 'node .claude/hooks/harness.mjs qa api', `node "${here}/.claude/hooks/harness.mjs" qa web`]) assert.equal(shell(cmd), null, cmd);
  for (const cmd of ['curl http://localhost:8000', 'git diff', 'cat a', 'echo a > b', 'node -e "fetch(1)"', 'node /tmp/.claude/hooks/harness.mjs qa', 'node .claude/hooks/harness.mjs review api --clean',
    'node .claude/hooks/harness.mjs qa start', 'node .claude/hooks/harness.mjs qa stop api', 'node .claude/hooks/harness.mjs qa api; rm a', 'node .claude/hooks/harness.mjs qa\nrm a', 'node .claude/hooks/harness.mjs qa st\\art',
    'node .claude/hooks/harness.mjs qa "$x"', 'node .claude/hooks/harness.mjs qa $(rm a)', 'node .claude/hooks/harness.mjs qa > a.js', 'X=1 node .claude/hooks/harness.mjs qa', '']) assert.match(shell(cmd) ?? 'diizinkan', /shell QA hanya untuk/, cmd);
  assert.match(shell('node .claude/hooks/harness.mjs qa', { ...s.payload, cwd: os.tmpdir() }) ?? 'diizinkan', /shell QA hanya untuk/);
  assert.equal(qaShellReason('/data/A~1', cfg, { ...s.payload, cwd: '/data/A~1' }, 'node /data/A~1/.claude/hooks/harness.mjs qa'), null);
  assert.match(shell('node ~/.claude/hooks/harness.mjs qa'), /shell QA hanya untuk/);
  assert.match(shell('node .claude/hooks/harness.mjs qa kirim'), /sebutkan berkas/);
  assert.match(shell(`node .claude/hooks/harness.mjs qa kirim ${LAMPIRAN}/tidak-ada.json`), /tidak terbaca/);
  assert.match(send(s, [{ url: 'http://localhost:8000' }], 'source-code/uji.json'), /lampiran/);
});

test('T-14: qa kirim memeriksa tiap alamat dan izin tulis sebelum dikirim', () => {
  for (const r of [{ url: 'http://localhost:5173/a?x={{id}}' }, { url: 'http://127.0.0.1:8000/a', json: { a: 1 } }, { url: 'https://situs.test/menu', metode: 'HEAD' }, { url: 'https://staging.test/a', metode: 'delete' },
    { url: 'http://localhost:8000/a', form: { a: 1 }, ulang: 20, serentak: true }]) assert.equal(send(s, [r]), null, JSON.stringify(r));
  for (const url of ['https://contoh.test/api', 'http://localhost.contoh.test']) assert.match(send(s, [{ url: 'http://localhost:8000' }, { url }]), /belum disebut user/);
  assert.match(send(s, Array.from({ length: 6 }, () => ({ url: 'https://situs.test/a' }))), /uji tulis belum diizinkan/);
  for (const url of ['contoh.test', 'http://localhost\\@contoh.test/', 'http://localhost:8000@contoh.test/', 'http://{{host}}/', 'http:contoh.test', 'file:///etc/hosts', '', null]) assert.match(send(s, [{ url }]), /URL lengkap/, String(url));
  for (const r of [{ metode: 'POST' }, { json: {} }, { form: { a: 1 } }, { teks: 'a' }, { header: { 'X-HTTP-Method-Override': 'DELETE' } }, { ulang: 6 }, { serentak: true }]) {
    for (const url of ['http://localhost:5173/api', 'https://situs.test/api']) assert.match(send(s, [{ url, ...r }]) ?? 'diizinkan', /uji tulis belum diizinkan/, JSON.stringify(r));
  }
  for (const [r, why] of [[{ metod: 'GET' }, /tidak dikenal/], [{ json: {}, form: {} }, /satu isi/], [{ json: {}, metode: 'GET' }, /satu isi/], [{ ulang: 101 }, /maksimal 100/], [{ ulang: 0 }, /bilangan bulat/], [{ header: { a: {} } }, /objek berisi teks/]]) assert.match(send(s, [{ url: 'http://localhost:8000', ...r }]), why);
});

test('T-14: URL yang disebut user tetap dinamis', () => {
  for (const url of ['https://produksi.test', 'https://staging.produksi.test:8443/masuk', 'http://192.168.1.20:3000', 'http://dev.internal']) {
    const c = session(typed(`tolong cek ${url} ya`));
    assert.equal(send(c, [{ url: `${url}/a` }]), null, url);
    assert.match(send(c, [{ url: 'https://lain.test' }]), /belum disebut/);
  }
});

test('T-14: qa kirim mengirim, menyimpan nilai, dan menyamarkan rahasia di bukti', async (t) => {
  const root = project({ v1: true });
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      seen.push({ url: req.url, method: req.method, cookie: req.headers.cookie, auth: req.headers.authorization, body });
      if (req.url === '/pindah') { res.writeHead(302, { location: 'http://contoh.test/' }); return res.end(); }
      if (req.url === '/keluar') { res.setHeader('set-cookie', 'sesi=deleted; Max-Age=0'); return res.end('{}'); }
      res.setHeader('set-cookie', 'sesi=cookie-rahasia-1; HttpOnly');
      if (req.url === '/php') return res.end(`{"nomor":1234567890,"token":987654321,"kunci":"token\\/rahasia-2","tokens":{"refresh":"segar-rahasia-3"},"token_count":5,"session":{"judul":"Kelas A"},"errors":{"password":["wajib diisi"]},"error":{"access_token":"rahasia-4","config":{"headers":{"Authorization":"rahasia-5"}}},"user_session":{"id":"rahasia-6"},"gema":${JSON.stringify(`Bearer ${req.headers['x-sandi']}`)}}`);
      res.end(JSON.stringify({ data: { token: 'token-rahasia-1', id: 'a/b' }, gema: body }));
    });
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  wr(root, 'harness.config.json', JSON.stringify({ ...jr(root, 'harness.config.json'), qa: { services: { api: { url, write: true, login_ref: 'uji-login.txt' } } } }));
  wr(root, 'uji-login.txt', 'sandi"uji-1\n');
  const file = `${LAMPIRAN}/api.json`;
  wr(root, file, JSON.stringify({ permintaan: [
    { nama: 'masuk', url: `${url}/masuk`, json: { sandi: '{{login_ref}}' }, simpan: { token: 'data.token', id: 'data.id', kosong: 'data.x' } },
    { nama: 'baca', url: `${url}/a/{{id}}`, header: { Authorization: 'Bearer {{token}}' } },
    { nama: 'pindah', url: `${url}/pindah` },
    { nama: 'ganda', url: `${url}/pesan`, json: { a: 1 }, ulang: 3, serentak: true },
    { nama: 'php', url: `${url}/php`, header: { 'x-sandi': '{{login_ref}}' }, simpan: { kunci: 'kunci', nomor: 'nomor' } },
    { nama: 'keluar', url: `${url}/keluar` },
    { nama: 'setelah keluar', url: `${url}/a` },
    { nama: 'belum ada', url: `${url}/{{hilang}}` },
  ] }));
  const command = `node .claude/hooks/harness.mjs qa kirim ${file}`;
  wr(root, 'source-code/.gitkeep', '');
  const run = (cwd = root) => new Promise((done) => {
    let text = '';
    const child = spawn('node', [path.join(root, '.claude/hooks/harness.mjs'), 'qa', 'kirim', path.join(root, file)], { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { text += d; });
    child.on('close', (code) => done({ code, text }));
  });
  assert.notEqual((await run()).code, 0, 'tanpa izin guard ditolak');
  assert.equal(seen.length, 0);
  const allow = () => hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', agent_type: 'soren-qa', session_id: 's', tool_name: 'Bash', tool_input: { command } }).status;
  assert.equal(allow(), 0);
  const { code, text } = await run(path.join(root, 'source-code'));
  assert.equal(code, 0, text);
  const rows = jr(root, `${LAMPIRAN}/api.hasil.json`);
  assert.deepEqual(rows.map((r) => r.status), [200, 200, 302, 200, 200, 200, 200, 200, 200, 'galat']);
  assert.equal(JSON.parse(seen[0].body).sandi, 'sandi"uji-1');
  assert.deepEqual([seen[1].url, seen[1].auth, seen[1].cookie], ['/a/a%2Fb', 'Bearer token-rahasia-1', 'sesi=cookie-rahasia-1']);
  assert.deepEqual([rows[6].isi.token_count, rows[6].isi.session.judul, rows[6].isi.errors.password[0]], [5, 'Kelas A', 'wajib diisi']);
  assert.match(rows[0].simpan, /kosong tidak ditemukan/);
  assert.deepEqual([seen[7].cookie, seen[8].cookie], ['sesi=cookie-rahasia-1', undefined]);
  assert.match(rows[9].isi, /hilang.*belum tersimpan/);
  for (const secret of ['uji-1', 'token-rahasia-1', 'cookie-rahasia-1', 'rahasia-2', 'rahasia-3', 'rahasia-4', 'rahasia-5', 'rahasia-6', '1234567890', '987654321']) assert.ok(!text.includes(secret) && !JSON.stringify(rows).includes(secret), secret);
  assert.notEqual((await run()).code, 0, 'izin hanya sekali pakai');
  assert.equal(allow(), 0);
  wr(root, file, JSON.stringify({ permintaan: [{ url: 'https://contoh.test' }] }));
  assert.notEqual((await run()).code, 0, 'berkas yang berubah tidak ikut diizinkan');
});

test('T-14: token user uji hanya dari daftar service, dan tidak bocor ke bukti', async (t) => {
  const root = project({ v1: true });
  const home = path.join(root, 'rumah');
  const seen = [];
  const server = http.createServer((req, res) => {
    const { authorization = '', cookie = '' } = req.headers;
    seen.push({ authorization, cookie });
    if (authorization.endsWith('nilai-a-panjang')) res.setHeader('set-cookie', 'laravel=sesi-milik-a');
    res.end(JSON.stringify({ gema: `${authorization.replace(/^Bearer /, '')} ${cookie.replace(/^\w+=/, '').replaceAll('"', '')}` }));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  wr(home, '.secrets/stg_a', 'nilai-a-panjang\r\n');
  wr(home, '.secrets/tim/stg_b', 'Bearer nilai-b-panjang\n');
  wr(home, '.secrets/stg_c', 'sesi=nilai-c-panjang%3D\n');
  wr(home, '.secrets/prod', 'nilai-prod-panjang\n');
  const config = jr(root, 'harness.config.json');
  const save = (tokens) => wr(root, 'harness.config.json', JSON.stringify({ ...config, qa: { services: { api: { url, tokens } } } }));
  const run = (...args) => new Promise((done) => {
    let text = '';
    const child = spawn('node', [path.join(root, '.claude/hooks/harness.mjs'), 'qa', ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: home, USERPROFILE: home } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { text += d; });
    child.on('close', () => done(text));
  });
  const file = `${LAMPIRAN}/token.json`;
  const command = `node .claude/hooks/harness.mjs qa kirim ${file}`;
  const kirim = async (permintaan) => {
    wr(root, file, JSON.stringify({ permintaan }));
    assert.equal(hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', agent_type: 'soren-qa', session_id: 's', tool_name: 'Bash', tool_input: { command } }).status, 0);
    const text = await run('kirim', file);
    return { text, rows: jr(root, `${LAMPIRAN}/token.hasil.json`) };
  };
  const as = (name, header = 'Authorization', before = 'Bearer ') => ({ url: `${url}/${name}`, header: { [header]: `${before}{{rahasia:${name}}}` } });
  save({ 'user-a': 'stg_a', 'user-b': 'tim/stg_b', 'user-c': 'stg_c', baru: 'stg_d' });
  const { text, rows } = await kirim([as('user-a'), as('user-b'), as('user-b', 'Authorization', ''), as('user-c', 'Cookie', ''), as('prod'), as('constructor'), as('baru')]);
  assert.deepEqual(seen.map((r) => r.authorization || r.cookie), ['Bearer nilai-a-panjang', 'Bearer nilai-b-panjang', 'Bearer nilai-b-panjang', 'sesi=nilai-c-panjang%3D']);
  for (const i of [4, 5]) assert.match(rows[i].isi, /tidak terdaftar.*user-a, user-b, user-c, baru/);
  assert.match(rows[6].isi, /~\/\.secrets\/stg_d tidak terbaca/);
  assert.doesNotMatch(text + JSON.stringify(rows), /nilai-/);
  const status = await run('api');
  assert.match(status, /user-a \(stg_a\), user-b \(tim\/stg_b\), user-c \(stg_c\), baru \(stg_d, belum ada\)/);
  assert.doesNotMatch(status, /nilai-/);
  // Sesi user-a hanya dibawa permintaan user-a.
  seen.length = 0;
  await kirim([as('user-a'), as('user-b'), { url }, as('user-a')]);
  assert.deepEqual(seen.map((r) => r.cookie), ['', '', '', 'laravel=sesi-milik-a']);
  wr(home, '.secrets/stg_c', 'Authorization: Bearer nilai-c-panjang\n');
  assert.match((await kirim([as('user-c')])).rows[0].isi, /baris header utuh/);
  // Nilai cookie yang pendek atau berkutip juga disamarkan.
  wr(home, '.secrets/stg_c', 'sesi="k0ki"; tema="gelap9"\n');
  assert.doesNotMatch(JSON.stringify((await kirim([as('user-c', 'Cookie', '')])).rows), /k0ki|gelap9/);
  // Dua service di alamat yang sama: daftar salah satunya membatasi keduanya, apa pun urutannya.
  const both = (services) => wr(root, 'harness.config.json', JSON.stringify({ ...config, qa: { services } }));
  const api = { url, tokens: { 'user-a': 'stg_a' } };
  for (const services of [{ web: { url }, api }, { api, web: { url } }]) {
    both(services);
    const { rows: [a, prod] } = await kirim([as('user-a'), as('prod')]);
    assert.equal(a.status, 200);
    assert.match(prod.isi, /tidak terdaftar/);
  }
  both({ web: { url, tokens: { 'user-a': 'prod' } }, api });
  assert.match((await kirim([as('user-a')])).rows[0].isi, /berkas berbeda/);
  // Tanpa daftar, cara lama dengan nama berkas tetap berlaku.
  save(undefined);
  assert.equal((await kirim([as('prod')])).rows[0].status, 200);
  for (const tokens of [{ a: '../luar' }, { a: '/etc/x' }, { a: 'x/../../y' }, { a: 'C:\\x' }, { a: '' }, { 'a b': 'x' }, ['x']]) {
    save(tokens);
    assert.match(await run(), /qa\.services/, JSON.stringify(tokens));
  }
});

test('guard: hanya alat yang dijaga yang dicegat, dan process.env bukan berkas rahasia', () => {
  const { matcher } = jr(path.join(import.meta.dirname, '..'), 'kernel/.claude/settings.json').hooks.PreToolUse.find((h) => JSON.stringify(h).includes('guard.mjs'));
  // Claude Code juga mencocokkan nama lama: TaskStop dahulu KillShell atau KillBash.
  for (const name of ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'mcp__claude-in-chrome__navigate']) assert.match(name, new RegExp(matcher));
  for (const name of ['TaskStop', 'KillBash', 'BashOutput', 'TodoWrite', 'mcp__lain__Write']) assert.doesNotMatch(name, new RegExp(matcher));
  const root = project({ v1: true });
  const bash = (command) => hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }).status;
  for (const cmd of ['git grep -E "process\\.env\\.[A-Z_]+" main -- src', 'grep -rn "import\\.meta\\.env" src', 'grep -rn process.env src', 'grep -rn "os\\.environ" src', 'grep -rn "Deno\\.env" src', 'grep -rnE "\\bprocess\\.env\\b" src']) assert.equal(bash(cmd), 0, cmd);
  for (const cmd of ['cat .env', 'grep process\\.env .env', 'cat process.env/../.env', 'grep -r KEY src/.env.local', 'grep KEY "src\\.env"', 'cat .envrc', 'grep KEY "src\\os\\.env"']) assert.equal(bash(cmd), 2, cmd);
});

test('T-14: hanya pesan user sendiri yang membuka alamat', () => {
  const long = '<pasted_content id="1">' + 'log '.repeat(100) + 'https://situs.test</pasted_content> tolong ringkas';
  const cases = [
    [typed('cek https://situs.test/menu.'), true],
    [typed([{ type: 'text', text: 'ini SITUS.test' }]), true],
    [typed('<pasted_content id="1">https://situs.test</pasted_content>'), true],
    [typed('cek situs.test', { promptSource: 'sdk', origin: { kind: 'human' } }), true],
    [typed('cek situs.test', { origin: { kind: 'peer' } }), false],
    [typed('cek situs.test', { promptSource: undefined }), false],
    [typed('cek situs.test', { isSidechain: true }), false],
    [typed([{ type: 'tool_result', content: 'https://situs.test' }]), false],
    [{ type: 'assistant', message: { content: [{ type: 'text', text: 'situs.test' }] } }, false],
    [typed(long), false],
    [typed('email a@situs.test'), false],
    [typed('baca situs.test.md'), false],
    ...['`https://situs.test`', '**https://situs.test**', '[https://situs.test]', 'https://b.test,https://situs.test', 'https://situs.test…', '[situs](https://situs.test)', 'URL=https://situs.test', 'staging/https://situs.test', '_https://situs.test._', '(http://www.situs.test:8080/a)'].map((text) => [typed(text), true]),
    [typed('cek https://lain.test/?next=https://situs.test'), false],
    [typed('cek https://situs.test@lain.test https://situs.test:80@lain.test https://situs.testé/ https://situs.test\\@lain.test'), false],
    [typed('cek https://lain.test/?next=situs.test'), false],
    [typed('cek https://lain.test/situs.test'), false],
    [typed('cek https://lain.test/#situs.test,situs.test'), false],
    [typed('cek situs.test.lain.test dan admin.situs.test dan situs.testing'), false],
  ];
  for (const [row, expected] of cases) {
    const c = session(row);
    assert.equal(mentioned(c.root, c.payload, webUrl('https://situs.test/x')), expected, JSON.stringify(row).slice(0, 160));
  }
  const files = session(typed('baca README.md di dev, lalu cek http://intranet dan https://catatan.md'));
  for (const [url, expected] of [['http://readme.md', false], ['http://dev', false], ['http://intranet', true], ['https://catatan.md', true]]) assert.equal(mentioned(files.root, files.payload, webUrl(url)), expected, url);
  assert.equal(mentioned(s.root, { session_id: 's2' }, webUrl('https://situs.test')), false);
});

test('T-14: browser QA hanya melihat di luar lokal, bukti hanya ke lampiran', () => {
  const run = (tool, input) => qaBrowserReason(s.root, cfg, s.payload, 'mcp__claude-in-chrome__' + tool, input);
  const fill = (tabId) => run('form_input', { tabId, ref: 'a', value: 'b' });
  assert.equal(run('navigate', { tabId: 1, url: 'http://127.0.0.1:8000/masuk' }), null);
  assert.equal(fill(1), null);
  for (const [tabId, url] of [[4, 'http://localhost:5173'], [5, 'http://localhost:3000']]) {
    assert.equal(run('navigate', { tabId, url }), null);
    assert.match(fill(tabId), /hanya dilihat/);
  }
  assert.equal(run('navigate', { tabId: 2, url: 'https://situs.test' }), null);
  assert.match(fill(2), /hanya dilihat/);
  for (const input of [{ action: 'type', text: 'x' }, { action: 'key', text: 'Enter' }]) assert.match(run('computer', { tabId: 2, ...input }), /hanya dilihat/);
  for (const input of [{ action: 'scroll' }, { action: 'screenshot' }, { action: 'key', text: 'Tab shift+Tab' }]) assert.equal(run('computer', { tabId: 2, ...input }), null);
  // Kembali ke alamat berizin di tab yang sama tidak memulihkan izin: "back" dapat membawanya ke situs luar lagi.
  assert.equal(run('navigate', { tabId: 2, url: 'http://localhost:8000' }), null);
  assert.match(fill(2), /tab baru/);
  assert.match(fill(99), /hanya dilihat/);
  assert.equal(run('navigate', { tabId: 3, url: 'https://staging.test' }), null);
  assert.equal(fill(3), null);
  assert.equal(run('navigate', { tabId: 1, url: 'back' }), null);
  for (const url of ['contoh.test', 'file:///etc/hosts', ['contoh.test']]) assert.match(run('navigate', { tabId: 1, url }), /URL lengkap/);
  assert.match(run('navigate', { tabId: 1, url: 'https://contoh.test' }), /belum disebut/);
  for (const text of ['fetch("/api")', 'location.href="https:"+"/"+"/contoh.test"', 'location.host = x', 'window.open("a")', 'new XMLHttpRequest()', 'import("a")', 'axios.post("https://contoh.test")', '$.post("a")',
    'document.body.innerHTML = "<img src=https://contoh.test>"', 'el.setAttribute("src", "a")', 'window["fetch"]("a")', '(1 ? fetch : 0)("a")', 'const f = fetch; f("a")', 'document.forms[0].submit()', '`${fetch("a")}`', 'document.defaultView.eval("a")', 'document.cookie', 'Object.values(window)[0]("a")', '[window].map((w) => w)', 'const l = window.location; l', ''])
    assert.match(run('javascript_tool', { tabId: 1, text }) ?? 'diizinkan', /qa kirim/, text);
  for (const text of ['for (location.href of ["https://contoh.test"]);', '[1].map((fetch) => 1); fetch("a")', '/"/; fetch("a")', '// ukur\rfetch("a")', 'location.href++', '[innerWidth]; fetch("a")', '[...document.querySelectorAll("input")].map((e) => [e.value])', '[innerWidth]\nfetch("a")', '[...document.querySelectorAll("a")].map((e) => [e.click()])'])
    assert.match(run('javascript_tool', { tabId: 1, text }) ?? 'diizinkan', /qa kirim/, text);
  const measures = [EXAMPLE, `JSON.stringify(${EXAMPLE});`, '[window.innerWidth, location.href]', '[innerWidth, document.documentElement.scrollWidth]', '[...document.querySelectorAll("img[alt=\'\']")].slice(0, 20).map((e) => [e.src, e.complete, e.getAttribute("aria-label")])'];
  for (const text of measures) for (const tabId of [1, 2]) assert.equal(run('javascript_tool', { tabId, text }), null, text);
  // Field tambahan tidak boleh melewati pemeriksaan tool aslinya.
  for (const extra of [{ url: 'https://situs.test' }, { actions: [] }]) {
    assert.match(run('javascript_tool', { tabId: 2, text: 'fetch("/x")', ...extra }) ?? 'diizinkan', /qa kirim/);
    assert.match(run('form_input', { tabId: 2, ref: 'a', value: 'b', ...extra }) ?? 'diizinkan', /hanya dilihat/);
    assert.match(run('computer', { tabId: 2, action: 'type', text: 'b', ...extra }) ?? 'diizinkan', /hanya dilihat/);
  }
  assert.match(run('browser_batch', { actions: [{ name: 'navigate', input: { tabId: 1, url: 'https://contoh.test' } }] }), /belum disebut/);
  assert.match(run('browser_batch', { actions: [{ name: 'form_input', input: { tabId: 2 } }] }), /hanya dilihat/);
  assert.equal(qaWriteReason('/r', 'docs/topics/2026-01-01/a/lampiran/b-qa.md'), null);
  assert.match(qaWriteReason('/tmp/r', '/tmp/r/source-code/a.js'), /lampiran/);
  for (const f of ['source-code/api/a.js', 'docs/topics/2026-01-01/a/plan.md', 'docs/topics/2026-01-01/a/lampiran/../plan.md']) assert.match(qaWriteReason('/r', f), /lampiran/);
});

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
  wr(root, '.claude/state/qa-servers.json', JSON.stringify({ api: { pid: other.pid, started: 'lain' } }));
  assert.match(hx(root, 'qa', 'stop', 'api').stdout, /sudah selesai/);
  assert.equal(other.exitCode, null);
  process.kill(other.pid, 0);
  if (process.platform !== 'win32') {
    wr(root, 'bandel.mjs', `process.on('SIGTERM', () => {}); import http from 'node:http'; http.createServer((_, r) => r.end()).listen(${port}, '127.0.0.1');`);
    // Tanpa exec, shell induk berhenti lebih dulu daripada servernya.
    for (const start of ['exec node bandel.mjs', 'cd . && node bandel.mjs; true']) {
      save({ url, start });
      assert.match(hx(root, 'qa', 'start').stdout, /api: hidup/);
      const { pid } = jr(root, '.claude/state/qa-servers.json').api;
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

test('T-14: guard terpasang membatasi soren-qa saja, dan qa menampilkan kesiapan', async (t) => {
  const root = project({ v1: true });
  const call = (agent_type, tool_name, tool_input) => hook(root, 'guard.mjs', { hook_event_name: 'PreToolUse', agent_type, tool_name, tool_input }).status;
  const nav = 'mcp__claude-in-chrome__navigate';
  assert.equal(call('soren-qa', nav, { url: 'https://contoh.test' }), 2);
  assert.equal(call('soren-qa', nav, { url: 'http://localhost:3000' }), 0);
  assert.equal(call(undefined, nav, { url: 'https://contoh.test' }), 0);
  assert.equal(call('soren-qa', 'Bash', { command: 'curl https://contoh.test' }), 2);
  assert.equal(call('nikola-be', 'Bash', { command: 'curl https://contoh.test' }), 0);
  assert.equal(call('soren-qa', 'Write', { file_path: 'source-code/api/a.js', content: '' }), 2);

  const server = http.createServer((_, res) => { res.statusCode = 404; res.end(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const config = jr(root, 'harness.config.json');
  const save = (services) => wr(root, 'harness.config.json', JSON.stringify({ ...config, qa: { services } }));
  save({ api: { url: `http://127.0.0.1:${server.address().port}`, write: true } });
  wr(root, 'docs/api/api/event/daftar.bru', 'x');
  wr(root, 'docs/api/api/environments/lokal.bru', 'x');
  // Proses terpisah tanpa memblokir server uji.
  const out = await new Promise((done) => {
    let text = '';
    const child = spawn('node', [path.join(root, '.claude/hooks/harness.mjs'), 'qa'], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
    child.stdout.on('data', (d) => { text += d; });
    child.on('close', () => done(text));
  });
  assert.match(out, /\| api \| http:\/\/127\.0\.0\.1:\d+ \| hidup \| boleh \| user \| — \| 1 \|/);
  assert.match(out, /\| web \| belum diatur \| — \| baca saja \| user \| — \| belum ada \|/);
  const lokal = 'http://localhost:1';
  save({ staging: { url: 'http://127.0.0.1:9', write: true } });
  assert.match(hx(root, 'qa', 'staging').stdout, /\| staging \| http:\/\/127\.0\.0\.1:9 \| mati \| boleh/);
  for (const entry of [{ url: 'contoh.test' }, { url: 'https://contoh.test', start: 'x' }, { url: 'https://contoh.test', accounts: ['a'] }, { url: lokal, login_ref: 'api/.env' }, { url: lokal, login_ref: 'api/kunci.pem' }, { url: lokal, login_ref: '~/.secrets/uji' }, { url: lokal, accounts: 'a' }]) {
    save({ api: entry });
    const bad = hx(root, 'qa');
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr + bad.stdout, /qa\.services/);
  }
  wr(root, 'harness.config.json', JSON.stringify({ ...config, qa: {} }));
  assert.equal(hx(root, 'qa').status, 0);
  wr(root, 'harness.config.json', JSON.stringify(config));
  wr(root, 'docs/topics/2026-01-01/a/topic.md', '# a');
  assert.equal(hx(root, 'metrics', 'a', 'review', 'uji-1', 'blockers', '--source', 'soren', '--evidence', 'lampiran/x-qa.md').status, 0);
  assert.equal(JSON.parse(hx(root, 'growth', '--json').stdout).current.review.soren.runs.blockers, 1);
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
  const { pid } = jr(root, '.claude/state/qa-servers.json').api;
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
