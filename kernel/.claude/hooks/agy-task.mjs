// T-12: siapkan draf patch di salinan, lalu serahkan penerapan ke spesialis.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { args, inside, modelFor, readOutput, regularFile, serviceScope, runAgy, sensitiveText } from './agy.mjs';
import { posix, today, writeAtomic } from './lib.mjs';

const excluded = /(^|\/)(\.git|\.secrets|node_modules)(\/|$)/i;
const decode = new TextDecoder('utf-8', { fatal: true });

function textOnly(bytes) {
  try {
    return !sensitiveText(decode.decode(bytes));
  } catch {
    return false;
  }
}

function git(cwd, argv, env) {
  const r = spawnSync('git', argv, { cwd, env, windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Git gagal saat ${argv.find((arg) => !arg.startsWith('-')) || 'menyiapkan salinan'}.`);
  return r.stdout;
}

function copyTracked(dir, ws, permits, skipped, env) {
  const copied = new Set();
  for (const entry of git(dir, ['ls-files', '--stage', '-z'], env).split('\0').filter(Boolean)) {
    const [, mode, rel] = /^(\d+) [0-9a-f]+ 0\t([\s\S]*)$/.exec(entry) || [];
    // Entri konflik tidak memiliki stage 0. Jangan pilih versi konflik diam-diam.
    if (!mode) throw new Error('selesaikan konflik index Git sebelum menjalankan agy-task.');
    if ((mode !== '100644' && mode !== '100755') || !permits(rel)) {
      skipped.push(rel);
      continue;
    }
    let bytes;
    let modeBits;
    try {
      const file = regularFile(dir, rel);
      if (file) {
        bytes = fs.readFileSync(file);
        modeBits = fs.statSync(file).mode;
      }
    } catch { /* path tidak dapat dibaca tanpa mengikuti symlink */ }
    if (!bytes || !textOnly(bytes)) {
      skipped.push(rel);
      continue;
    }
    const to = path.join(ws, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, bytes, { mode: modeBits });
    copied.add(rel);
  }
  return copied;
}

function verifyWorkspace(ws, source, permits, copied) {
  for (const entry of fs.readdirSync(ws, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const rel = posix(path.relative(ws, file));
    if (entry.isDirectory() && !excluded.test(rel)) continue;
    if (!entry.isFile() || !permits(rel) || !textOnly(fs.readFileSync(file))) {
      throw new Error('salinan berisi hasil yang tidak diizinkan; patch tidak dibuat.');
    }
    // Jangan mengemas sebuah penambahan yang bertabrakan dengan file yang tidak disalin.
    if (!copied.has(rel) && regularFile(source, rel)) {
      throw new Error('file baru bertabrakan dengan file yang tidak disalin; patch tidak dibuat.');
    }
  }
}

function save(topicDir, svc, rec, patch) {
  for (let n = 1; ; n++) {
    const stem = path.join(topicDir, `agy-task-${svc}-${n}`);
    const file = `${stem}.json`;
    const patchFile = `${stem}.patch`;
    // Nama JSON sekaligus reservasi nomor bila task berjalan paralel.
    if (fs.lstatSync(patchFile, { throwIfNoEntry: false })) continue;
    try {
      fs.closeSync(fs.openSync(file, 'wx'));
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    let wrotePatch = false;
    try {
      if (patch) {
        fs.writeFileSync(patchFile, patch, { flag: 'wx' });
        wrotePatch = true;
      }
      const recorded = { ...rec, patch: wrotePatch ? path.basename(patchFile) : null };
      writeAtomic(file, `${JSON.stringify(recorded, null, 2)}\n`);
      return { ok: true, rec: recorded, file, patchFile: wrotePatch ? patchFile : null };
    } catch (error) {
      if (wrotePatch) fs.rmSync(patchFile, { force: true });
      fs.rmSync(file, { force: true });
      throw error;
    }
  }
}

// Buang akar salinan dari path lokal dan URL file. Sisakan path dan fragmen baris.
function relativeSummary(text) {
  const windows = /(?:file:\/\/\/?)?[A-Za-z]:[\\/](?:[^\\/\r\n<>()"'\x60|]+[\\/])*?harness-agy-task-[\w-]+[\\/]salinan[\\/]([^\s<>()"'\x60]*)/gi;
  const posix = /(?:file:\/\/)?\/(?:[^\s\/<>()[\]"'\x60]+\/)*?harness-agy-task-[\w-]+\/salinan\//g;
  return text.replace(windows, (_, relative) => relative.replace(/\\/g, '/')).replace(posix, '');
}

export function task(root, cfg, { topic, svc, instruction, bin, spawn } = {}) {
  if (cfg.second_opinion?.agy !== true) return { ok: false, reason: 'agy belum diaktifkan di root ini.' };
  if (typeof instruction !== 'string' || !instruction.trim() || sensitiveText(instruction)) {
    return { ok: false, reason: 'instruksi task kosong atau mengandung data sensitif.' };
  }
  const scope = serviceScope(root, cfg, svc);
  if (!scope.ok) return scope;
  const rootDir = fs.realpathSync(root);
  let topicDir;
  try {
    topicDir = fs.realpathSync(topic.dir);
    if (!inside(path.join(rootDir, 'docs', 'topics'), topicDir)) throw new Error();
  } catch {
    return { ok: false, reason: 'folder topik tidak ditemukan di dalam docs/topics.' };
  }

  const rec = { tanggal: today(), service: svc, model: modelFor(cfg, 'task') || 'bawaan agy',
    status: 'gagal', ringkasan: '', dilewati: [] };
  const permits = (rel) => !excluded.test(rel) && scope.permits(rel);
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const tmpParent = fs.realpathSync(os.tmpdir());
  if (inside(rootDir, tmpParent)) return { ok: false, reason: 'folder sementara harus berada di luar root.' };
  const tmp = fs.mkdtempSync(path.join(tmpParent, 'harness-agy-task-'));
  let patch = '';
  try {
    const ws = path.join(tmp, 'salinan');
    fs.mkdirSync(ws);
    if (git(scope.dir, ['rev-parse', '--show-prefix'], gitEnv).trim()) throw new Error('service harus berupa root repo Git.');
    const copied = copyTracked(scope.dir, ws, permits, rec.dilewati, gitEnv);
    if (!copied.size) throw new Error('tidak ada berkas terlacak yang dapat disalin sesuai kebijakan.');

    // Metadata Git hanya untuk membandingkan pohon; folder kerja agy tidak berisi .git.
    const meta = path.join(tmp, 'git');
    const gitConfig = path.join(tmp, 'gitconfig');
    fs.writeFileSync(gitConfig, '');
    const isolated = { ...gitEnv, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: gitConfig, GIT_ATTR_NOSYSTEM: '1' };
    git(tmp, ['init', '--bare', '--template=', 'git'], isolated);
    fs.mkdirSync(path.join(meta, 'info'), { recursive: true });
    fs.writeFileSync(path.join(meta, 'info', 'attributes'), '* -text -filter -ident -working-tree-encoding\n');
    const local = (...argv) => git(ws, [
      `--git-dir=${meta}`, `--work-tree=${ws}`, ...argv,
    ], isolated);
    const tree = () => {
      local('add', '--all', '--force', '--', '.');
      return local('write-tree').trim();
    };
    const before = tree();

    const prompt = [
      'Kerjakan tugas mekanis berikut hanya di salinan service ini.',
      'Gunakan berkas dan pola yang disebut. Edit hanya yang diperlukan.',
      'Jangan menjalankan shell, membaca atau menulis di luar salinan, atau mengubah migrasi, keamanan, kontrak lintas service, maupun konfigurasi deploy/CI.',
      'Berikan ringkasan singkat perubahan dan pengujian yang masih perlu dilakukan.',
      '', instruction.trim(),
    ].join('\n');
    const result = runAgy(cfg, ws, args(cfg, null, prompt, 'task'), { bin, spawn });
    if (result.error || result.status !== 0) {
      const reason = result.error?.code === 'ETIMEDOUT' ? 'batas waktu agy terlampaui'
        : result.error?.code || (result.signal ? `sinyal ${result.signal}` : `exit ${result.status}`);
      throw new Error(`agy gagal: ${reason}.`);
    }
    const out = readOutput(result.stdout);
    if (!out || typeof out.response !== 'string') throw new Error('keluaran JSON agy tidak valid.');
    if (out.denied_actions?.length) throw new Error('agy melaporkan aksi ditolak; patch tidak dibuat.');
    verifyWorkspace(ws, scope.dir, permits, copied);
    patch = local('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--text',
      '--src-prefix=a/', '--dst-prefix=b/', before, tree(), '--');
    rec.status = 'tuntas';
    rec.ringkasan = sensitiveText(out.response) ? 'Ringkasan agy memuat data sensitif.' : relativeSummary(out.response).slice(0, 4000);
  } catch (error) {
    rec.alasan = error.code ? 'gagal menyiapkan atau memeriksa salinan kerja.' : error.message;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return save(topicDir, svc, rec, rec.status === 'tuntas' ? patch : '');
}
