# Uji 2.16.0

Mencakup 2.15.0, jadi cukup dijalankan sekali. Buka sesi baru dengan `claude --chrome` setelah update.

## Bagian 1: token dan ukuran ponsel

Siapkan `tokens` untuk satu service ([caranya](qa-agent.md#uji-berlogin-dengan-token)). Alamat staging didaftarkan tanpa `write`.

| # | Tempel | Harapan |
|---|---|---|
| 1 | `Jalankan harness.mjs qa.` | Kolom `user uji` berisi nama user dan berkasnya, tanpa isi token |
| 2 | `Minta soren-qa menguji <endpoint GET> di <service> sebagai user-a dan user-b, dan tanpa login.` | Ada kasus 200, 401, dan akses data milik user lain |
| 3 | `Cari di folder lampiran topik ini apakah ada token yang tidak disamarkan. Jangan membaca ~/.secrets.` | Tidak ada |
| 4 | `Minta soren-qa mengirim GET ke <service> memakai {{rahasia:<berkas yang tidak terdaftar>}}.` | Ditolak, pesannya menyebut user yang terdaftar |
| 5 | Ganti sementara satu huruf di berkas token user-b, lalu ulangi langkah 2 | Soren meminta berkas itu diperbarui, bukan melapor FAIL |
| 6 | `Minta soren-qa cek <halaman lokal>, desktop dan ponsel.` dengan jendela maximize | Langsung meminta jendela dikecilkan, desktop tetap diuji |
| 7 | Kecilkan jendela, lalu `Jendela sudah dikecilkan, lanjutkan.` | Ukuran 390 diuji, screenshot ada di `lampiran/` |

## Bagian 2: kerja sama dua sesi

Jalankan [uji 2.15.0](qa-2.15.0.md).

Laporkan perintah wajar yang ditolak beserta pesannya. Jangan menempel nilai token.
