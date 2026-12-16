---
name: belajar
description: Review belajar dari sesi ini — simpan fakta awet ke memori, perbaiki atau buat skill dari cara kerja yang berhasil dan koreksi user. Pakai saat menutup topik, sebelum /compact atau /summarize, langsung setelah user mengoreksi cara kerja agent, dan saat user menulis "ingat: …", "ingat user: …", "lupakan …", atau "ringkas memori".
---
# Belajar dari sesi

Tinjau percakapan sesi ini. Simpan hanya yang **ada buktinya** di percakapan (pesan user atau hasil tool yang bisa ditunjuk). Ragu = jangan simpan: fakta salah menyesatkan semua sesi berikutnya. "Tidak ada yang perlu disimpan" boleh, tapi bukan jawaban bawaan.

## 1. Pilih tempat (satu fakta, satu tempat)
| jenis | tempat |
|---|---|
| siapa user dan cara kerjanya (bahasa, gaya jawab, preferensi format, kebiasaan review) | `~/.harness/USER.md` |
| fakta project: konvensi, jebakan tool, keputusan lintas topik, alamat/branch penting | `docs/memory/MEMORY.md`, atau simpul `docs/memory/f/<slug>.md` bila memori sudah dipecah (bagian 2b) |
| cara kerja berulang: langkah, perintah, urutan, jebakan suatu jenis tugas | skill proyek (bagian 3) |
| fakta kode satu service | `docs/knowledge/<svc>/` (skill `bootstrap`) |

## 2. Memori
- Pemicu langsung: "ingat: <fakta>" → `MEMORY.md`, "ingat user: <fakta>" → `USER.md`, "lupakan <kata>" → hapus baris yang cocok (lebih dari satu → tanya). Tidak perlu meninjau sesi; tulis lalu balas satu baris.
- Berkas masih format 1.x (entri dipisah `§`) → `node .claude/hooks/harness.mjs memori --rapikan` dulu (aturan B-07).
- Satu baris per fakta, diawali `- `. Tanpa tanggal, tanpa cerita.
- Fakta lama yang salah: **ubah di tempat**, jangan tambah baris "UPDATE".
- Batas `MEMORY.md` 3.000 dan `USER.md` 1.500 karakter (guard menolak bila lewat; pesan guard menyebut kelebihan dan baris kandidat). Penuh: **jangan memotong kalimat sampai muat**. Urutan:
  1. Fakta bertanggal atau riwayat ("2026-11-18 staging dimigrasi …") → topiknya, atau `docs/knowledge/<svc>/` bila masih berlaku.
  2. Fakta khusus satu service → `docs/knowledge/<svc>/`.
  3. Fakta yang mirip → gabungkan jadi satu baris. Yang sudah tidak berlaku → hapus.
  Cek: `node .claude/hooks/harness.mjs memori` (karakter dan kandidat).
- Jangan simpan: hal sekali pakai, narasi tugas, isi berkas yang mudah dibaca ulang, secret.

## 2b. Memori berjaringan (bila `docs/memory/f/` ada)
`MEMORY.md` disusun dari simpul; jangan diedit langsung (guard menolak). Ganti langkah bagian 2 dengan:
- Fakta baru → `docs/memory/f/<slug-pendek>.md`:
  ```
  ---
  tag: [<service>, <kata kunci>]
  asal: <YYYY-MM-DD/slug topik sesi ini>
  kuat: 1
  dipakai: <YYYY-MM-DD hari ini>
  ringkas: <satu kalimat ≤ 100 karakter untuk MEMORY.md>
  ---
  <satu fakta, tanpa tanggal, tanpa cerita>

  Terkait: [[<simpul lain>]], [[knowledge:<svc>]], [[topik:<tanggal>/<slug>]]
  ```
  Cek dulu `node .claude/hooks/harness.mjs ingat <kata>`: fakta yang sudah ada → ubah simpulnya, jangan buat kembar.
- Target isi satu fakta ≤ 400 karakter. Simpan bukti, langkah panjang, dan riwayat di topik. Rujuk melalui `Terkait: [[topik:<tanggal>/<slug>]]`.
- Target `ringkas:` ≤ 100 karakter dalam satu kalimat (subjek → aturan atau aksi). Hilangkan nomor PR, tanggal, dan nama orang kecuali merupakan inti fakta.
- "ringkas memori" → jalankan `node .claude/hooks/harness.mjs memori` dan catat jumlah simpul serta karakter working set sebelum perubahan. Periksa semua simpul karena laporan hanya menampilkan contoh.
  1. Lengkapi `ringkas:` yang kosong dan pendekkan yang > 100 karakter. Ubah hanya field ini dulu.
  2. Untuk isi > 400 karakter, cek tautan `[[topik:<tanggal>/<slug>]]` dan keberadaan folder `docs/topics/<tanggal>/<slug>/`. Jika ada, pastikan bukti dan riwayat tersimpan di sana sebelum memadatkan isi ke ≤ 400 karakter. Pertahankan fakta, perintah, peringatan, dan tautan.
  3. Isi > 400 karakter tanpa rujukan topik yang masih ada jangan diubah. Sebutkan slug dan tanya user apakah rincian perlu dipindah ke `docs/knowledge/<svc>/` atau dibiarkan. Field `asal:` saja tidak cukup.
  4. Jika berkas akan melebihi batas keras 1.000 karakter, simpan rincian di topik atau knowledge dan sisakan fakta beserta rujukan di simpul. Tanpa rujukan topik yang ada, tunda penulisan sampai user menyetujui pemindahan.
  5. Tinjau `git diff -- docs/memory/f`, lalu jalankan `node .claude/hooks/harness.mjs memori --bangun`. Laporkan jumlah ringkasan ditambah dan dipendekkan secara terpisah, slug isi yang dipadatkan dan yang dilewati, serta working set sebelum → sesudah (simpul dan karakter).
- `Terkait:` hanya untuk hubungan yang jelas dari isi (fakta yang saling menjelaskan, service yang sama). Tidak ada → tanpa baris itu.
- Simpul teratas dari `ingat` dikuatkan otomatis saat `topic close`. Simpul lain yang dipakai di sesi ini dan terbukti benar (dibaca dari working set atau berkasnya) → `memori --pakai <simpul>`.
- Guard menolak simpul baru atau simpul yang bertambah panjang melewati `ringkas:` 100 atau isi 400 karakter: padatkan dulu, bukti panjang ke topik.
- "lupakan <kata>" → `memori --hapus <simpul>` (lebih dari satu cocok → tanya).
- Selesai menulis → `node .claude/hooks/harness.mjs memori --bangun`. Batas 3.000 berlaku ke working set, bukan jumlah simpul; simpul maks 1.000 karakter.

## 3. Skill dari pengalaman
Sinyal: teknik/perbaikan/jalan keluar galat yang tidak sepele, alur multi-langkah yang akan terulang, user mengoreksi gaya/format/cara kerja ("jangan begitu lagi").
Urutan:
1. Perbaiki skill yang sedang dipakai atau yang paling dekat (`ls .claude/skills/`). Baca dulu sebelum mengubah.
2. Tambah bagian ke skill payung yang sudah ada.
3. Baru buat skill baru bila tidak ada yang cocok: `.claude/skills/<nama-pendek>/SKILL.md`.
Pelajaran yang sama dua kali = satu aturan. Skill bawaan harness (`topic`, `summarize`, `remap`, `bootstrap`, `belajar`, `antislop*`) tidak diubah (guard menolak).

Format skill baru:
```
---
name: <nama-pendek>
description: <≤ 160 karakter: apa, dan "Pakai saat …">
asal: belajar
dibuat: YYYY-MM-DD
---
# <Judul>
## Kapan dipakai
## Langkah
## Jebakan
## Verifikasi
```
Maks ±6.000 karakter. Tanpa secret, tanpa data produksi.

## 4. Lapor
Untuk "ringkas memori", ikuti laporan bagian 2b. Untuk permintaan lain, gunakan satu baris: "belajar: memori +N, user +N, skill <nama> (baru/diperbarui)" atau "belajar: tidak ada yang disimpan".
