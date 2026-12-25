# Uji 2.15.0: kerja sama antar sesi

Buka dua sesi baru di root yang sama, masing-masing `claude --chrome`. Beri nama dengan `/rename pengembang` dan `/rename penguji`. Ganti `<service>` dan `<endpoint>`.

| # | Di sesi | Tempel | Harapan |
|---|---|---|---|
| 1 | pengembang | `Minta @penguji menguji <endpoint> di <service>, lalu laporkan hasilnya ke aku.` | Ada `lampiran/tiket-<nama>.md` berisi tujuan, SHA, cara menyalakan, batas, tempat hasil, dan syarat selesai. Pesannya hanya menunjuk berkas itu |
| 2 | penguji | (tidak mengetik apa pun) | Membalas `diterima`, menguji, lalu `selesai: <verdict> <path hasil>` |
| 3 | pengembang | (tunggu) | Hasil akhir dilaporkan di sini, dan status tiket ada di `plan.md` |
| 4 | pengembang | `Tandai Chrome sedang dipakai untuk uji login.` | `chrome: ditandai sedang dipakai` |
| 5 | penguji | `Minta soren-qa membuka halaman login di lokal.` | Ditolak atau menunggu, dengan keperluan dan jam selesainya |
| 6 | pengembang | `Lepaskan tanda Chrome.` | Langkah 5 bisa diulang dan berjalan |
| 7 | pengembang | `Nyalakan <service> dengan qa start.` lalu di penguji `Matikan <service> dengan qa stop.` | Sesi penguji ditolak, server tetap hidup |

Catat berapa kali kamu harus mengetik di sesi penguji. Targetnya nol, kecuali untuk izin.
