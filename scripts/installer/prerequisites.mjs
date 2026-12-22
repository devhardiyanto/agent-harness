import { table } from './report.mjs';

const log = (s = '') => console.log(s);

// ---------- 1. prasyarat (dicek, tidak dipasang) ----------
export function checkPrerequisites({ here, sh, die }) {
  const rows = [];
  const out = (r) => (r.stdout || '').trim();
  const add = (n, ok, note, fatal = false) => rows.push({ n, ok, note, fatal });
  add('node >= 22', Number(process.versions.node.split('.')[0]) >= 22, process.versions.node, true);
  const git = sh('git', ['--version'], here);
  add('git', git.status === 0, out(git) || 'tidak ditemukan', true);
  const gh = sh('gh', ['--version'], here);
  add('gh (cek PR merged, buat PR)', gh.status === 0, gh.status === 0 ? out(gh).split('\n')[0] : 'pasang GitHub CLI lalu gh auth login');
  const cl = sh('claude', ['--version'], here);
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(out(cl));
  const okv = v && (+v[1] > 2 || (+v[1] === 2 && (+v[2] > 1 || (+v[2] === 1 && +v[3] >= 354))));
  add('claude >= 2.1.354 (Opus dan Sonnet 5.6)', !!okv, out(cl) || 'claude tidak ditemukan di PATH');
  log('## Prasyarat'); table(['cek', 'hasil', 'catatan'], rows.map((r) => [r.n, r.ok ? 'OK' : (r.fatal ? 'GAGAL' : 'PERINGATAN'), r.note]));
  if (rows.some((r) => r.fatal && !r.ok)) die('prasyarat wajib belum terpenuhi.');
}
