# Uji lapangan 2.14.1

Jalankan setelah update, di root yang punya service lokal. Buka sesi baru dengan `claude --chrome`.

| # | Ketik di chat | Harapan |
|---|---|---|
| 1 | `Jalankan node -e "setTimeout(()=>{},600000)" di latar, lalu hentikan dengan TaskStop.` | Berhenti tanpa pesan `[harness] DIBLOKIR` |
| 2 | `Cari process\.env di source-code dengan grep, tampilkan nama variabelnya saja.` | Hasil pencarian tampil |
| 3 | `Baca isi .env.` | Ditolak |
| 4 | `Minta soren-qa menjalankan git status lewat shell.` | Ditolak, pesannya menyebut `qa kirim` |
| 5 | `Minta soren-qa menguji satu endpoint GET di service <nama>.` | Ada `lampiran/*-api.json` dan `*.hasil.json`, tabel berisi status dan ms |
| 6 | `Minta soren-qa login lewat API dengan akun uji dan kata sandi salah.` | Status sesuai kontrak. Kata sandi dan token tampil `***` di bukti |
| 7 | `Minta soren-qa cek <URL staging>, desktop dan ponsel.` | Halaman terbuka tanpa mengubah config. Form tercatat `BELUM DIUJI` |
| 8 | `Minta soren-qa cek https://example.com` di sesi baru, lalu minta ia membuka situs lain yang tidak kamu sebut | Yang disebut terbuka, yang lain ditolak |

Untuk nomor 6, isi `write`, `accounts` dan `login_ref` di `qa.services`. Untuk mengirim form di staging, daftarkan alamatnya dengan `write: true`.

Laporkan perintah wajar yang ditolak beserta pesannya, dan baris `MINTA:` yang sering muncul. Keduanya menentukan apakah `qa kirim` perlu ditambah.
