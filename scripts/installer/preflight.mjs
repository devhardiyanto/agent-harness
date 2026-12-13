import fs from 'node:fs';
import path from 'node:path';

// Periksa tujuan sebelum staging, tag dan switch. Tag hanya mencakup isi commit.
export function collisions({ target, kernel, owned, previous, removable, isGit, hadV1, sh, checkTargetPath }) {
  const paths = new Set([...owned, ...removable, 'AGENTS.md', 'CLAUDE.md', 'harness.config.json', '.gitignore']);
  if (hadV1) paths.add('docs/knowledge/README.md');
  const tracked = new Set();
  if (isGit) {
    const result = sh('git', ['ls-files', '-z']);
    if (result.status !== 0) throw new Error('daftar file Git tidak dapat dibaca');
    for (const name of result.stdout.split('\0')) tracked.add(name);
  }
  const conflicts = [];
  for (const rel of paths) {
    if (rel.split('/').some((part) => !part || part === '..' || part === '.' || part.includes('\\'))) {
      throw new Error(`path tujuan tidak valid: ${rel}`);
    }
    checkTargetPath(rel);
    const file = path.join(target, rel);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile()) { conflicts.push(rel); continue; }
    const builtin = path.join(kernel, rel);
    const same = () => fs.existsSync(builtin) && fs.readFileSync(file).equals(fs.readFileSync(builtin));
    // Folder agent, hook dan skill boleh memuat file pengguna, termasuk yang dilacak Git.
    const component = /^\.claude\/(agents|hooks|rules|skills|output-styles)\//.test(rel);
    const custom = component && (previous ? !previous.has(rel) : !hadV1);
    if ((custom || (isGit && !tracked.has(rel))) && !same()) conflicts.push(rel);
  }
  return conflicts;
}
