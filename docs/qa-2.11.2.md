# Paket R · Verifikasi hasil tugas latar

## Yang sudah diuji

Pada v2.11.1, inspeksi awal di tiga project melaporkan 0 hasil akhir dari 280 panggilan. Di project A, parser menerima 33 dari 219 catatan XML antrean. Tidak ada yang cocok dengan peluncuran agen. Dari 186 catatan yang ditolak, 183 memuat `<note>`. Ada tiga penolakan lain yang penyebabnya belum dipastikan.

Pengguna menjalankan salinan sementara hooks v2.11.1 dengan dukungan `<note>` pada tiga root. Tabel ini mencatat hasil uji kandidat sebelum rilis. Nama project, ID sesi, jalur lokal dan isi transkrip tidak disertakan.

| Project | Sesi | Hasil akhir / panggilan | Selesai | Gagal | Belum terverifikasi |
|---|---:|---:|---:|---:|---:|
| A | 20 | 79/80 | 77 | 2 | 1 |
| B | 20 | 137/155 | 135 | 2 | 18 |
| C | 9 | 45/46 | 45 | 0 | 1 |
| Total | 49 | 261/281 | 257 | 4 | 20 |

Cakupan hasil akhir mencapai 92,9%. Sebanyak 98,5% hasil akhir berstatus selesai. Kualitas pekerjaan perlu dinilai terpisah. Angka tersebut hanya pembanding untuk sampel ini. Aktivitas di B berubah selama uji dan C mendapat satu panggilan tambahan. Di A, jumlah panggilan, aktivitas, token, cache dan duplikat identik pada kedua inspeksi.

## Yang masih terbuka

- A memiliki satu notifikasi tanpa ID alat. Pertahankan syarat kecocokan ID.
- B memiliki 18 panggilan tanpa notifikasi yang bisa dipakai dan 16 tanpa transkrip anak terkait. Periksa irisan kedua kelompok per sesi sebelum menarik kesimpulan.
- C memiliki satu panggilan tanpa hasil akhir dan 11 peran tak dikenal. Verifikasi nama historis secara lokal sebelum menambah alias.

## QA setelah rilis

1. Setelah update, pastikan dashboard menampilkan versi 2.11.2 di tiap root. Lakukan inspeksi tanpa impor.

```sh
node .claude/hooks/harness.mjs metrics inspect --limit 20
node .claude/hooks/harness.mjs metrics inspect --limit 20 --detail
```

2. Bila sampel berubah, gunakan `--session` diikuti delapan karakter awal ID sesi yang sama. Periksa alasan penolakan XML sebelum korelasi dan alasan tugas belum terverifikasi sesudah korelasi. Dua catatan enqueue dan remove dapat menghasilkan satu tugas.
3. Cocokkan beberapa status selesai dan gagal dengan hasil asli secara lokal. Periksa juga satu kasus tanpa bukti. Jangan menyalin transkrip ke laporan.
4. Pilih satu sesi yang seluruhnya membahas satu topik. Ikuti [panduan impor](growth.md#inspeksi-sesi-dan-impor). Bandingkan `growth --json` setelah impor pertama dan setelah impor ulang tanpa perubahan data. Jumlah tugas, token dan cache harus stabil.
5. Catat versi, jumlah sesi, cakupan, alasan yang tersisa dan hasil impor ulang sebelum benchmark Paket N. Jika ada selisih, dokumentasikan batas pengukuran.
