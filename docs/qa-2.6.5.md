# Uji konsistensi 2.6.5

## Review di repo installer

Gunakan Node 22 atau 24, Git dan GitHub CLI. Jalankan dari checkout kandidat rilis atau tag `v2.6.5`. Tes membuat repo sementara, memakai remote Git lokal dan CLI review tiruan. Tidak perlu dependency tambahan.

```sh
git rev-parse HEAD
node --version
npm run test:consistency
npm test
node scripts/check-repo.mjs
```

Ketiga perintah pemeriksaan harus selesai dengan exit 0. Uji terfokus juga dijalankan oleh suite lengkap.

| Area | Bukti yang dicari |
|---|---|
| H-05, H-06 | Service baru di apps terdeteksi. Rule khusus tetap utuh. JSON rusak atau tipe salah ditolak dengan nama field. |
| H-07 | Slug sama pada dua tanggal memerlukan ID lengkap. Tutup, buka dan tutup lagi menghasilkan satu baris indeks dengan tanggal terakhir. |
| H-08, H-09 | CLI gagal menghasilkan 1. Temuan cacat menghasilkan 2 tanpa crash. Daftar kosong valid menghasilkan 0. Laporan legacy tetap menunjukkan kegagalan. |
| H-11, H-14 | Penanda akun tanpa helper belum cukup. Opsi `--no-pull` hanya melewati pull installer. |
| H-12, H-13 | Baseline tersedia sebelum bootstrap bila ada ref valid. Unknown tetap unknown setelah cache parsial. Koreksi kosong tidak masuk rata-rata. |
| H-15 | Periksa kasus diff kosong dengan perubahan hanya di staged. Tes menguji perintah dan panduan. Kepatuhan reviewer perlu diamati saat QA. |

### Prompt untuk review independen

> Review Paket J terhadap v2.6.4. Gunakan ROADMAP.md bagian J dan docs/qa-2.6.5.md. Jangan ubah kode, push, atau menjalankan update. Baca diff tiap modul dan jalankan tes di repo installer. Periksa kompatibilitas CLI, laporan gagal, perubahan staged, data yang dilewati, serta apakah ada tes lama yang hilang setelah pemisahan. Laporkan temuan dengan severity, path:baris, bukti reproduksi dan saran. Pisahkan hal yang belum diuji dari hasil lulus.

## Setelah rilis, uji satu root dahulu

Di checkout installer yang sudah diperbarui, pastikan `VERSION` sesuai rilis. Di root project, periksa branch dan status Git. Contoh berikut memakai Git Bash.

```sh
git status --short --branch
node .claude/hooks/harness.mjs update --dry-run
```

Periksa benturan dan `update.autoPush` sebelum lanjut. Update nyata bisa pindah branch, menyinkronkan origin, membuat commit dan melakukan push jika diaktifkan. Jalankan hanya bila root siap.

```sh
node .claude/hooks/harness.mjs update
node -p "JSON.parse(require('fs').readFileSync('.claude/harness.version','utf8')).version"
node .claude/hooks/harness.mjs doctor --json
node .claude/hooks/harness.mjs knowledge
node .claude/hooks/harness.mjs growth
node .claude/hooks/harness.mjs memori
git status --short --branch
```

Target versi 2.6.5. Hentikan perluasan ke root lain bila ada GAGAL atau perubahan tak terduga. Periksa setiap peringatan. Buka sesi baru agar aturan terbaru dimuat. Untuk skrip yang memakai `agy-review`, periksa exit code dan pastikan laporan berasal dari eksekusi saat ini. Tes otomatis tidak mengirim kode project ke layanan eksternal.

## QA lanjutan

Untuk U4 ikuti ROADMAP.md per root. Catat versi, ukuran working set, fakta yang dipakai lintas sesi dan diff simpul sebelum commit. Jangan ulangi pemecahan jika `docs/memory/f/` sudah ada. Simpan bukti project privat di root terkait.
