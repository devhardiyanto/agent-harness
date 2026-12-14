import test from 'node:test';
import assert from 'node:assert/strict';
import { project, wr, hx, sh, jr } from './helpers.mjs';

test('R-05 setiap laporan membaca tiap simpul dan MEMORY.md paling banyak sekali', () => {
  const root = project({ v1: true });
  wr(root, 'docs/memory/f/satu.md', 'Fakta pertama.');
  wr(root, 'docs/memory/f/dua.md', 'Fakta kedua.');
  assert.equal(hx(root, 'memori', '--bangun').status, 0);
  // Hitung pembacaan selama satu proses CLI tanpa menambahkan opsi ke kernel terpasang.
  wr(root, 'reads.cjs', `
    const fs = require('node:fs');
    const path = require('node:path');
    const read = fs.readFileSync;
    const counts = {};
    fs.readFileSync = function (file, ...args) {
      if (typeof file === 'string' && file.startsWith(path.join(process.cwd(), 'docs', 'memory') + path.sep)) {
        const name = path.basename(file);
        counts[name] = (counts[name] ?? 0) + 1;
      }
      return read(file, ...args);
    };
    process.on('exit', () => fs.writeFileSync('reads.json', JSON.stringify(counts)));
    process.env.CLAUDE_PROJECT_DIR = process.cwd();
  `);
  for (const cmd of ['doctor', 'growth', 'memori']) {
    const result = sh(process.execPath, ['--require', './reads.cjs', '.claude/hooks/harness.mjs', cmd], root);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const counts = jr(root, 'reads.json');
    for (const file of ['satu.md', 'dua.md']) assert.equal(counts[file], 1, cmd + ' ' + file);
    assert.equal(counts['MEMORY.md'] ?? 0, cmd === 'growth' ? 0 : 1, cmd);
  }
});
