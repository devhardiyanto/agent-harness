# Review independen harness 2.6.5 (Paket J)

Commit yang direview: `3c34405` (merge PR #109). Pembanding: tag `v2.6.4`. Lingkungan: Linux, Node 22, tanpa dependency tambahan. Tidak ada kode yang diubah, di-commit, atau di-push.

## 1. Ringkasan eksekutif

- Semua kriteria Paket J yang bisa diuji otomatis **lulus**. Hasil sama dengan baseline: 9 tes konsistensi, 121 tes total, 16 pemeriksaan repo.
- Pemisahan tes aman. Ke-36 skenario dari `v200.test.mjs` masih ada dengan nama yang sama. 35 isinya identik byte per byte setelah normalisasi spasi. Satu berubah dengan sengaja: harapan exit code `agy-review` dari 0 menjadi 2 untuk status "tidak tuntas", sesuai CHANGELOG.
- Ditemukan **3 masalah P2** yang tidak tertangkap CI:
  - verdict baru `incomplete` dari reviewer Lucia belum punya penanganan di aturan orkestrator;
  - guard dan status line diam-diam kembali ke default saat config rusak;
  - batas simpul memori bisa dilewati lewat skrip, dan ini teramati di sesi nyata.
- Ditemukan juga 8 masalah P3 dan beberapa utang pemeliharaan untuk Paket K.
- **Verdict:** 2.6.5 layak dipakai. Lanjut ke 2.6.6 setelah U4 sesuai urutan ROADMAP. Dua masalah P2 sebaiknya ikut di 2.6.6 sebagai patch terpisah dari refaktor.

## 2. Verifikasi Paket J

Status: PASS = lulus dengan bukti · FAIL = gagal · UNVERIFIED = butuh mesin atau sesi nyata.

| ID | Status | Bukti | Catatan |
|---|---|---|---|
| H-05 | PASS | Tes konsistensi "update mengenali apps/api …". Installer, rule svc, `.gitignore`, deteksi, `agy`, `knowledge`, `gitauth`, statusline, dan doctor memakai `cfg.services_dir`. Teks kernel tidak lagi menulis `source-code/` sebagai nilai pasti. | `scripts/update-all.mjs:26` masih menulis `source-code` sebagai pengecualian pemindaian (P3-04). |
| H-06 | PASS | Tes "doctor dan installer mendiagnosis konfigurasi …". Fixture tambahan: `services_dir: "apps/"` dan `git.services.api: null` ditolak dengan nama field. | Skema hanya mencakup sebagian field. `tui.max_width: "abc"` dan `learn.fact_unused_days: "x"` lolos tanpa peringatan (P3-01). |
| H-07 | PASS | Tes slug ganda dan tutup → buka → tutup. Fixture CRLF: indeks tetap satu baris dan `closed:` terhapus saat dibuka ulang. | `setFm` mengubah frontmatter CRLF jadi LF sementara isi tetap CRLF, sehingga akhir baris campur (P3-03). |
| H-08, H-09 | PASS | Tes "review membedakan gagal, tidak tuntas dan nol temuan". `validFindings` (`agy.mjs:202`) dan `failed` (`agy.mjs:260`). `--legacy-exit` tersedia. | Exit 2 juga dipakai untuk config rusak (`harness.mjs:38-44`). Temuan dengan `lokasi: ""` membuat seluruh review "tidak tuntas" (P3-05). |
| H-11 | PASS (otomatis) · UNVERIFIED (Windows HTTPS nyata) | `helperInstalled` memeriksa nilai efektif `credential.https://<host>.helper` (`gitauth.mjs:59-64`). `apply` memverifikasi ulang setelah menulis. | Root nyata semua memakai SSH (U1 ditutup), jadi jalur HTTPS hanya teruji dengan `gh` tiruan. |
| H-14 | PASS | Tes `--no-pull`. Pesan langkah di `harness-update.mjs:81`. Plugin `update/SKILL.md` diperbarui. | — |
| H-12 | PASS | Tes baseline sejak bootstrap dan cache parsial. `cacheState` → `unknown` → penanda `~` di statusline. | Urutan baseline masih `origin/HEAD` lebih dulu (`knowledge.mjs:12-14`). Memori astra mencatat status "usang" palsu karenanya. Ini dijadwalkan di Paket L, bukan bug J. |
| H-13 | PASS | Tes growth. Urutan memakai `closed`, lalu `id`. Nilai koreksi kosong atau non-angka dibuang (`growth.mjs:43-50`). | Topik lama tanpa `closed:` ditaruh di urutan terakhir. Ini dapat diterima. |
| H-15 | PASS (panduan) · UNVERIFIED (kepatuhan) | `lucia-rv.md` mencakup commit, staged, unstaged, dan file baru, plus `VERDICT: incomplete`. Tes memeriksa panduannya. | Belum ada konsumen untuk `incomplete` di `orkestrator.md` (P2-01). Kepatuhan reviewer perlu diamati saat QA. |

### Paritas tes lama

| Hal | Hasil |
|---|---|
| Skenario `v200.test.mjs` di v2.6.4 | 36 |
| Masih ada dengan nama sama | 36 dari 36 |
| Isi identik | 35 |
| Berubah | 1: `2.3.0: agy-review di salinan sementara, guard, config` di `test/git-guard.test.mjs`, harapan `status 0 → 2` (disengaja, H-09) |

### Hasil otomatis

| Perintah | Hasil |
|---|---|
| `npm run test:consistency` | 9/9 lulus, exit 0 |
| `npm test` | 121/121 lulus, exit 0 |
| `node scripts/check-repo.mjs` | 16/16 lulus, exit 0 |

## 3. Temuan baru

### P2: perlu patch segera

| ID | Lokasi | Masalah dan dampak | Bukti |
|---|---|---|---|
| P2-01 | `kernel/.claude/agents/lucia-rv.md` (VERDICT), `kernel/.claude/rules/orkestrator.md:7,11` (T-05, T-07) | `VERDICT: incomplete` baru, tetapi tidak ada aturan orkestrator yang menyebut cara menanganinya. Orkestrator bisa menganggap review selesai, atau bertanya ke user secara tidak konsisten. Akibatnya intervensi user naik. | `grep -rn "VERDICT\|incomplete" kernel/` hanya muncul di `lucia-rv.md`. |
| P2-02 | `kernel/.claude/hooks/guard.mjs:278`, `statusline.mjs:67,218`, `lib.mjs:47` (`loadConfig` → `readJson` fallback `{}`) | Config dengan JSON rusak membuat guard memakai default tanpa peringatan. `deny_commands` dan `protected_branches` tambahan dari user hilang diam-diam. CLI dan doctor sudah menolak config rusak, tapi guard berjalan di setiap aksi tanpa doctor. | Fixture `{"deny_commands":["terraform apply"],}` menghasilkan `deny_commands` = daftar bawaan saja. |
| P2-03 | `guard.mjs` (aturan tulis simpul lewat shell), `kernel/.claude/skills/belajar/SKILL.md` 2b | Batas 1.000 karakter dan cek pola injeksi pada simpul bisa dilewati bila agent menulis simpul lewat skrip, misalnya `python ringkas.py docs/memory/f`. Teramati di sesi nyata (astra, "ringkas memori"): agent menulis `ringkas.py` dan `ringkas2.py` di folder sementara lalu memperbarui 34 simpul. Hasilnya kebetulan valid, tapi pemeriksaan guard terlewat. Polanya juga boros token, karena agent menulis skrip ad-hoc. | Transkrip sesi astra 2026-12-12/13. |

### P3: perbaikan kecil

| ID | Lokasi | Masalah dan dampak |
|---|---|---|
| P3-01 | `config-check.mjs:11-27` | Skema tidak mencakup `tui.max_width`, `tui.theme`, `tui.background`, `learn.fact_unused_days`, `learn.skill_unused_days`, dan field `knowledge_check` lain. `max_width: "abc"` menghasilkan `NaN` di `statusline.mjs:222`, sehingga pemotongan baris mati tanpa peringatan. Pesan error juga tidak menyebut tipe yang diharapkan (`config-check.mjs:43`). |
| P3-02 | `harness.mjs:37-44`, `:211` | Exit 2 dipakai untuk config rusak dan untuk `agy-review` "tidak tuntas". Exit 1 dipakai untuk "gagal" dan untuk kesalahan argumen atau topik ambigu (`die`). Skrip pemanggil tidak bisa membedakannya. |
| P3-03 | `topics.mjs:16` (`setFm`) | Frontmatter dinormalisasi ke LF sementara isi tetap CRLF, sehingga akhir baris campur di Windows. Diff git jadi bising. |
| P3-04 | `scripts/update-all.mjs:26`, `install.mjs:65` | Nama `source-code` masih ditulis sebagai nilai pasti untuk pengecualian pemindaian registry dan daftar `--ignore` terlarang. Pemeriksaan `servicesDir` baru di `install.mjs` menggandakan daftar ini. |
| P3-05 | `agy.mjs:202-207` | Satu temuan dengan `lokasi` kosong (temuan umum) membuat seluruh hasil "tidak tuntas" dan exit 2. Bisa menghasilkan negatif palsu atas review yang sebenarnya valid. |
| P3-06 | `growth.mjs:37` | `growth --arsip` memakai `renameSync` ke `docs/_legacy/_lama/skills/<nama>`. Bila tujuan sudah ada, perintah crash tanpa pesan yang jelas. |
| P3-07 | `doctor.mjs:52`, `growth.mjs:52` | Perintah yang sifatnya diagnosis menulis cache knowledge. Efek samping ini tidak terdokumentasi, dan mudah menimpa hasil `knowledge <svc>` parsial. |
| P3-08 | `harness.mjs` (14 baris > 200 karakter, maks 429), `install.mjs` (8 baris, maks 523), `doctor.mjs` (5 baris) | Jumlah baris di bawah 300, tetapi baris sangat padat. Target 300 baris jadi tidak bermakna, dan review diff sulit. |

### Utang pemeliharaan (untuk Paket K)

| ID | Lokasi | Masalah |
|---|---|---|
| R-06 | `agy.mjs:32`, `agy-task.mjs:20`, `gitauth.mjs:7`, `knowledge.mjs:8`, `guard.mjs:53` | Ada lima pembungkus `git` dengan kontrak berbeda: hasil mentah, `stdout\|null`, dengan `-C`, dengan `cwd`, dengan `env`. |
| R-07 | `lib.mjs:39`, `scripts/util.mjs:9` | Dua `readJson` dengan kontrak sama. |
| R-08 | `harness.mjs:185-215` | Resolusi topik `agy-review` (exact → ambigu → fuzzy) hanya ada di dispatcher. `agy-task` memakai jalur berbeda (`findTopic` exact saja). Perilaku untuk input yang sama berbeda antar perintah. |

## 4. Penilaian fitur

| Fitur | Kondisi | Alasan |
|---|---|---|
| Memori berjaringan | 🟢 hijau | Ringkasan, `--pakai`, dan batas 1.000 karakter teruji. Working set astra naik dari 6 ke 19 simpul. U4 masih terbuka. P2-03 perlu ditambal. |
| Knowledge | 🟠 oranye | Baseline dan cache konsisten, tetapi `origin/HEAD` sebagai baseline utama memberi "usang" palsu di root nyata (Paket L). |
| Growth | 🟠 oranye | Hitungan akurat untuk data yang ada. Ukuran delegasi, review, dan memori belum ada (Paket M). |
| Orkestrasi dan delegasi | 🟠 oranye | Aturan T-01 hingga T-12 jelas. T-01 belum diukur dan belum ditegakkan guard. Verdict `incomplete` belum ditangani (P2-01). |
| Agent spesialis | 🟢 hijau | Format laporan dengan titik perubahan, laporan maksimal 10 baris, dan lampiran. Kepatuhan diamati saat QA. |
| Lucia reviewer | 🟠 oranye | Cakupan staged, unstaged, dan file baru sudah benar. Konsumen verdict baru belum ada. |
| Antigravity review dan task | 🟢 hijau | U3 dan U5 lulus di root nyata. Validasi temuan dan exit code jelas. Lihat P3-02 dan P3-05. |
| Installer dan updater | 🟢 hijau | `services_dir`, config rusak, `--no-pull`, dan rollback teruji. |
| Guard | 🟠 oranye | Aturan kuat, tetapi config rusak membuat guard gagal terbuka untuk aturan tambahan user (P2-02), dan tulis simpul lewat skrip lolos (P2-03). |
| Remap | 🟢 hijau | Tes lama utuh. Tidak ada perubahan di J. |

## 5. Usulan untuk mengurangi token, intervensi, dan positif palsu

1. **Perintah deterministik untuk "ringkas memori"**, misalnya `memori --ringkas <slug> "<teks>"` yang memvalidasi panjang dan pola injeksi. Dengan itu agent tidak perlu menulis skrip Python ad-hoc. Hemat token, guard tetap berlaku, dan P2-03 tertutup. Cocok untuk Paket L.
2. **Peringatan config rusak di awal sesi.** Hook SessionStart atau statusline menampilkan satu baris "config rusak, guard memakai default". Ini mencegah agent dan user bekerja dengan perlindungan yang tidak sesuai.
3. **Baseline knowledge per service** (Paket L, sudah direncanakan). Ini sumber positif palsu terbesar yang teramati, yaitu status "usang" palsu.
4. **Verdict review sebagai data untuk Paket M.** Bila `clean`, `blockers`, dan `incomplete` dicatat di `plan.md`, metrik "hasil review" di M bisa langsung dihitung.

## 6. Rekomendasi Paket K (2.6.6) untuk Codex

Aturan Paket K tetap berlaku: refaktor tanpa mengubah antarmuka atau hasil. Patch perilaku dipisah dalam commit tersendiri di rilis yang sama, karena kecil dan aman. Alternatifnya, rilis 2.6.6 untuk patch dan 2.6.7 untuk refaktor.

### K-A. Patch perilaku (commit terpisah)

| ID | Sev | Lokasi | Perbaikan | Kriteria lulus | Tes regresi |
|---|---|---|---|---|---|
| P2-01 | P2 | `orkestrator.md` T-05/T-07 | Tambah satu kalimat: `VERDICT: incomplete` = review belum selesai, bukan bersih. Orkestrator melengkapi cakupan yang disebut Lucia (diff, berkas, akses), lalu menjalankan Lucia ulang sekali. Bila tetap incomplete, laporkan ke user beserta cakupan yang dilewati. | `check-repo` memeriksa `orkestrator.md` menyebut `incomplete`. | Pemeriksaan `check-repo` baru. |
| P2-02 | P2 | `lib.mjs` (`loadConfig`), `guard.mjs:278`, `statusline.mjs:218` | `loadConfig` mengembalikan penanda `configError` saat JSON rusak. Guard tetap memakai default (jangan gagal tertutup total), tetapi menambahkan peringatan sekali per sesi lewat output hook. Statusline menampilkan segmen `config rusak`. | Config rusak: guard tetap memblokir pola bawaan, keluaran memuat peringatan, statusline menampilkan penanda. Config valid: keluaran identik dengan 2.6.5. | Tes guard dengan config JSON rusak. Tes statusline dengan config rusak. |
| P2-03 | P2 | `simpul.mjs` (`build`), `doctor.mjs` | `memori --bangun` dan `doctor` memvalidasi semua simpul (≤ 1.000 karakter, pola injeksi dari guard). Simpul yang melanggar dilaporkan dengan slug dan tidak masuk working set. | Simpul 1.200 karakter yang ditulis langsung ke disk dilaporkan dan dikeluarkan dari working set. Simpul valid tidak berubah. | Tes simpul ditulis di luar guard (`fs.writeFileSync`), lalu `--bangun` dan `doctor`. |
| P3-01 | P3 | `config-check.mjs` | Tambah field `tui.*`, `learn.*`, dan `knowledge_check.*` ke skema. Pesan error menyebut tipe yang diharapkan. | `max_width: "abc"` ditolak dengan pesan "harus bilangan bulat positif". | Tabel kasus untuk tiap field baru. |
| P3-05 | P3 | `agy.mjs:202` | `lokasi` kosong diganti `(umum)` sebelum validasi. Field lain tetap wajib. | Satu temuan umum dan satu temuan berlokasi menghasilkan status "tuntas". | Tes `parseFindings` dan `review`. |
| P3-06 | P3 | `growth.mjs:37` | Bila tujuan arsip sudah ada, tambahkan akhiran tanggal atau gagal dengan pesan jelas tanpa menimpa. | Arsip kedua dengan nama sama tidak crash dan tidak menimpa arsip pertama. | Tes `growth --arsip` dua kali. |

### K-B. Refaktor tanpa perubahan perilaku

| ID | Sev | Lokasi | Perbaikan | Kriteria lulus | Tes regresi |
|---|---|---|---|---|---|
| R-06 | P3 | lima pembungkus `git` (lihat bagian 3) | Satu `runGit(cwd, args, { env, maxBuffer })` di `lib.mjs` yang mengembalikan `{ status, stdout, stderr }`. Pembungkus lama menjadi adaptor satu baris atau diganti. | `npm test` dan `check-repo` identik. Tidak ada `spawnSync('git'` di luar `lib.mjs` kecuali di guard bila perlu perilaku khusus (beri alasan di komentar). | Suite yang ada. Tambah satu tes kontrak `runGit`. |
| R-07 | P3 | `lib.mjs:39`, `scripts/util.mjs:9` | `scripts/util.mjs` mengimpor `readJson` dari kernel, seperti `install.mjs` yang sudah mengimpor kernel. | Satu definisi `readJson`. | Suite yang ada. |
| R-08 | P3 | `harness.mjs:185-215` | Pindahkan resolusi topik ke `topics.mjs` (`resolveTopic(root, q, { fuzzy })`), lalu dipakai `agy-review`. `agy-task` tetap exact. Perbedaan perilaku didokumentasikan, tidak disamakan, karena K tidak mengubah hasil. | Keluaran dan exit code `agy-review` untuk input exact, ambigu, fuzzy, dan tidak ditemukan identik dengan 2.6.5. | Tes tabel resolusi topik. |
| P3-02 | P3 | `harness.mjs:37` | Konstanta bernama untuk exit code (`EXIT.FAIL=1`, `EXIT.INCOMPLETE=2`, `EXIT.CONFIG=2`) dengan komentar bahwa nilai saat ini dipertahankan demi kompatibilitas. Pemisahan nilai (mis. config 3) dicatat sebagai usulan Paket L. | Nilai exit tidak berubah. | Tes exit code yang ada. |
| P3-03 | P3 | `topics.mjs:16` | Deteksi EOL berkas dan pertahankan EOL saat menulis frontmatter. Ini perbaikan data kecil, jadi masukkan ke K-A bila dianggap perubahan perilaku. | Berkas CRLF tetap CRLF penuh setelah close/reopen. Berkas LF identik dengan 2.6.5. | Fixture CRLF close → reopen. |
| P3-04 | P3 | `update-all.mjs:26`, `install.mjs:65` | Satu konstanta `RESERVED_DIRS` di installer. Pemindaian registry membaca `services_dir` tiap root bila tersedia. | Root dengan `services_dir: "apps"` tidak dipindai ke dalam `apps/`. Root lama identik. | Tes `update-all --scan` dengan `apps`. |
| P3-07 | P3 | `doctor.mjs:52`, `growth.mjs:52` | Dokumentasikan efek tulis cache di komentar dan README. Perubahan perilaku (doctor hanya-baca) masuk Paket L. | README menyebut efek samping. | — |
| P3-08 | P3 | `harness.mjs`, `install.mjs`, `doctor.mjs` | Pecah baris > 200 karakter. Tambah pemeriksaan `check-repo`: berkas `.mjs` di `kernel/` dan `scripts/` tanpa baris > 200 karakter, kecuali data uji. | `check-repo` lulus dengan pemeriksaan baru. | Pemeriksaan `check-repo` baru. |
| R-01 s/d R-05 | — | ROADMAP K | Tetap seperti ROADMAP: paritas suite pada 4 job, utilitas bersama, pemisahan dispatcher, pembersihan pesan versi lama, dan memori dibaca sekali per perintah. | Seperti ROADMAP. | Seperti ROADMAP. |

### Ditunda ke paket berikut

| Hal | Paket | Alasan |
|---|---|---|
| Baseline knowledge per service, menghindari "usang" palsu karena `origin/HEAD` | L | Perubahan perilaku yang sudah direncanakan. |
| `memori --audit` dan `memori --ringkas <slug> "<teks>"` deterministik | L | Kemampuan baru. Menutup akar masalah P2-03 dan menghemat token. |
| Doctor dan growth hanya-baca (cache ditulis oleh `knowledge` saja) | L | Mengubah kesegaran cache statusline. |
| Pemisahan nilai exit code config dari "tidak tuntas" | L | Memutus kompatibilitas pemanggil. Perlu catatan migrasi. |
| Pencatatan verdict Lucia dan status agy di `plan.md` sebagai data | M | Bahan metrik "hasil review". |
| Penegakan T-01 (orkestrator tidak mengedit `services_dir`) oleh guard | M atau N | Perlu data delegasi dulu agar tidak menimbulkan positif palsu. |

## 7. Verdict

- **2.6.5 layak digunakan.** Tidak ditemukan regresi. Semua kriteria J yang bisa diuji otomatis lulus. Perubahan exit code `agy-review` terdokumentasi dan punya jalur `--legacy-exit`.
- **Lanjut ke 2.6.6** setelah U4 sesuai ROADMAP. Masukkan P2-01 dan P2-02 sebagai patch di 2.6.6. P2-03 bisa ditambal sementara lewat validasi di `--bangun`/`doctor` (K-A), sedangkan solusi penuhnya di Paket L.
- **Belum terbukti dan perlu QA nyata:** kepatuhan Lucia terhadap cakupan baru (H-15), helper HTTPS di Windows (H-11), dan U4.
