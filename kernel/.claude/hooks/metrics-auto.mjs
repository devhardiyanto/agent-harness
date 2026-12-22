// SessionEnd dijalankan sekali setelah sesi. Jangan keluarkan isi payload atau galat ke terminal.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { checkedConfig } from './config-check.mjs';
import { loadConfig, readStdinJson } from './lib.mjs';
import { recordSession } from './metrics-store.mjs';
import { collectTranscript } from './metrics-transcript.mjs';
import { newTopicProof } from './metrics-topic.mjs';

function transcript(root, session, file) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const projects = path.join(home, 'projects');
  const dir = path.join(projects, root.replace(/[^a-zA-Z0-9]/g, '-'));
  if (!path.isAbsolute(file) || path.relative(path.join(dir, session + '.jsonl'), file)) throw new Error();
  for (const parent of [home, projects, dir]) if (!fs.lstatSync(parent).isDirectory()) throw new Error();
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error();
  return [stat.size, stat.mtimeMs, stat.ino].join('/');
}

async function run(payload) {
  if (payload?.hook_event_name !== 'SessionEnd' || !process.env.CLAUDE_PROJECT_DIR) return;
  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR);
  const { session_id: session, transcript_path: file } = payload;
  if (typeof session !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(session)) return;
  const cfg = loadConfig(root, checkedConfig(root));
  if (!cfg.metrics.enabled || !cfg.metrics.auto_import) return;
  const now = Date.now();
  let result;
  try {
    const before = transcript(root, session, file);
    const proof = newTopicProof(root, session);
    result = await collectTranscript(root, cfg, undefined, file, { withSubagents: true, proof });
    if (before !== transcript(root, session, file)) throw new Error();
  } catch { result = { status: 'failed', events: [] }; }
  recordSession(root, cfg, session, result.status, result.events, now);
}

try { await run(await readStdinJson()); } catch { /* Kegagalan metrik tidak menghambat penutupan sesi. */ }
