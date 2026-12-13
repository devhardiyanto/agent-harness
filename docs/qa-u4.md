# U4 · QA memori lintas project

Membuktikan memori berjaringan tetap utuh dan berguna lintas sesi di root nyata, sebelum refaktor Paket K. Jalankan di harness 2.6.5 ke atas. Ulangi langkah ini untuk setiap root (astra, event, yhpa). Simpan bukti di root masing-masing, bukan di repo installer.

## 0. Persiapan (sekali per root)

```sh
git status --short --branch
node -p "JSON.parse(require('fs').readFileSync('.claude/harness.version','utf8')).version"
node .claude/hooks/harness.mjs memori
node .claude/hooks/harness.mjs doctor
```

- Root bersih di `main` dan versi ≥ 2.6.5. Jika belum, jalankan `harness-update-all`, lalu buka sesi baru.
- Jangan ulangi `memori --pecah`, karena `docs/memory/f/` sudah ada.
- Salin output `memori` ke lembar bukti (bagian 3) sebagai kondisi awal.

## 1. Skenario

Setiap skenario dijalankan di sesi Claude biasa pada topik nyata. Cek hasilnya dengan perintah di kolom "cek".

| # | Skenario | Langkah | Lulus jika | Cek |
|---|---|---|---|---|
| A | Tambah fakta | Ketik `ingat: <fakta proyek yang benar dan baru>` | Satu simpul baru di `docs/memory/f/` berisi `asal` topik aktif, `ringkas:` ≤ 100 karakter dan isi ≤ 400. Balasan hanya satu baris. `MEMORY.md` disusun ulang. | `git status -- docs/memory` · `memori` |
| B | Panggil lintas sesi | Buka **sesi baru**. Tanyakan hal yang jawabannya ada di simpul **di luar** working set. | Claude menjalankan `ingat <kata>` sebelum menjelajah kode (B-04), menjawab dengan fakta itu, lalu menjalankan `memori --pakai <simpul>`. | Transkrip · `git diff -- docs/memory/f/<simpul>.md` hanya mengubah `kuat` dan `dipakai` |
| C | Belajar saat topik ditutup | Selesaikan topik dengan "topik selesai". | `belajar` menulis atau memperbarui simpul yang relevan, dengan baris `Terkait: [[topik:…]]` bila terbukti. Tidak ada simpul kembar dengan fakta yang sudah ada. | `git diff -- docs/memory/f` |
| D | Ringkas memori | Ketik "ringkas memori" (event; astra sudah dijalankan). | Ringkasan dipendekkan dulu. Isi simpul tanpa rujukan topik **tidak diubah** tanpa persetujuan. Balasan menyebut working set sebelum → sesudah. | `memori` · `git diff -- docs/memory/f` |
| E | Lupakan | Ketik `lupakan <kata>` untuk fakta yang memang usang. | Satu cocok → `memori --hapus`. Lebih dari satu cocok → Claude bertanya dulu. | `git status -- docs/memory` |
| F | Kesehatan | Setelah skenario lain | `doctor` tanpa peringatan "MEMORY.md tidak sesuai simpul". `memori`: 0 simpul tanpa ringkas dan 0 simpul > 1.000 karakter. | `doctor` · `memori` |

Hal yang perlu dicatat walau skenario lulus. Ini bahan Paket L dan M:

- Claude menulis skrip sendiri (Python, Node, dsb.) untuk mengubah simpul, bukan lewat Edit atau perintah harness. Ini terkait temuan P2-03 di `docs/review-2.6.5.md`.
- Jumlah pesan koreksi yang kamu kirim per skenario.
- Fakta di memori yang ternyata salah atau usang.

## 2. Kriteria U4 lulus

- Skenario A, B, C, dan F lulus di **minimal dua root**, masing-masing pada **minimal dua topik** yang berbeda hari.
- Skenario D lulus di satu root yang belum pernah diringkas (event).
- Tidak ada fakta yang hilang tanpa persetujuan. Cek `git diff -- docs/memory/f` sebelum setiap commit, khususnya simpul tanpa rujukan topik.
- Skenario E boleh dilewati bila tidak ada fakta usang. Catat sebagai "tidak relevan".

## 3. Lembar bukti (salin ke root: `docs/qa/u4-<YYYY-MM-DD>.md`)

```markdown
# U4 · <root> · <YYYY-MM-DD>

Harness <versi> · Claude Code <versi> · model <nama>

| | simpul | working set | karakter | tanpa ringkas | > 400 |
|---|---|---|---|---|---|
| awal | | | | | |
| akhir | | | | | |

| skenario | topik | hasil | bukti (commit / perintah → hasil) | catatan |
|---|---|---|---|---|
| A | | lulus/gagal | | |
| B | | | | |
| C | | | | |
| D | | | | |
| E | | | | |
| F | | | | |

Koreksi user: <jumlah> · Skrip ad-hoc untuk simpul: ya/tidak · Fakta salah/usang: <slug>
```

## 4. Setelah selesai

Kirim ringkasan per root: tabel awal/akhir dan hasil skenario. Lalu U4 dipindah ke tabel "Sudah lulus" di ROADMAP, dengan versi harness, tanggal, root, dan jumlah topik. Temuan yang muncul dimasukkan ke Paket L atau M sesuai sifatnya.
