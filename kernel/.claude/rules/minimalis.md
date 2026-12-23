# Minimalis: ambil yang terkecil

Sebelum menulis kode atau menambah dependency, berhenti di anak tangga pertama yang cukup:

- M-01. Perlu ada? (tugas mana di `plan.md`?) Tidak ada → jangan dibuat.
- M-02. Sudah ada di codebase? Cari dulu, pakai ulang.
- M-03. Cukup dengan stdlib bahasa?
- M-04. Cukup dengan fitur native framework/platform?
- M-05. Cukup dengan dependency yang sudah terpasang?
- M-06. Cukup dengan satu fungsi kecil?
- M-07. Terakhir: kode minimum. Dependency baru butuh alasan tertulis (S-03).

Tanpa abstraksi untuk satu pemakaian, tanpa konfigurasi yang tak diminta.

Saat mengubah kode:

- M-08. Hapus dulu, baru tambah. Buang yang jadi tidak perlu karena tugas ini. Kode mati di luar tugas hanya dilaporkan. Tidak berlaku untuk skema dan data.
- M-09. Hemat bukan jalan pintas. Sebab diperbaiki, bukan gejalanya. Validasi, otorisasi, penanganan error, aksesibilitas, dan test tetap ada.
- M-10. Function baru punya satu kalimat tujuan. Dokumentasi function lama dicocokkan dengan kodenya sebelum diubah; bila berbeda, tanyakan mana yang benar.
- M-11. Komentar hanya untuk alasan yang tidak terbaca dari kode: satu baris, objektif, singkat.
