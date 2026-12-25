import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import test from 'node:test';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { hook, hx, jr, project, wr } from './helpers.mjs';
import { qaBrowserReason } from '../kernel/.claude/hooks/guard-qa.mjs';
import { qaShellReason, qaWriteReason } from '../kernel/.claude/hooks/qa-shell.mjs';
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
const here = s.root.replaceAll('\\', '/');
const shell = (cmd) => qaShellReason(s.root, cfg, s.payload, cmd);
const ok = (cmd) => assert.equal(shell(cmd), null, cmd);
const no = (cmd, why) => assert.match(shell(cmd) ?? 'diizinkan', why, cmd);

test('T-14: curl QA ke alamat lokal, terdaftar, atau disebut user', () => {
  ok('curl -sS -i http://localhost:8000/api/x');
  ok('curl -sS "http://127.0.0.1:5173/?redirect=https://evil.test"');
  ok('curl -sS -X POST http://localhost:8000/api/x -H "Authorization: Bearer $(cat ~/.secrets/uji)" --json \'{"next":"https://evil.test"}\' | head -5');
  ok('curl -sS -G http://localhost:5173/api -d q=1');
  ok('node .claude/hooks/harness.mjs qa api');
  for (const cmd of ['curl https://contoh.test/api', 'curl http://localhost:8000/a https://contoh.test', 'curl http://localhost.contoh.test']) no(cmd, /belum disebut user/);
  for (const cmd of ['curl "$BASE/api"', 'curl contoh.test', 'curl http://localhost:8000@contoh.test/', 'curl http://localhost:8000 evil.test', 'if true; then curl evil.test; fi']) no(cmd, /URL lengkap/);
  for (const flag of ['-sSL', '--location', '-x evil.test:80', '--proxy=http://evil.test', '--connect-to ::evil.test:80', '--resolve a:1:2', '-K c', '-O', '--next']) no(`curl ${flag} http://localhost:8000/`, /opsi curl/);
  for (const url of ["'http://localhost\\@evil.test/'", 'http://localhost:8000\\@evil.test', '"http://localhost$X/"', "'http:evil.test'", "'http://localhost:8000 evil.test'"]) no('curl ' + url, /URL lengkap/);
  for (const flag of ["-w '%output{a.js}x'", '-w @a', '-w "$x"']) no(`curl ${flag} http://localhost:8000`, /opsi curl/);
  // -G hanya memindahkan -d ke URL. Unggahan dan form tetap menulis.
  for (const flag of ['-G -T f', '-G -F a=1', '-T f -X GET']) no(`curl ${flag} http://localhost:5173`, /uji tulis belum diizinkan/);
  ok('curl -sS "http://127.0.0.1:8000/api/$id?x=${y}" -d a=1');
  ok('curl -sS --data-raw https://evil.test --json "{\\"a b\\": \\"https://evil.test\\"}" \\\n  http://localhost:8000/api');
  ok('for i in 1 2 3; do curl -sS -o /dev/null -w "%{http_code}\\n" http://localhost:8000/x 2>&1; done');
  ok('curl -sS -I https://situs.test/menu');
  for (const flag of ['-X POST', '-XDELETE', '-sX PATCH', '--request=PUT', '-d a=1', '-sd a=1', '--json {}', '-F f=@x']) {
    for (const url of ['http://localhost:5173/api', 'https://situs.test/api']) no('curl ' + flag + ' ' + url, /uji tulis belum diizinkan/);
    for (const url of ['http://localhost:8000/api', 'https://staging.test/api']) ok('curl ' + flag + ' ' + url);
  }
});

test('T-14: shell QA menerima perintah baca yang wajar', () => {
  for (const cmd of ['grep -rn "https://evil.test" docs | head -5', 'git -C source-code/api diff --stat', 'cd source-code/api && git log --oneline -3', 'tail -50 storage/logs/a.log',
    'curl -sS http://localhost:8000 > docs/topics/2026-01-01/a/lampiran/x.txt', 'curl -sS -c /tmp/jar http://localhost:8000', 'echo "a > b"',
    '# cek "login\ncurl -sS http://localhost:8000 # selesai', 'curl -sS http://localhost:8000 | sort | uniq -c', 'sed -n 1,5p a.js', "find docs -name '*.md'", 'curl --retry 3 http://localhost:8000',
    'curl http://localhost:8000/a & curl http://localhost:8000/b & wait', 'token="$(cat ~/.secrets/uji)"; curl -H "Authorization: Bearer $token" http://localhost:8000', 'if [ -f a ]; then echo ada; else echo "kode $?"; fi',
    'node .claude/hooks/harness.mjs qa', `cd source-code && node ${here}/.claude/hooks/harness.mjs qa api`, 'git branch --show-current', '[ "$code" = 200 ] && printf "%s\\n" ok']) ok(cmd);
});

test('T-14: shell QA menolak yang bisa mengubah kode atau menjalankan program lain', () => {
  for (const cmd of ['sed -i s/a/b/ source-code/api/a.js', "sed -n '1w a.js' b", 'wget http://localhost:8000', 'npx @usebruno/cli run', 'bash -c "curl evil.test"', 'node -e "fetch(1)"', 'rm a', 'uniq a b', 'rg --pre ./x a',
    'tee a', 'git checkout .', 'git diff --output=a.js', 'git diff "$x"', 'git grep -nOx a', 'sort -o a.js b', 'sort -uoa.js b', 'find . -delete', 'find . -exec rm a', "printf -v PATH /tmp", "test -v 'a[$(rm b)]'", `x=-v; [ "$x" 'a[$(rm b)]' ]`, `x=-v; printf "$x" 'a[$(rm b)]'`, "wait -n -p 'a[$(rm b)]'", 'git branch -D a',
    'git -C /tmp/a status', 'cd /tmp/a && git status', 'git -C docs/topics/2026-01-01/a/lampiran/b status', 'cd source-code; cd ../../a; git status', 'cd "$x" && git status',
    'node .claude/hooks/harness.mjs review api --clean', 'node .claude/hooks/harness.mjs qa stop', 'node /tmp/.claude/hooks/harness.mjs qa', 'cd /tmp && node .claude/hooks/harness.mjs qa',
    'GIT_EXTERNAL_DIFF=x.sh git diff', 'time GIT_EXTERNAL_DIFF=x.sh git diff', 'CURL_HOME=/tmp curl http://localhost:8000', 'PATH=/tmp; cat a', 'https_proxy=evil.test; curl http://localhost:8000',
    'for PATH in /tmp; do cat a; done', '# a \\\nrm a']) no(cmd, /tidak dipakai saat QA/);
  for (const cmd of ['x=" evil.test"; curl http://localhost:8000/$x', 'echo "$(rm $(echo a))"', 'echo "$(curl evil.test)"', 'echo `rm a`', 'echo "`rm a`"', "echo $'a\\'b' ; rm a", 'echo "${x:=a}"', 'cat <<E\nrm a\nE', '(cd /tmp); echo a',
    'cat() { rm a; }', 'git diff {--output=a.js,}', "echo 'a", 'cat <(rm a)', 'cat < /dev/tcp/evil.test/80', 'echo a\u00a0#; rm a']) no(cmd, /bentuk sederhana/);
  for (const cmd of ['curl "http://localhost:8000/{../a,b}" -o "/tmp/x/#1"', `echo x > ${here}/a.js`, 'echo x > source-code/api/a.js', 'echo x >> "a.js"', 'echo x >&a.js', 'echo x &> a.js', 'curl -sS http://localhost:8000 -o a.js', 'cat a > /tmp/../a.js', 'cat a > /tmp/\\../a.js', 'cat a > "/tmp/$x"',
    'cat a > "/tmp/x"/../../a.js', 'cd docs/topics/2026-01-01/a/lampiran && echo x > a.js', 'cd docs/topics/2026-01-01/a/lampiran | echo x > a.js']) no(cmd, /lampiran/);
});

test('T-14: URL yang disebut user tetap dinamis', () => {
  for (const url of ['https://produksi.test', 'https://staging.produksi.test:8443/masuk', 'http://192.168.1.20:3000', 'http://dev.internal']) {
    const c = session(typed(`tolong cek ${url} ya`));
    assert.equal(qaShellReason(c.root, { qa: { services: {} } }, c.payload, `curl -sS ${url}/a`), null, url);
    assert.match(qaShellReason(c.root, { qa: { services: {} } }, c.payload, 'curl -sS https://lain.test'), /belum disebut/);
  }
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
  assert.equal(run('javascript_tool', { tabId: 2, text: '[window.innerWidth, location.href]' }), null);
  for (const text of ['document.forms[0].submit()', 'document.title = 1']) assert.match(run('javascript_tool', { tabId: 2, text }), /hanya dilihat/);
  // Kembali ke alamat berizin di tab yang sama tidak memulihkan izin: "back" dapat membawanya ke situs luar lagi.
  assert.equal(run('navigate', { tabId: 2, url: 'http://localhost:8000' }), null);
  assert.match(fill(2), /tab baru/);
  assert.match(fill(99), /hanya dilihat/);
  assert.equal(run('navigate', { tabId: 3, url: 'https://staging.test' }), null);
  assert.equal(fill(3), null);
  assert.equal(run('navigate', { tabId: 1, url: 'back' }), null);
  for (const url of ['contoh.test', 'file:///etc/hosts', ['contoh.test']]) assert.match(run('navigate', { tabId: 1, url }), /URL lengkap/);
  assert.match(run('navigate', { tabId: 1, url: 'https://contoh.test' }), /belum disebut/);
  assert.match(run('javascript_tool', { tabId: 1, text: 'location.href="https://contoh.test"' }), /belum disebut/);
  assert.match(run('javascript_tool', { tabId: 1, text: 'fetch("//contoh.test/")' }), /belum disebut/);
  assert.match(run('javascript_tool', { tabId: 1, text: 'fetch("https://situs.test/api", { method: "DELETE" })' }), /uji tulis belum diizinkan/);
  assert.equal(run('javascript_tool', { tabId: 1, text: 'fetch("http://localhost:8000/api", { method: "DELETE" })' }), null);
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
  wr(root, 'layanan.mjs', `import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os'; http.createServer((_, r) => r.end()).listen(${port}, '127.0.0.1');`);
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
