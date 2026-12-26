import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { readPlan, sendPlan } from '../kernel/.claude/hooks/qa-kirim.mjs';
import { hook, jr, project, wr } from './helpers.mjs';

const LAMPIRAN = 'docs/topics/2026-01-01/a/lampiran';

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

test('T-14: cookie dipisah per alamat dan per user, dan permintaan tanpa sesi tidak menyentuhnya', async (t) => {
  const root = project({ v1: true });
  const home = path.join(root, 'rumah');
  const seen = [];
  const listen = (name) => new Promise((done) => {
    const server = http.createServer((req, res) => {
      seen.push([name, req.url, req.headers.cookie ?? '-']);
      res.setHeader('set-cookie', `sesi=${name}-${seen.length}`);
      res.end(JSON.stringify({ gema: req.url }));
    }).listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`));
    t.after(() => server.close());
  });
  const [a, b] = await Promise.all([listen('a'), listen('b')]);
  wr(home, '.secrets/satu', 'nilai-satu-panjang\n');
  wr(home, '.secrets/dua', 'nilai-dua-panjang\n');
  const old = [process.env.HOME, process.env.USERPROFILE];
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  t.after(() => { ['HOME', 'USERPROFILE'].forEach((k, i) => { if (old[i] === undefined) delete process.env[k]; else process.env[k] = old[i]; }); });
  const cfg = { qa: { services: { a: { url: a, tokens: { satu: 'satu', dua: 'dua' } }, b: { url: b } } } };
  const kirim = async (permintaan) => {
    seen.length = 0;
    wr(root, 'kirim.json', JSON.stringify({ permintaan }));
    const rows = await sendPlan(root, cfg, readPlan(path.join(root, 'kirim.json')));
    return { rows, cookies: seen.map(([, , cookie]) => cookie) };
  };
  assert.deepEqual((await kirim([{ url: `${a}/masuk` }, { url: `${b}/x` }, { url: `${a}/y` }])).cookies, ['-', '-', 'sesi=a-1']);
  // Cookie kosong yang ditulis sendiri: tanpa sesi, dan jawabannya tidak mengganti sesi yang ada.
  assert.deepEqual((await kirim([{ url: `${a}/masuk` }, { url: a, header: { Cookie: '' } }, { url: a }])).cookies, ['-', '', 'sesi=a-1']);
  const ulang = await kirim([{ url: a, header: { Cookie: '' }, ulang: 2 }, { url: a, header: { cookie: 'x={{rahasia:satu}}' }, ulang: 2 }]);
  assert.deepEqual(ulang.cookies, ['', '', 'x=nilai-satu-panjang', 'x=nilai-satu-panjang']);
  // Token di URL menentukan user, sama seperti di header.
  const lewatUrl = await kirim([{ url: `${a}/?t={{rahasia:satu}}` }, { url: `${a}/?t={{rahasia:dua}}` }, { url: a }, { url: a, header: { Authorization: 'Bearer {{rahasia:satu}}' } }]);
  assert.deepEqual(lewatUrl.cookies, ['-', '-', '-', 'sesi=a-1']);
  assert.doesNotMatch(JSON.stringify(lewatUrl.rows), /nilai-/);
  for (const isi of ['Authorization:Bearer nilai-satu', 'Proxy-Authorization:Basic nilai-satu', 'Session-Id:nilai-satu', 'Client-Secret:nilai-satu', 'Authorization : nilai-satu', 'X-Api-Key:nilai-satu', 'cookie: sesi=nilai-satu', 'Foo: nilai-satu']) {
    wr(home, '.secrets/satu', isi);
    const { rows: [row] } = await kirim([{ url: a, header: { Authorization: '{{rahasia:satu}}' } }]);
    assert.match(String(row.isi), /baris header utuh/, isi);
    assert.doesNotMatch(row.isi, /nilai-satu/);
  }
  // Potongan yang terlalu pendek tidak merusak bukti.
  for (const isi of ['abcd:', 'a:1']) {
    wr(home, '.secrets/satu', isi);
    assert.deepEqual((await kirim([{ url: `${a}/v1`, header: { 'X-A': '{{rahasia:satu}}' } }])).rows[0].isi, { gema: '/v1' }, isi);
  }
  for (const isi of ['nilai-satu', 'Bearer nilai-satu', 'sesi=nilai-satu; b=c:d', '123:nilai-satu', 'Api-Key nilai-satu', 'Lain:nilai-satu']) {
    wr(home, '.secrets/satu', isi);
    const { rows: [row] } = await kirim([{ url: `${a}/nilai-satu`, header: { 'X-A': '{{rahasia:satu}}' } }]);
    assert.equal(row.status, 200, isi);
    assert.doesNotMatch(JSON.stringify(row.isi), /nilai-satu/, isi);
  }
  assert.doesNotMatch(JSON.stringify((await kirim([{ url: `${a}/nilai-satu`, header: { 'X-A': '{{rahasia:satu}}' } }])).rows[0].isi), /nilai-satu/);
});
