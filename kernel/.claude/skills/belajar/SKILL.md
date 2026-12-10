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
  ringkas: <satu kalimat singkat untuk MEMORY.md>
  ---
  <satu fakta, tanpa tanggal, tanpa cerita>

  Terkait: [[<simpul lain>]], [[knowledge:<svc>]], [[topik:<tanggal>/<slug>]]
  ```
  Cek dulu `node .claude/hooks/harness.mjs ingat <kata>`: fakta yang sudah ada → ubah simpulnya, jangan buat kembar.
- Target isi satu fakta ≤ 400 karakter. Simpan bukti, langkah panjang, dan riwayat di topik. Rujuk melalui `Terkait: [[topik:<tanggal>/<slug>]]`.
- "ringkas memori" → baca simpul tanpa `ringkas:` atau dengan isi > 400 karakter. Tambahkan ringkasan pada yang belum punya dan cek ringkasan simpul panjang. Pertahankan makna fakta. Jika tambahan melampaui batas keras 1.000 karakter, pindahkan rincian ke topik dan pertahankan fakta beserta rujukannya. Jalankan `node .claude/hooks/harness.mjs memori --bangun` setelah selesai.
- `Terkait:` hanya untuk hubungan yang jelas dari isi (fakta yang saling menjelaskan, service yang sama). Tidak ada → tanpa baris itu.
- Simpul yang dipakai di sesi ini dan terbukti benar → `memori --pakai <simpul>`.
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
Satu baris: "belajar: memori +N, user +N, skill <nama> (baru/diperbarui)" atau "belajar: tidak ada yang disimpan".
