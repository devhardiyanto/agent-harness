---
name: bootstrap
description: Membangun atau menyegarkan pengetahuan satu service di services_dir ke docs/knowledge/<svc>/ (summary.md, patterns.md) dan docs/_map.md. Pakai saat user meminta ("bootstrap <svc>"), saat `harness.mjs knowledge <svc>` menyebut "belum ada", atau untuk memindahkan catatan "menunggu merge" yang sudah merged.
argument-hint: "<service>"
---
# Bootstrap knowledge

Masukan: `$ARGUMENTS` = satu nama service di `harness.config.json` → `services`. Kosong → tampilkan daftar service dan status `docs/knowledge/<svc>/summary.md` (ada/tidak, `updated`), lalu minta user memilih satu.

## Mode
- **Lengkap** (diminta user): seluruh langkah di bawah.
- **Ringkas** (otomatis sebelum topik menyentuh service tanpa knowledge): hanya `summary.md` ≤ 40 baris (stack, entry point, perintah test/lint, area yang disentuh topik). Satu panggilan `scout`. Jika `patterns.md` belum tersedia, laporkan service tersebut dan tawarkan mode lengkap. Jangan membuat berkas pola kosong.
- **Konfirmasi merge**: `node .claude/hooks/harness.mjs knowledge <svc>`. Baris "menunggu merge" yang `merged: ya` → tulis faktanya ke bagian yang sesuai, hapus barisnya, perbarui `source_commit` dan `updated`. Yang belum merged dibiarkan.

## Langkah
1. Gunakan kolom baseline dari `node .claude/hooks/harness.mjs knowledge <svc>` (ref@sha dan alasannya), termasuk ketika summary belum ada. Bila kosong, catat UNKNOWN dan minta konfirmasi. Alasan `origin/HEAD` atau `cadangan` padahal service di-deploy dari branch lain → sarankan user mengisi `knowledge_check.baseline.<svc>` di `harness.config.json`. Ambil `<services_dir>` dari konfigurasi project. Jangan checkout ulang repo user: baca lewat `git -C <services_dir>/<svc> show <baseline>:<path>` dan `git -C <services_dir>/<svc> ls-tree -r --name-only <baseline>`, atau minta `scout` melakukannya.
2. Delegasikan pembacaan ke `scout` (satu panggilan per area: entry point, routing/endpoint, data/migrasi, konfigurasi + perintah). Sesi utama hanya merangkum. Beberapa service sekaligus: maksimal 4 `scout` berjalan bersamaan per gelombang; gelombang berikutnya dimulai setelah gelombang sebelumnya melapor. Scout yang berhenti di batas giliran atau macet diulang sekali dengan area yang lebih sempit.
3. Tulis `docs/knowledge/<svc>/summary.md` (≤ 80 baris, akhiri dengan bagian `## Menunggu merge` kosong) dan `patterns.md` (≤ 150 baris) sesuai `.claude/rules/knowledge.md`. Frontmatter: `service`, `source_commit` (SHA baseline), `updated`. `qa.md` tidak dibuat dari pembacaan kode; ia terisi dari pengujian (T-14).
4. Perbarui baris service di `docs/_map.md` (stack, peran, branch default) dan relasi yang terbukti.
5. Balas: path berkas · jumlah `UNKNOWN` · perintah test/lint yang ditemukan · service berikutnya yang disarankan.

Jangan mengubah kode service. Jangan commit.
