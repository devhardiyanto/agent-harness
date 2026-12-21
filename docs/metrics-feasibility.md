# M-0 · Kelayakan sumber data Growth

Jalankan dari repo installer untuk setiap root yang ingin diperiksa. Gunakan Node 22 atau 24. Skrip berdiri sendiri, tidak memerlukan instalasi atau update project.

```sh
node scripts/inspect-metrics.mjs /path/project
node scripts/inspect-metrics.mjs /path/project --transcript /path/sesi.jsonl
node --test test/m0.test.mjs
```

Skrip hanya membaca sumber lokal dan mencetak satu objek JSON berisi hitungan. Ia tidak membaca riwayat Git, membuka koneksi jaringan, menulis cache, atau menyalin isi berkas ke laporan. Direktori, slug, kode, percakapan, dan nama agent tidak dicetak. Gunakan root dan berkas biasa tanpa symlink. Jalankan pada salinan stabil selama inspeksi.

Pilih transkrip project yang bersangkutan secara eksplisit. Opsi `--transcript` dapat diulang. Path yang sama setelah normalisasi dihitung satu kali. Tidak ada pencarian otomatis di direktori pengguna. Periksa izin sebelum membaca atau membagikan data. Untuk menguji format transkrip, cukup bagikan angka agregat.

## Cara membaca hasil

- `topics` menghitung folder per tanggal, metadata, topik selesai, tanggal tutup berformat YYYY-MM-DD, rencana, header tabel agent, rangkuman, dan nilai koreksi numerik.
- `reports` menghitung laporan review dan audit, laporan tuntas, entri temuan, laporan tugas, dan pasangan berkas patch yang namanya cocok.
- `knowledge` menghitung service unik dalam konfigurasi dan dokumen summary serta patterns yang tidak kosong.
- `state` menghitung entri review, simpul yang menunggu pencatatan pemakaian, dan berkas fakta.
- `transcript` menghitung kemunculan struktur event, termasuk identitas, sesi, pemanggilan agent, edit, hasil tool, status, durasi, dan field token. Jumlah field token tidak sama dengan jumlah token.
- `skipped` menunjukkan path yang tidak aman atau salah tipe, ukuran berlebih, kegagalan baca, dan data rusak. Pemeriksaan berbeda dapat melewati path yang sama lebih dari sekali.

Nilai `null` berarti sumber opsional belum tersedia. Nol pada hitungan berkas berarti tidak ditemukan berkas yang sesuai di snapshot. Pastikan checkout lengkap dan periksa `skipped` sebelum menyimpulkan cakupan. Dokumen yang dibaca serta setiap baris JSONL dibatasi 4 MiB. Root atau transkrip eksplisit yang tidak bisa diakses menghasilkan exit 1 tanpa mencetak path.

## Kelayakan dan batas interpretasi

| Ukuran | Bukti yang tersedia | Bukti tambahan |
|---|---|---|
| Topik selesai | Status di topic.md atau summary.md | Periode perlu tanggal penutupan yang sah |
| Ketepatan spesialis | Tabel penugasan, event edit, identitas agent | Hubungkan edit yang berhasil dengan tugas dan bidang service |
| Intervensi | Kandidat pesan user, hasil tool dipisahkan | Saring pesan otomatis, kaitkan topik lintas sesi dan kecualikan permintaan pertama |
| Timeout dan biaya | Field status, durasi, input dan output token | Pastikan definisi event terminal dan deduplikasi hasil berulang |
| Temuan review | Jumlah temuan di laporan yang tersisa | Review ulang dapat menimpa laporan sebelumnya |
| Presisi | Keputusan di rencana dapat diperiksa manual | Hubungkan setiap keputusan dengan temuan dan buktinya |
| Masalah lolos | State review terbatas per commit | Tautkan koreksi lanjutan ke review dan verifikasi ruang lingkupnya |
| Fakta ditemukan | Daftar recall sementara | Daftar dikosongkan saat tutup topik, riwayat lengkap perlu event baru |
| Fakta digunakan tepat | Berkas fakta | Perlu fakta acuan dan bukti penerapan |
| Cakupan pola | patterns.md terisi per service | Pastikan isi sesuai kondisi service sekarang |
| Kepatuhan pola | Dokumen pola dan laporan spesialis | Periksa diff terhadap rujukan baris dan putusan reviewer |
| Draf | Pasangan laporan dan patch | Konfirmasi hasil tes setelah penerapan |
| Keputusan draf | Catatan di plan.md bila tersedia | Bedakan dipakai utuh, direvisi, dan dibuang dengan bukti |

Fixture sintetis memverifikasi format, pembacaan tanpa mutasi, perlindungan symlink, dan penanganan input rusak. Kecocokan versi transkrip, kelengkapan event subagent, dan biaya pembacaan harus diukur lagi pada mesin pengguna. Data historis yang hilang tetap berstatus belum diketahui.
