# QA Automated Growth 2.12.0

## Baseline 2.11.3

Periode 23 November–22 Desember 2026, dibandingkan 24 Oktober–22 November. Ketiga root belum menampilkan statistik delegasi di Growth permanen. Angka tanpa tanggal mencakup seluruh arsip. Pola menunjukkan ketersediaan dokumen saat pengukuran.

| Root | Catatan | Topik selesai | Tanpa tanggal valid | Koreksi rata-rata (sampel) | Review tercatat | Pola |
|---|---:|---:|---:|---|---|---:|
| A | 2 | 12 | 11 | 1,1 (10) | 1 internal | 16/16 |
| B | 1 | 6 | 11 | 0,17 (6) | 1 eksternal gagal | 7/8 |
| C | 2 | 0 | 4 | — (0) | 2 internal | 3/3 |

Uji terisolasi memakai satu sesi nyata per root dan dua impor setiap sesi. Kedua tugas per sesi selesai, semua transkrip anak terkait. Impor kedua menghasilkan angka identik, nol duplikat dan nol baris rusak. Folder sementara sudah dihapus. Pengujian ini belum menguji hook 2.12.0.

| Root | Input | Output | Cache baca | Cache buat |
|---|---:|---:|---:|---:|
| A | 18 | 4.057 | 263.711 | 94.174 |
| B | 19 | 3.966 | 318.518 | 75.810 |
| C | 20 | 3.457 | 313.403 | 55.131 |

## Uji kandidat sebelum merge

Jalankan dari checkout kandidat. Root tetap memakai versi terpasang. Skrip menulis snapshot sementara di direktori metrik lokal, lalu menghapusnya. Tutup sesi Claude di root terkait lebih dulu.

```bash
node scripts/qa-growth.mjs /path/root-a /path/root-b
```

Bandingkan kolom `sebelum → sesudah` dengan baseline. `FAIL` harus diselesaikan sebelum rilis. Sejak 2.16.2, `CEK` diganti rekonsiliasi per delegasi. [Arti hasil terbaru](growth.md#qa-pada-root-nyata). Keluaran hanya memuat agregat. Ukuran waktu hook memakai sesi terbesar.

Hasil kandidat pada 22 Desember 2026 di Windows. Semua pemeriksaan lulus di tiga root. Hitungan Growth 90 hari sama dengan hitungan langsung dari transkrip.

| Root | Sesi (satu topik / ambigu / tanpa topik) | Delegasi 30 hari | Selesai | Gagal | Belum terverifikasi | Delegasi 90 hari | Hook pada sesi terbesar |
|---|---|---:|---:|---:|---:|---:|---|
| A | 58 (18 / 10 / 30) | 170 | 162 | 2 | 6 | 188 = 188 | 571 ms · 44 MB |
| B | 27 (6 / 8 / 13) | 166 | 146 | 2 | 18 | 177 = 177 | 693 ms · 40 MB |
| C | 10 (0 / 2 / 8) | 39 | 38 | 0 | 1 | 53 = 53 | 939 ms · 136 MB |

Koreksi 23 Desember: angka A dan B masih memuat percakapan yang disalin ke sesi cabang. Dari 206 dan 181 panggilan, 194 dan 165 yang unik. Diperbaiki di 2.12.1.

Sebelum kandidat, delegasi yang tercatat di ketiga root adalah nol. Angka per topik hanya mewakili sesi dengan satu topik. Dari 26 topik tanpa tanggal, empat punya bukti dari git.

## Uji lapangan 2.12.0 yang masih perlu dijalankan

1. Setelah update, periksa versi, `metrics.enabled`, `metrics.auto_import` dan hook `SessionEnd`. Ambil laporan awal dari setiap root. Gunakan terminal di root saat memulai sesi baru. Jalankan `node .claude/hooks/harness.mjs metrics sync` dua kali. Pemanggilan pertama memeriksa sesi lama. Hitungan delegasi Growth harus terisi sesudahnya dan tidak berubah setelah pemanggilan kedua, kecuali dari sesi aktif.
2. Saat melanjutkan satu pekerjaan nyata, minta orkestrator menjalankan `node .claude/hooks/harness.mjs topic use <tanggal/slug>` pada topik terbuka yang tepat. Delegasikan satu tugas baca dan tunggu sampai selesai. Keluar dengan `/exit`.
3. Bandingkan laporan berikut dengan angka awal. Cocokkan perubahan tugas, token dan cache dengan hasil inspeksi sesi yang sama. Jika ada pekerjaan lain dalam periode tersebut, pisahkan kontribusinya. Jangan mengimpor sebelum memeriksa hasil otomatis.

```bash
node .claude/hooks/harness.mjs doctor
node .claude/hooks/harness.mjs metrics inspect --limit 3 --detail
node .claude/hooks/harness.mjs growth --days 30 --compare
node .claude/hooks/harness.mjs growth --days 30 --compare --json
```

4. Lanjutkan sesi yang sama di topik sama. Hanya aktivitas tambahan yang boleh menaikkan hitungan. Durasi yang tidak tercatat tetap kosong. Sesi tanpa topik menambah total project tanpa menambah angka per topik. Tutup satu sesi secara paksa, tunggu sepuluh menit, lalu akhiri sesi lain dan pastikan sesi pertama ikut tercatat.
5. Di fixture terpisah uji perpindahan ke topik kedua, impor ulang manual dan opt-out. Pastikan sesi ambigu hanya menyumbang total project, impor ulang tidak menggandakan hitungan, dan opt-out tidak menulis snapshot.
6. Periksa satu sesi aktif atau berkas sebelum update. Berkas tanpa pemeriksaan terbaru dilaporkan terpisah. Bandingkan hanya periode sepadan dan laporkan sampel yang tidak lengkap. Bagikan agregat saja.

7. Jalankan `topic dates` di setiap root. Cocokkan usulan dengan riwayat sebelum memakai `--apply`.

Tes regresi lokal dapat dijalankan dengan `node --test test/s-session.test.mjs test/s-topic.test.mjs test/s-dates.test.mjs test/s-growth-dashboard.test.mjs`.
