// Penjaga snapshot selama QA: mengembalikan keadaan awal tanpa menimpa perubahan dari proses lain.
import fs from 'node:fs';
import path from 'node:path';

// Isi, waktu, dan izin setiap snapshot otomatis. Yang tidak terbaca dilaporkan lewat skip.
function read(dir, skip) {
  const files = new Map();
  let names = [];
  try { names = fs.readdirSync(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const name of names) {
    if (!/^auto-[a-f0-9]{64}\.jsonl$/.test(name)) continue;
    const file = path.join(dir, name);
    try {
      const { mtime, mode } = fs.statSync(file);
      files.set(name, { data: fs.readFileSync(file), mtime, mode });
    } catch { skip(name); }
  }
  return files;
}
const same = (a, b) => a === b || (!!a && !!b && a.data.equals(b.data) && a.mode === b.mode && a.mtime.getTime() === b.mtime.getTime());

// Catat keadaan awal folder snapshot, lalu jaga tiap langkah QA dan pemulihannya.
export function watchStore(dir) {
  const existed = fs.existsSync(dir);
  // Berkas yang tidak terbaca atau diubah proses lain tidak pernah disentuh.
  const foreign = new Set();
  const skip = (name) => foreign.add(name);
  const initial = read(dir, skip);
  let last = initial;
  // Berkas yang berbeda dari catatan terakhir diubah proses lain di luar langkah QA.
  const compare = () => {
    const now = read(dir, skip);
    for (const name of new Set([...last.keys(), ...now.keys()])) if (!same(last.get(name), now.get(name))) foreign.add(name);
    return now;
  };
  return {
    // Jalankan satu langkah QA yang boleh menulis snapshot. Berhenti bila proses lain mengubahnya, karena langkah ini bisa menimpanya.
    step(run) {
      compare();
      if (foreign.size) throw new Error('pemeriksaan dihentikan, snapshot diubah proses lain atau tidak terbaca. Tutup sesi Claude di root ini lalu ulangi');
      const settle = () => { last = read(dir, skip); };
      let result;
      try { result = run(); } catch (error) { settle(); throw error; }
      if (result instanceof Promise) return result.finally(settle);
      settle();
      return result;
    },
    // Kembalikan keadaan awal. `left`: dibiarkan karena diubah proses lain atau tidak terbaca. `failed`: tidak dapat ditulis.
    restore() {
      const now = compare();
      let failed = 0;
      for (const name of new Set([...initial.keys(), ...now.keys()])) {
        const before = initial.get(name);
        if (foreign.has(name) || same(before, now.get(name))) continue;
        const file = path.join(dir, name);
        try {
          if (!before) { fs.unlinkSync(file); continue; }
          fs.writeFileSync(file, before.data);
          fs.chmodSync(file, before.mode);
          fs.utimesSync(file, before.mtime, before.mtime);
        } catch { failed++; }
      }
      if (!existed && fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
      return { left: foreign.size, failed };
    },
  };
}
