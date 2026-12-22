import path from 'node:path';
import { readJson } from '../../kernel/.claude/hooks/lib.mjs';

export function mergeSettings(st, { target, hadV1, layout, warnings }) {
  // Plugin dipasang global (scope user) sekali per mesin, bukan per project: tidak ada pendaftaran plugin di settings.json project.
  if (hadV1) {
    // Pengaturan user di settings.json dibawa: kunci lain di luar kernel, dan izin (allow/ask/deny) digabung. Hook kustom tidak dibawa (dilaporkan).
    const oldSt = readJson(path.join(target, '.claude', 'settings.json'), {}) || {};
    for (const k of Object.keys(oldSt)) if (!(k in st)) st[k] = oldSt[k];
    // Preferensi pribadi milik user menang atas bawaan kernel. statusLine kustom (bukan statusline harness) juga dipertahankan.
    for (const k of ['model', 'effortLevel', 'outputStyle', 'includeCoAuthoredBy', 'attribution']) if (k in oldSt) st[k] = oldSt[k];
    // Migrasikan hanya ID resmi 5.5. Alias, ID penyedia lain dan pilihan versi lain tetap milik pengguna.
    if (oldSt.model === 'claude-opus-5-5') st.model = 'claude-opus-5-6';
    if (oldSt.model === 'claude-sonnet-5-5') st.model = 'claude-sonnet-5-6';
    if (oldSt.statusLine && !JSON.stringify(oldSt.statusLine).includes('.claude/hooks/statusline')) st.statusLine = oldSt.statusLine;
    // Pendaftaran plugin tingkat project dari versi lama dibuang agar tidak ada salinan project yang tertinggal versinya.
    for (const [k, id] of [['enabledPlugins', 'harness@harness-marketplace'], ['extraKnownMarketplaces', 'harness-marketplace']]) {
      if (st[k] && id in st[k]) { delete st[k][id]; if (!Object.keys(st[k]).length) delete st[k]; }
    }
    if (oldSt.permissions) st.permissions = { ...oldSt.permissions, ...(st.permissions || {}) };
    for (const k of ['allow', 'ask', 'deny']) {
      const u = [...(st.permissions?.[k] || []), ...(oldSt.permissions?.[k] || [])];
      if (u.length) { st.permissions = st.permissions || {}; st.permissions[k] = [...new Set(u)]; }
    }
    // Hook milik harness = entri yang merujuk .claude/hooks/; selain itu (termasuk bentuk command + args) dilaporkan.
    const entries = Object.values(oldSt.hooks || {}).flat().flatMap((m) => (m && Array.isArray(m.hooks) ? m.hooks : [m]));
    if (entries.some((h) => h && !JSON.stringify(h).includes('.claude/hooks/'))) warnings.push('settings.json lama memuat hook kustom; tidak dibawa. Lihat tag/branch cadangan bila perlu.');
  }
  // Layout multi-repo: root selalu di main. Sesi background Claude Code (`claude --bg`, agent view) secara bawaan pindah ke worktree di .claude/worktrees/ sebelum mengedit;
  // matikan isolasi itu di root. Nilai yang sudah dipilih user tidak ditimpa.
  if (layout === 'multi-repo') {
    const wt = st.worktree && typeof st.worktree === 'object' && !Array.isArray(st.worktree) ? st.worktree : {};
    if (!('bgIsolation' in wt)) st.worktree = { ...wt, bgIsolation: 'none' };
  }
  return st;
}
