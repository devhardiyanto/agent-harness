import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { hook, hx, jr, project, wr } from './helpers.mjs';
import { qaBrowserReason, qaShellReason, qaWriteReason } from '../kernel/.claude/hooks/guard-qa.mjs';

const cfg = { qa: { services: { api: { url: 'http://localhost:8000', write: true }, web: { url: 'http://localhost:5173' } } } };
const ok = (cmd) => assert.equal(qaShellReason(cfg, cmd), null, cmd);
const no = (cmd, why) => assert.match(qaShellReason(cfg, cmd) ?? 'diizinkan', why, cmd);

test('T-14: curl QA hanya ke alamat lokal, uji tulis hanya untuk service yang diizinkan', () => {
  ok('curl -sS -i http://localhost:8000/api/x');
  ok('curl -sS "http://127.0.0.1:5173/?redirect=https://evil.test"');
  ok('curl -sS -X POST http://localhost:8000/api/x -H "Authorization: Bearer $(cat ~/.secrets/uji)" --json \'{"next":"https://evil.test"}\' | head -5');
  ok('curl -sS -G http://localhost:5173/api -d q=1');
  ok('node .claude/hooks/harness.mjs qa api');
  for (const cmd of ['curl https://contoh.test/api', 'curl http://localhost:8000/a https://contoh.test', 'curl http://localhost:8000@contoh.test/', 'curl http://localhost.contoh.test',
    'node -e "fetch(\'https://contoh.test\')"']) no(cmd, /alamat lokal/);
  for (const cmd of ['curl "$BASE/api"', 'curl contoh.test']) no(cmd, /URL lokal lengkap/);
  no('curl -sSL http://localhost:8000/', /-L/);
  for (const flag of ['-X POST', '-XDELETE', '-sX PATCH', '--request=PUT', '-d a=1', '-sd a=1', '--json {}', '-F f=@x']) {
    no('curl ' + flag + ' http://localhost:5173/api', /uji tulis belum diizinkan/);
    ok('curl ' + flag + ' http://localhost:8000/api');
  }
  no('npx @usebruno/cli run', /curl/);
});

test('T-14: browser QA menolak halaman luar, bukti hanya ke lampiran', () => {
  const good = [{ url: 'http://localhost:3000/masuk' }, { url: 'back' }, { action: 'click' }, { actions: [{ input: { url: 'http://localhost:3000' } }] }];
  for (const input of good) assert.equal(qaBrowserReason(input), null);
  for (const input of [{ url: 'https://contoh.test' }, { url: 'contoh.test' }, { url: 'file:///etc/hosts' }, { url: ['contoh.test'] },
    { actions: [{ input: { url: 'https://contoh.test' } }] }, { text: 'location.href="https://contoh.test"' }]) assert.match(qaBrowserReason(input), /halaman lokal/);
  assert.equal(qaWriteReason('/r', 'docs/topics/2026-01-01/a/lampiran/b-qa.md'), null);
  for (const f of ['source-code/api/a.js', 'docs/topics/2026-01-01/a/plan.md', 'docs/topics/2026-01-01/a/lampiran/../plan.md']) assert.match(qaWriteReason('/r', f), /lampiran/);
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
  assert.match(out, /\| api \| http:\/\/127\.0\.0\.1:\d+ \| hidup \| boleh \| 1 \|/);
  assert.match(out, /\| web \| belum diatur \| — \| baca saja \| belum ada \|/);
  for (const url of ['https://contoh.test', 'http://10.0.0.1']) {
    save({ api: { url } });
    const bad = hx(root, 'qa');
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr + bad.stdout, /qa\.services/);
  }
  wr(root, 'harness.config.json', JSON.stringify(config));
  wr(root, 'docs/topics/2026-01-01/a/topic.md', '# a');
  assert.equal(hx(root, 'metrics', 'a', 'review', 'uji-1', 'blockers', '--source', 'soren', '--evidence', 'lampiran/x-qa.md').status, 0);
  assert.equal(JSON.parse(hx(root, 'growth', '--json').stdout).current.review.soren.runs.blockers, 1);
});
