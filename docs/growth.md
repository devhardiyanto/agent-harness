# Growth 2.9.0

Jalankan dari root project yang sudah dipasangi harness. `growth` tanpa opsi mempertahankan ringkasan lama, lalu menampilkan metrik periode kini. Ringkasan lama tetap memperbarui cache knowledge. Perintah laporan dengan filter atau JSON tidak menulis cache.

```sh
node .claude/hooks/harness.mjs growth
node .claude/hooks/harness.mjs growth --days 14 --compare
node .claude/hooks/harness.mjs growth --agent scout --json
node .claude/hooks/harness.mjs growth --review
node .claude/hooks/harness.mjs growth --memory --knowledge
```

- `--days N` mencakup hari ini dan N−1 hari kalender lokal sebelumnya. Bawaan 30 hari atau masa retensi jika lebih pendek. Hari ini belum lengkap. `--compare` menampilkan N hari tepat sebelumnya, dengan syarat kedua periode muat dalam retensi.
- `--agent` memilih event dengan peran tersebut. Ringkasan topik lintas peran tidak ditampilkan. Filter bagian dapat digabungkan. `coverage_now` selalu untuk seluruh service saat ini, tanpa menyimpulkan cakupan masa lalu.
- `--json` berisi agregat skema 1. `null` atau tanda — berarti belum ada data. Hitungan sampel nol tetap ditampilkan. `quality` memuat retensi dan jumlah duplikat atau baris tidak valid di seluruh penyimpanan. Versi yang dilaporkan adalah versi pencatat.
- `growth --arsip <skill>` tetap operasi terpisah yang memindahkan skill. Jangan gabungkan dengan filter.

## Apa yang tercatat

Sebelum memakai angka, periksa [kelayakan sumber](metrics-feasibility.md). Pada instalasi baru, tidak tersedia riwayat aktivitas lama kecuali yang diimpor. Data setiap root dan mesin terpisah.

| Sumber | Otomatis | Perlu bukti tambahan |
|---|---|---|
| Topik selesai | Status dan tanggal tutup di topic.md, koreksi numerik di summary.md | Topik tanpa tanggal dipisahkan dari kedua periode |
| Review | `review api --clean --topic <id>` mencatat SHA. Review dan audit agy mencatat status dan temuan | Putusan per temuan, verdict lain dan masalah yang lolos |
| Draf | agy-task mencatat pembuatan, kegagalan atau ketiadaan patch | Keputusan penerapan dan hasil tes |
| Memori | `ingat --topic <id> <kata>` mencatat ada atau tidaknya hasil | Kebenaran penggunaan memerlukan fakta acuan |
| Knowledge | Keberadaan patterns.md yang berisi pola saat ini | Pemeriksaan per titik perubahan oleh reviewer |
| Delegasi | Importir membaca hasil tool, peran, waktu dan token yang tersedia | Tugas tanpa log, percobaan ulang, klasifikasi dan intervensi terverifikasi |

Tanpa `--topic`, review clean dan ingat mencatat metrik hanya bila ada tepat satu topik terbuka. ID tanggal/slug menghindari ambiguitas. Menjalankan `metrics` tidak mengizinkan push. Gunakan perintah review resmi setelah reviewer menyatakan clean.

## Pencatatan lokal

```json
{
  "metrics": {
    "enabled": true,
    "retention_days": 90,
    "service_agents": { "api": "nikola-be", "web": "hana-fe" }
  }
}
```

Tambahkan bagian ini ke harness.config.json sesuai kebutuhan. Pemetaan bawaan kosong. Retensi 1–3650 hari. Ketika nonaktif, data lama tetap di disk dan pencatatan baru berhenti. Metrik disimpan sebagai JSONL per bulan UTC di `.claude/state/metrics/` yang diabaikan Git. Baris valid kedaluwarsa dilewati saat baca dan dibersihkan pada penulisan berikutnya. Baris rusak perlu diperiksa sendiri. Jika penyimpanan sibuk atau tidak tersedia, pencatatan otomatis bisa terlewat. Operasi utama tetap berjalan.

File memuat waktu, versi, enum, angka dan hash SHA-256 untuk pengenal. Hash deterministik dapat dikaitkan antarcatatan. Perlakukan file sebagai data lokal privat. Jangan bagikan log mentah. Rujukan bukti disimpan sebagai hash, jadi pertahankan rujukan yang bisa dibaca dalam plan.md. Jangan memasukkan rahasia ke argumen terminal. Tidak ada layanan tambahan.

## Impor opsional

Pilih hanya transkrip yang seluruhnya membahas satu topik. Periksa dahulu dengan skrip inspeksi. Perintah berikut membaca file yang disebut secara eksplisit.

```sh
node .claude/hooks/harness.mjs metrics 2026-01-01/contoh --transcript /path/sesi.jsonl
```

Importir memakai timestamp dalam retensi, ID pesan dan pasangan tool_use/tool_result. Pesan sistem, hasil tool dan prompt subagent dikecualikan dari hitungan pesan manusia sejauh dapat dikenali. Tugas asinkron yang baru diluncurkan belum dianggap selesai. `pending` menunjukkan pasangan yang belum lengkap. Periksa juga `invalid`, `skipped` dan `failed`. `recorded` mencakup event identik yang diterima ulang tanpa menggandakan penyimpanan.

Edit sukses melalui Edit, Write, MultiEdit atau NotebookEdit harus berada dalam service terdaftar. Migrasi dan workflow memiliki prioritas peran khusus. Selebihnya gunakan service_agents. Peran aktual memerlukan agentType atau subagent_type yang dikenali. Identitas yang hilang masuk unknown. Edit lewat shell tidak dihitung. Token hanya input dan output yang dilaporkan langsung per ID pesan. Tidak ada estimasi biaya atau token cache.

## Putusan berbukti

Orkestrator mengikuti T-13. Gunakan contoh berikut hanya pada fixture dengan topik dan bukti yang sesuai. Ganti ID dengan ID asli. Jangan mencatat task atau edit manual yang sudah diimpor. Dua sumber berbeda tidak otomatis dapat dikaitkan.

```sh
node .claude/hooks/harness.mjs metrics contoh task cek-1 completed --agent scout --evidence plan.md:10
node .claude/hooks/harness.mjs metrics contoh edit api-1 matched --agent nikola-be --evidence plan.md:11
node .claude/hooks/harness.mjs metrics contoh finding ID-1 rejected --source agy --evidence plan.md:12
node .claude/hooks/harness.mjs metrics contoh escape SHA-1 confirmed --source lucia --evidence plan.md:13
node .claude/hooks/harness.mjs metrics contoh patch agy-task-api-1 modified --evidence plan.md:14
node .claude/hooks/harness.mjs metrics contoh test agy-task-api-1 passed --evidence plan.md:15
node .claude/hooks/harness.mjs metrics contoh fact kasus-1 correct --evidence plan.md:16
node .claude/hooks/harness.mjs metrics contoh pattern api-1 matched --agent nikola-be --evidence plan.md:17
node .claude/hooks/harness.mjs metrics contoh interventions 2 --evidence plan.md:18
```

Gunakan ID percobaan atau edit yang berbeda untuk setiap aktivitas. Untuk memperbarui keputusan, pertahankan ID tugas dan sumber, lalu rujuk bukti baru. Untuk agy gunakan ID eksekusi yang dicetak CLI diikuti tanda hubung dan nomor temuan mulai 1. Draf dan tes memakai nama laporan tanpa ekstensi. CLI mewajibkan rujukan untuk putusan terverifikasi, tetapi pemeriksaan isi bukti tetap tugas reviewer.

## Interpretasi

- Ketepatan delegasi membagi edit sesuai peran dengan seluruh edit yang bisa diklasifikasi. Target 90%. Edit unknown dilaporkan terpisah.
- Pesan teramati dihitung per topik selesai dari seluruh pesan tersimpan dikurangi satu permintaan awal. Cakupan dapat terpotong. Terapkan target maksimal tiga intervensi per topik hanya pada jumlah lengkap yang diverifikasi. Distribusi tersedia dalam JSON. Koreksi eksplisit dihitung terpisah.
- Label target memerlukan sedikitnya sepuluh sampel dan tidak ada kasus yang diketahui belum terklasifikasi atau belum dinilai pada metrik tersebut. Ini batas awal, bukan jaminan statistik.
- Presisi per reviewer memakai confirmed dibagi confirmed dan rejected. Unverified serta kegagalan review dilaporkan terpisah. Masalah lolos adalah hitungan temuan yang dikonfirmasi kemudian. Ketiadaan laporan tidak membuktikan nihil masalah.
- Draf diterima bila diterapkan utuh atau direvisi. Penyebut hanya keputusan yang sudah ada. Ketepatan fakta memakai correct dibagi correct, incorrect dan missed. Kepatuhan pola memakai matched dibagi matched dan mismatch.
- Status terakhir per topik, jenis, sumber dan ID dalam periode berlaku untuk putusan. Satu draf yang dibuat bulan lalu dan diterima hari ini dapat muncul sebagai keputusan periode kini. Hasil pencarian sendiri tidak membuktikan kebenaran.

## QA lapangan

1. Catat versi, jalankan inspeksi dan simpan hanya agregat. Pilih satu topik ringan, satu normal dan satu lintas service.
2. Bandingkan penugasan dan bukti aktual dengan event yang teramati. Pastikan tool result tidak dihitung sebagai pesan manusia. Uji impor ulang tanpa penambahan angka.
3. Verifikasi satu temuan yang ditolak, satu draf, satu fakta acuan dan satu penyimpangan pola. Pastikan ketiadaan bukti tetap terlihat.
4. Bandingkan dua periode. Periksa git status dan pastikan metrik lokal tidak ikut commit. Catat waktu, biaya review dan overhead jika tersedia. Evaluasi perubahan kebijakan delegasi dilakukan pada Paket N.
