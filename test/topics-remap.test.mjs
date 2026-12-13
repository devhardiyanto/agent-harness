import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { hx, project, gitRepo, commitAll, rd, wr } from './helpers.mjs';
import * as remap from '../kernel/.claude/hooks/remap.mjs';
import { render } from '../kernel/.claude/hooks/statusline.mjs';
import { today } from '../kernel/.claude/hooks/lib.mjs';

test('topic new/list/close: folder per hari, INDEX.md, status line', () => {
  const root = project({ v1: true });
  const r = hx(root, 'topic', 'new', 'tolong', 'analisa', 'fitur', 'promo', 'invitation', 'code');
  assert.equal(r.status, 0, r.stderr);
  const rel = `docs/topics/${today()}/analisa-fitur-promo-invitation-code`;
  assert.match(r.stdout, new RegExp(`dibuat: ${rel}/`));
  assert.match(rd(root, `${rel}/topic.md`), /^status: open$/m);
  assert.ok(fs.existsSync(path.join(root, rel, 'plan.md')));
  assert.match(hx(root, 'topic', 'new', 'analisa fitur promo invitation code').stdout, /sudah ada/);
  assert.equal(hx(root, 'topic', 'active').stdout.trim(), `${rel}/`);
  // 2.0.3 (T1 a): status line memakai topik yang disentuh sesi ini (transcript), bukan topik terbuka terakhir
  const tr = path.join(root, 'transcript.jsonl');
  fs.writeFileSync(tr, JSON.stringify({ message: { content: [{ type: 'tool_result', content: `dibuat: ${rel}/` }] } }) + '\n');
  const s = spawnSync('node', [path.join(root, '.claude/hooks/statusline.mjs')], { input: JSON.stringify({ session_id: 's1', transcript_path: tr, model: { display_name: 'Opus 5.5' }, effort: { level: 'medium' }, context_window: { used_percentage: 41 } }), env: { ...process.env, CLAUDE_PROJECT_DIR: root, NO_COLOR: '1' }, encoding: 'utf8' });
  assert.match(s.stdout, /\[analisa-fitur-promo-invitation-code\] Opus 5\.5 · medium/);
  assert.match(s.stdout, /\n.*\[konteks 41%\]/, '2.0.2 (D1): konteks tampil di baris 2');
  const c = hx(root, 'topic', 'close', 'promo');
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /summary\.md belum ada/);
  assert.match(rd(root, `${rel}/topic.md`), /^status: closed$/m);
  assert.match(rd(root, 'docs/memory/INDEX.md'), new RegExp(`\\| ${rel} \\|`));
  assert.equal(hx(root, 'topic', 'active').stdout.trim(), '');
  const lst = hx(root, 'topic', 'new', 'lanjutan promo', '--ref', 'promo');
  assert.match(rd(root, `docs/topics/${today()}/lanjutan-promo/topic.md`), /^ref: promo$/m, lst.stdout);
});

test('status line tanpa topik', () => {
  assert.equal(render({ root: 'event', topic: null, model: null, limits: [], ctx: null, lines: null }, { theme: 'mono' }), '[event] belum ada topik\n[konteks ?]', '2.2.1 (8): baris 2 tetap ada sebelum respons API');
  assert.equal(render({ root: 'event', topic: 'x', model: null, limits: [], ctx: null, lines: null, error: true }, { theme: 'mono' }).split('\n')[1], 'status line galat: lihat .claude/state/statusline.log');
});

function legacyRoot() {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'remap-')), 'proj');
  gitRepo(root);
  wr(root, 'harness.config.json', '{}');
  wr(root, 'docs/work/2026-11-20-fix-login/plan.md', 'plan baru');
  wr(root, 'docs/work/2026-11-20-fix-login/review.md', 'review');
  wr(root, 'docs/work/2026-08-02-migrasi-voucher/plan.md', 'plan lama');
  wr(root, 'docs/work/_TEMPLATE/plan.md', 'templat');
  wr(root, 'docs/work/README.md', 'readme');
  wr(root, 'docs/topics/2026-11-24-checkin-500.md', '# topik datar');
  wr(root, 'docs/topics/2026-11-24-checkin-500.diff', 'diff');
  wr(root, 'docs/topics/2026-07-01-lama.md', '# lama');
  wr(root, 'docs/topik/infra-lama.md', '# topik tanpa tanggal');
  wr(root, 'docs/sessions/2026-10-06_090035_SESSION_rating-info.md', 's1');
  wr(root, 'docs/sessions/2026-11-04-booking-detail.md', 's2');
  wr(root, 'docs/sessions/11-2026/2026-11-10-feedback.md', 's3');
  wr(root, 'docs/sessions/proj-cleaner.md', 's4');
  wr(root, 'docs/sessions/2026-08-01-sangat-lama.md', 's5');
  wr(root, 'docs/reports/analisis/2026-11-01-stok.md', 'r1');
  wr(root, 'docs/reports/audit/umum.md', 'r2');
  wr(root, 'docs/_arsip/old/x.md', 'arsip');
  wr(root, 'docs/memory/pending.md', 'p');
  wr(root, 'docs/memory/MEMORY.md', 'm');
  wr(root, 'docs/md/md01/a.md', 'dok user');
  wr(root, '.harness/state/x.json', '{}');
  wr(root, '.codex/config.toml', '');
  commitAll(root, 'data lama');
  return root;
}

test('remap: rencana, lalu terapkan ke topics/sessions/_legacy', () => {
  const root = legacyRoot();
  const now = new Date(2026, 10, 24);
  const p = remap.plan(root, { remap: { legacy_months: 2 } }, { now });
  assert.equal(p.cutoff, '2026-09-24');
  const to = Object.fromEntries(p.moves.map((m) => [m.src, m.to]));
  const t = today();
  assert.equal(to['docs/work/2026-11-20-fix-login'], 'docs/topics/2026-11-20/fix-login');
  assert.equal(to['docs/work/2026-08-02-migrasi-voucher'], 'docs/_legacy/2026-08-02/migrasi-voucher');
  assert.equal(to['docs/work/_TEMPLATE'], 'docs/_legacy/_lama/harness-1.x/_TEMPLATE');
  assert.equal(to['docs/topics/2026-11-24-checkin-500.md'], 'docs/topics/2026-11-24/checkin-500/topic.md');
  assert.equal(to['docs/topics/2026-11-24-checkin-500.diff'], 'docs/topics/2026-11-24/checkin-500/lampiran/2026-11-24-checkin-500.diff');
  assert.equal(to['docs/topics/2026-07-01-lama.md'], 'docs/_legacy/2026-07-01/lama/topic.md');
  assert.equal(to['docs/topik/infra-lama.md'], `docs/topics/${t}/infra-lama/topic.md`);
  assert.equal(to['docs/sessions/2026-10-06_090035_SESSION_rating-info.md'], 'docs/sessions/2026-10-06/rating-info.md');
  assert.equal(to['docs/sessions/2026-11-04-booking-detail.md'], 'docs/sessions/2026-11-04/booking-detail.md');
  assert.equal(to['docs/sessions/11-2026/2026-11-10-feedback.md'], 'docs/sessions/2026-11-10/feedback.md');
  assert.equal(to['docs/sessions/proj-cleaner.md'], `docs/sessions/${t}/proj-cleaner.md`);
  assert.equal(to['docs/sessions/2026-08-01-sangat-lama.md'], 'docs/_legacy/2026-08-01/sangat-lama/session.md');
  assert.equal(to['docs/reports/analisis/2026-11-01-stok.md'], 'docs/topics/2026-11-01/stok/lampiran/2026-11-01-stok.md');
  assert.equal(to['docs/reports/audit/umum.md'], `docs/topics/${t}/audit-umum/lampiran/umum.md`);
  assert.equal(to['docs/_arsip'], 'docs/_legacy/_lama/_arsip');
  assert.equal(to['docs/memory/pending.md'], 'docs/_legacy/_lama/memory/pending.md');
  assert.equal(to['docs/memory/MEMORY.md'], undefined, 'MEMORY.md tetap');
  assert.deepEqual(p.untouched, ['docs/md']);
  assert.deepEqual(p.deletes.map((d) => d.path), ['.harness', '.codex']);
  assert.match(remap.deleteScript(p), /rm -rf "\.harness"/);

  remap.apply(root, p);
  assert.equal(rd(root, 'docs/topics/2026-11-20/fix-login/plan.md'), 'plan baru');
  assert.equal(rd(root, 'docs/_legacy/2026-08-02/migrasi-voucher/plan.md'), 'plan lama');
  assert.equal(rd(root, 'docs/topics/2026-11-24/checkin-500/topic.md'), '# topik datar');
  assert.equal(rd(root, 'docs/sessions/2026-11-10/feedback.md'), 's3');
  assert.equal(rd(root, 'docs/md/md01/a.md'), 'dok user');
  assert.ok(fs.existsSync(path.join(root, '.harness/state/x.json')), 'state tidak dihapus');
  for (const gone of ['docs/work', 'docs/topik', 'docs/reports', 'docs/sessions/11-2026', 'docs/_arsip']) assert.equal(fs.existsSync(path.join(root, gone)), false, gone);
  const idx = rd(root, 'docs/_legacy/INDEX.md');
  assert.match(idx, /\| 2026-08-02 \| docs\/_legacy\/2026-08-02\/migrasi-voucher \| docs\/work\/2026-08-02-migrasi-voucher \|/);
  // idempoten: rencana kedua tidak memindah apa pun
  assert.equal(remap.plan(root, { remap: { legacy_months: 2 } }, { now }).moves.length, 0);
});

test('remap: tujuan yang sudah ada digabung tanpa menimpa', () => {
  const root = legacyRoot();
  wr(root, 'docs/topics/2026-11-20/fix-login/plan.md', 'plan topik baru');
  const p = remap.plan(root, { remap: { legacy_months: 2 } }, { now: new Date(2026, 10, 24) });
  remap.apply(root, p);
  assert.equal(rd(root, 'docs/topics/2026-11-20/fix-login/plan.md'), 'plan topik baru');
  assert.equal(rd(root, 'docs/topics/2026-11-20/fix-login/plan-2.md'), 'plan baru');
  assert.equal(rd(root, 'docs/topics/2026-11-20/fix-login/review.md'), 'review');
});

test('remap CLI: tanpa --apply hanya rencana', () => {
  const root = project({ v1: true });
  wr(root, 'docs/work/2026-01-01-lama/plan.md', 'x');
  const r = hx(root, 'remap');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Rencana saja/);
  assert.ok(fs.existsSync(path.join(root, 'docs/work/2026-01-01-lama/plan.md')));
  assert.match(hx(root, 'doctor').stdout, /sisa 1\.x \| INFO \| docs\/work/);
});

test('2.0.5: topic find/use dari kalimat biasa, lingkup service, +/- hanya dengan topik, transcript besar', async () => {
  const { sessionTopic, findTopics } = await import('../kernel/.claude/hooks/topics.mjs');
  const { statusData, render } = await import('../kernel/.claude/hooks/statusline.mjs');
  const root = project({ v1: true });
  hx(root, 'topic', 'new', 'feedback microservices go booking service');
  hx(root, 'topic', 'new', 'promo invitation code');
  wr(root, 'docs/_legacy/2026-08-01/migrasi-voucher/plan.md', 'voucher booking lama');
  const t = today();
  const f = hx(root, 'topic', 'find', 'lanjut', 'topik', 'mengenai', 'feedback', 'microservices-go', 'bagian', 'booking_service');
  assert.match(f.stdout.split('\n')[2], new RegExp(`docs/topics/${t}/feedback-microservices-go-booking-service/`), f.stdout);
  assert.ok(findTopics(root, 'voucher').some((x) => x.where === 'legacy'));
  hx(root, 'topic', 'close', 'feedback-microservices');
  const u = hx(root, 'topic', 'use', 'feedback-microservices');
  assert.match(u.stdout, new RegExp(`^dipakai: docs/topics/${t}/feedback-microservices-go-booking-service/  \\(dibuka lagi\\)`));
  assert.match(rd(root, `docs/topics/${t}/feedback-microservices-go-booking-service/topic.md`), /^status: open$/m);
  assert.notEqual(hx(root, 'topic', 'use', 'tidak-ada').status, 0);
  // status line: "dipakai:" + service dari transcript dan plan.md; +/- baru tampil setelah ada topik
  const tr = path.join(root, 't.jsonl');
  const L = (content) => JSON.stringify({ message: { content } }) + '\n';
  const P = { session_id: 's9', transcript_path: tr, cost: { total_lines_added: 730, total_lines_removed: 18 } };
  fs.writeFileSync(tr, L([{ type: 'tool_use', name: 'Edit', input: { file_path: 'source-code/shop-share-api/a.ts' } }]));
  let d = statusData(root, P, { CLAUDE_CONFIG_DIR: root });
  assert.equal(d.topic, null); assert.equal(d.lines, null, 'U2 b: tanpa topik, +/- disembunyikan');
  fs.appendFileSync(tr, L([{ type: 'tool_result', content: u.stdout }]));
  fs.appendFileSync(tr, L([{ type: 'tool_use', name: 'Bash', input: { command: 'git -C source-code/shop-microservices-go status' } }]));
  wr(root, `docs/topics/${t}/feedback-microservices-go-booking-service/plan.md`, '| # | tugas | service | agent | status |\n|---|---|---|---|---|\n| 1 | a | shop-console-api, shop-microservices-go | nikola-be | rencana |\n| 2 | b | keduanya + frontend | hana-fe | rencana |\n');
  for (const s of ['shop-console-api', 'shop-microservices-go']) fs.mkdirSync(path.join(root, 'source-code', s), { recursive: true });
  d = statusData(root, P, { CLAUDE_CONFIG_DIR: root });
  assert.equal(d.topic, 'feedback-microservices-go-booking-service');
  assert.deepEqual(d.services, ['shop-console-api', 'shop-microservices-go'], 'plan + transcript, tanpa duplikat; service sebelum topik dan teks bebas (keduanya) tidak dihitung');
  assert.deepEqual(d.lines, { add: 730, del: 18 });
  assert.match(render(d, { theme: 'mono' }), /\[feedback-microservices-go-booking-servi…\] shop-console-api, shop-microservices-go\n\[konteks \?\] \+730 −18$/);
  // transcript besar (resume sesi lama): pertama kali hanya ekor 2 MB yang dibaca
  const big = path.join(root, 'big.jsonl');
  fs.writeFileSync(big, L([{ type: 'tool_use', input: { file_path: `docs/topics/${t}/promo-invitation-code/topic.md` } }]) + `${'x'.repeat(1000)}\n`.repeat(3000));
  assert.equal(sessionTopic(root, { session_id: 'big', transcript_path: big }), null, 'bukti di luar ekor 2 MB tidak dibaca');
  fs.appendFileSync(big, L([{ type: 'tool_use', input: { file_path: `docs/topics/${t}/promo-invitation-code/plan.md` } }]));
  assert.equal(sessionTopic(root, { session_id: 'big', transcript_path: big }).slug, 'promo-invitation-code', 'baris baru setelahnya terbaca');
});

test('2.0.6: perbaikan hasil review', async () => {
  const { sessionTopic, findTopic } = await import('../kernel/.claude/hooks/topics.mjs');
  const root = legacyRoot();
  // remap: berkas titik dilewati; folder "tanpa-nama" sisa remap lama dibersihkan
  wr(root, 'docs/topics/.gitkeep', '');
  wr(root, 'docs/topics/2026-11-25/tanpa-nama/lampiran/.gitkeep', '');
  wr(root, 'docs/sessions/.gitkeep', '');
  const p = remap.plan(root, { remap: { legacy_months: 2 } }, { now: new Date(2026, 10, 25) });
  assert.ok(!p.moves.some((m) => m.name === '.gitkeep'), 'tidak ada .gitkeep yang dipindah');
  const junk = p.moves.find((m) => m.src === 'docs/topics/2026-11-25/tanpa-nama');
  assert.ok(junk && junk.remove);
  remap.apply(root, p);
  assert.equal(fs.existsSync(path.join(root, 'docs/topics/2026-11-25/tanpa-nama')), false);
  assert.ok(fs.existsSync(path.join(root, 'docs/topics/.gitkeep')));
  // findTopic tanpa kata kunci tidak memilih topik apa pun
  assert.equal(findTopic(root, ''), null);
  // transcript: ekor terpotong di tengah karakter UTF-8 tidak menggeser posisi baca
  fs.mkdirSync(path.join(root, 'docs/topics/2026-11-25/utf'), { recursive: true });
  const tr = path.join(root, 'u.jsonl');
  const L = (o) => JSON.stringify(o) + '\n';
  const filler = L({ message: { content: [{ type: 'text', text: '✓'.repeat(400000) }] } });
  fs.writeFileSync(tr, filler + L({ message: { content: [{ type: 'text', text: 'é✓🙂'.repeat(200000) }] } }));
  assert.equal(sessionTopic(root, { session_id: 'u', transcript_path: tr }), null);
  fs.appendFileSync(tr, L({ message: { content: [{ type: 'tool_use', input: { file_path: 'docs/topics/2026-11-25/utf/plan.md' } }] } }));
  assert.equal(sessionTopic(root, { session_id: 'u', transcript_path: tr }).slug, 'utf');
  const st = JSON.parse(fs.readFileSync(path.join(root, '.claude/state/topic-u.json'), 'utf8'));
  assert.equal(st.offset, fs.statSync(tr).size, 'posisi baca tepat di akhir berkas');
});

test('topic new menamai tugas, temuan, dan keputusan di topik baru', () => {
  const root = project({ v1: true });
  const created = hx(root, 'topic', 'new', 'Uji label deskriptif');
  assert.equal(created.status, 0, created.stderr);
  const rel = /dibuat: (docs\/topics\/\S+)\//.exec(created.stdout)[1];
  const topic = rd(root, `${rel}/topic.md`);
  const plan = rd(root, `${rel}/plan.md`);
  assert.match(topic, /^\| nama \| temuan \|/m);
  assert.match(topic, /^\| nama \| keputusan \|/m);
  assert.match(plan, /^\| nama \| tugas \|/m);
  assert.equal((`${topic}\n${plan}`.match(/^<!-- nama: kebab-case/gm) || []).length, 3);
});

test('topik sesi mendeteksi service dari services_dir di input Windows dan POSIX', async (t) => {
  const { sessionTopic } = await import('../kernel/.claude/hooks/topics.mjs');
  const { statusData } = await import('../kernel/.claude/hooks/statusline.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-dir-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const id = '2026-11-10/cek-service';
  wr(root, `docs/topics/${id}/topic.md`, '# Cek service\n');
  for (const svc of ['api', 'web']) fs.mkdirSync(path.join(root, 'services', svc), { recursive: true });
  const payload = { session_id: 'cek', transcript_path: path.join(root, 't.jsonl') };
  const line = (input) => JSON.stringify({ message: { content: [{ type: 'tool_use', input }] } }) + '\n';
  wr(root, 't.jsonl', line({ file_path: `docs/topics/${id}/topic.md` }) +
    line({ file_path: 'source-code/asal/src/a.js' }) +
    line({ file_path: 'D:\\dev\\proj\\services\\api\\src\\a.js' }) +
    line({ file_path: '/workspace/proj/services/web/src/b.js' }) +
    line({ file_path: '/workspace/proj/myservices/tidak-cocok/src/c.js' }));
  assert.deepEqual(sessionTopic(root, payload).services, ['asal']);
  wr(root, 'harness.config.json', '{"services_dir":"services"}');
  assert.deepEqual(sessionTopic(root, payload).services, ['api', 'web']);
  assert.deepEqual(statusData(root, payload).services, ['api', 'web']);
});

test('frontmatter menyimpan pola pengganti sebagai teks literal', async () => {
  const { setFm, readFm } = await import('../kernel/.claude/hooks/topics.mjs');
  const value = 'harga $& diskon $1 dan $$';
  const text = '---\njudul: lama\nstatus: open\n---\n# Isi\n';
  const updated = setFm(text, 'judul', value);
  assert.equal(readFm(updated).judul, value);
  assert.equal(readFm(setFm(text, 'catatan', value)).catatan, value);
  assert.match(updated, /# Isi\n$/);
});

test('slug judul non-Latin stabil dan berbeda tanpa mengubah slug ASCII biasa', async () => {
  const { slugify } = await import('../kernel/.claude/hooks/lib.mjs');
  const first = slugify('日本語の要件');
  const second = slugify('中文需求');
  assert.match(first, /^topik-[0-9a-f]{6}$/);
  assert.match(second, /^topik-[0-9a-f]{6}$/);
  assert.notEqual(first, second);
  assert.equal(slugify('日本語の要件'), first);
  assert.equal(slugify('Tolong Perbaiki Harga Paket'), 'perbaiki-harga-paket');
});
