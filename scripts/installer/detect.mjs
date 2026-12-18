import fs from 'node:fs';
import path from 'node:path';

function detectStack(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const parts = [];
  if (has('package.json')) {
    let d = {}; try { const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); d = { ...p.dependencies, ...p.devDependencies }; } catch { /* abaikan */ }
    const fw = ['nuxt', 'next', 'vue', 'react', '@nestjs/core', 'hono', 'express', 'fastify', 'svelte'].filter((k) => d[k]);
    parts.push(`node${fw.length ? `(${fw.join('+')})` : ''}`);
  }
  if (has('composer.json')) {
    let laravel = false; try { laravel = !!JSON.parse(fs.readFileSync(path.join(dir, 'composer.json'), 'utf8')).require?.['laravel/framework']; } catch { /* abaikan */ }
    parts.push(laravel ? 'php(laravel)' : 'php');
  }
  if (has('go.mod')) parts.push('go');
  if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) parts.push('java/kotlin');
  if (has('requirements.txt') || has('pyproject.toml')) parts.push('python');
  if (has('Gemfile')) parts.push('ruby');
  if (has('Cargo.toml')) parts.push('rust');
  if (has('Dockerfile')) parts.push('docker');
  return parts.join(', ') || 'UNKNOWN';
}
function detectCommands(dir) {
  const cmds = [];
  try {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const k of ['dev', 'build', 'test', 'lint']) if (p.scripts?.[k]) cmds.push(`npm run ${k}`);
  } catch { /* abaikan */ }
  if (fs.existsSync(path.join(dir, 'artisan'))) cmds.push('php artisan test');
  if (fs.existsSync(path.join(dir, 'go.mod'))) cmds.push('go test ./...');
  if (fs.existsSync(path.join(dir, 'Makefile'))) cmds.push('make (lihat Makefile)');
  return cmds;
}
export function detectServices(target, sh, servicesDir) {
  const out = (r) => (r.stdout || '').trim();
  const dir = path.join(target, servicesDir);
  if (!fs.existsSync(dir)) return { layout: 'single', services: [], skipped: [], worktrees: [] };
  const services = []; const skipped = []; const worktrees = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const p = path.join(dir, d.name);
    if (!fs.existsSync(path.join(p, '.git'))) { skipped.push(d.name); continue; }
    // Worktree (`.git` berupa berkas yang menunjuk .../worktrees/<nama>) adalah salinan kerja repo lain, bukan service.
    if (fs.statSync(path.join(p, '.git')).isFile() && /[\\/]worktrees[\\/]/.test(fs.readFileSync(path.join(p, '.git'), 'utf8'))) { worktrees.push(d.name); continue; }
    const br = out(sh('git', ['symbolic-ref', '--short', '-q', 'HEAD'], p)) || 'UNKNOWN';
    const remote = out(sh('git', ['remote', 'get-url', 'origin'], p)).replace(/\/\/[^@/]+@/, '//') || '-';
    services.push({ name: d.name, stack: detectStack(p), branch: br, remote, commands: detectCommands(p) });
  }
  return { layout: services.length ? 'multi-repo' : 'single', services, skipped, worktrees };
}
