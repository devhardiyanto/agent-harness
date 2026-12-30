// SessionEnd dijalankan sekali setelah sesi. Jangan keluarkan isi payload atau galat ke terminal.
import path from 'node:path';
import { checkedConfig } from './config-check.mjs';
import { loadConfig, readStdinJson } from './lib.mjs';
import { catchUp, importSession } from './metrics-session.mjs';

async function run(payload) {
  if (payload?.hook_event_name !== 'SessionEnd' || !process.env.CLAUDE_PROJECT_DIR) return;
  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR);
  const cfg = loadConfig(root, checkedConfig(root));
  if (!cfg.metrics.enabled || !cfg.metrics.auto_import) return;
  await importSession(root, cfg, payload.session_id, payload.transcript_path);
  // Susulan dibatasi agar /exit dan /clear tetap cepat. Sisanya lewat `metrics sync` atau sesi berikutnya.
  // Anggaran waktu hanya diperiksa di antara sesi, jadi satu sesi besar dilewati agar tidak melampaui timeout hook.
  await catchUp(root, cfg, { days: 7, idleMs: 600000, limit: 5, budgetMs: 1500, maxBytes: 64 * 1048576, skip: payload.session_id });
}

try { await run(await readStdinJson()); } catch { /* Kegagalan metrik tidak menghambat penutupan sesi. */ }
