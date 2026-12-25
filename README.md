# agent-harness

Harness untuk Claude Code di root project multi-repo (`source-code/<repo git>`). Versi saat ini tercatat di [`VERSION`](VERSION).

> Sudah memakai versi sebelumnya? Update (bagian 13), lalu ikuti [13.4 langkah setelah update](#134-sudah-pakai-versi-sebelumnya-langkah-setelah-update).

## Daftar isi

1. [Ringkasan](#1-ringkasan)
2. [Prasyarat](#2-prasyarat)
3. [Pemasangan](#3-pemasangan)
4. [Pengaturan awal](#4-pengaturan-awal)
5. [Alur kerja harian](#5-alur-kerja-harian)
6. [Tim agent](#6-tim-agent)
7. [Memori dan belajar](#7-memori-dan-belajar)
8. [Knowledge service](#8-knowledge-service)
9. [Status line](#9-status-line)
10. [Akun git per service](#10-akun-git-per-service)
11. [Guard keamanan](#11-guard-keamanan)
12. [Remap dan migrasi dari 1.x](#12-remap-dan-migrasi-dari-1x)
13. [Memperbarui harness](#13-memperbarui-harness)
14. [Referensi](#14-referensi)
15. [Pemecahan masalah](#15-pemecahan-masalah)
16. [Pengembangan harness](#16-pengembangan-harness)

---

## 1. Ringkasan

| konsep | arti |
|---|---|
| orkestrator | sesi chat utama: memahami tujuan, diskusi, merencanakan, mendelegasikan. Tidak mengedit kode di `source-code/` |
| tim agent | spesialis yang mengedit kode (`nikola-be`, `hana-fe`, `freya-dba`, `kofi-ops`), membaca (`scout`), menjalankan test (`runner`), menilai diff (`lucia-rv`), mengaudit problem (`iris-au`), menguji hasilnya (`soren-qa`) |
| topik | satu pekerjaan = satu folder `docs/topics/YYYY-MM-DD/<slug>/` |
| memori | fakta awet project dan profil user, dimuat otomatis tiap sesi |
| knowledge | ringkasan tiap service di `docs/knowledge/<svc>/`, dicek kesegarannya |
| guard | satu hook `PreToolUse` yang hanya menjaga keamanan, tanpa gerbang alur |

---

## 2. Prasyarat

| alat | catatan |
|---|---|
| Node ≥ 22 | hook dan CLI tanpa dependency |
| git | root project dan tiap service |
| Claude Code ≥ 2.1.354 | Untuk Opus 5.6 dan Sonnet 5.6. Periksa dengan `claude --version`. |
| `gh` | PR dan token akun per service (repo ini publik: clone cukup dengan `git`) |

Sekali per mesin, untuk PR dan repo service privat: `gh auth login`, lalu `gh auth setup-git`.

---

## 3. Pemasangan

### 3.1 Project baru atau project lama

Repo ini publik, jadi clone cukup dengan `git`, tanpa login `gh`. Clone sekali per mesin; perintah update (bagian 13) memakai salinan ini.

```bash
git clone --depth 1 https://github.com/devhardiyanto/agent-harness.git ~/agent-harness
```
```bash
cd /path/ke/root-project
```
```bash
node ~/agent-harness/install.mjs --dry-run
```
```bash
node ~/agent-harness/install.mjs
```

Sudah punya clone: `git -C ~/agent-harness pull --ff-only` sebelum memasang.

`--dry-run` menampilkan rencana (dibuang / dipertahankan / dipasang). Mode interaktif pada project existing meminta kamu mengetik `ganti`; `--yes` untuk non-interaktif.

Installer mempertahankan `ops/` dan file tambahan pengguna dalam folder lama. Periksa baris `BENTURAN` pada dry run. Bila tujuan bertabrakan dengan file lokal yang berbeda (termasuk untracked atau ignored), amankan file itu dahulu. Pemasangan berhenti sebelum staging, tag, atau pembuatan branch. Tag hanya mencakup isi commit.

### 3.2 Opsi installer

| opsi | guna |
|---|---|
| `--branch NAMA` | branch pemasangan (default `harness-v1`) |
| `--root-branch main` | branch root |
| `--project-name`, `--repo owner/repo` | identitas project |
| `--allow-dirty` | izinkan pohon kerja kotor |
| `--no-commit` | tanpa commit |
| `--ignore backup,tmp` | entri root yang diabaikan (masuk `.gitignore`); `backup/`, `backups/` otomatis, matikan dengan `--no-auto-ignore` |
| `--update` | perbarui harness terpasang (bagian 13) |
| `--force` | pasang ulang versi sama / turunkan versi |

### 3.3 Yang dilakukan installer

1. Cek prasyarat (tidak memasang apa pun).
2. Deteksi service dari `services_dir` (bawaan `source-code/`). Gunakan direktori relatif seperti `apps` atau `src/apps`. Periksa konfigurasi dengan `doctor --json` sebelum update.
3. Tag cadangan `harness-pre-v1-<waktu>` (tanpa git: `.harness-backup-<waktu>/`).
4. Pasang kernel, commit **hanya path milik harness**.
5. Daftarkan project di `~/.harness/projects.json`, buat `~/.harness/USER.md` bila belum ada.

Selalu dipertahankan: `source-code/`, `.mcp.json`, `.claude/settings.local.json`, seluruh `docs/`.
Mundur: `git switch -c lama harness-pre-v1-<waktu>`.

### 3.4 Plugin harness (global)

Skill `/harness:init` dan `/harness:update` dipasang sekali per mesin, scope user:

```bash
node ~/agent-harness/scripts/update-all.mjs --setup-plugin
```

---

## 4. Pengaturan awal

### 4.1 Cek pemasangan

Di sesi claude: `/harness:init` (menjalankan `doctor`, menanyakan akun git bila kosong). Atau langsung:

```bash
node .claude/hooks/harness.mjs doctor
```

### 4.2 `harness.config.json`

Jika JSON rusak, status line menampilkan `config rusak`. Guard tetap menjalankan aturan bawaan dan memperingatkan sekali per sesi jika ID sesi dan penyimpanan state tersedia. Aturan khusus kembali berlaku setelah konfigurasi diperbaiki. Jalankan `node .claude/hooks/harness.mjs doctor` untuk memeriksanya.

| kunci | bawaan | arti |
|---|---|---|
| `project` | `""` | nama project |
| `root_branch` | `main` | branch root (`docs/` di-commit di sini) |
| `layout`, `services_dir` | `multi-repo`, `source-code` | tempat repo service |
| `services` | `[]` | daftar service (terisi saat pasang) |
| `protected_branches` | `main`, `master`, `develop`, `production`, `staging`, `release/*` | tidak boleh commit/push langsung di repo service |
| `git` | `host`, `default_account`, `services` | akun per service (bagian 10) |
| `remap.legacy_months` | `2` | batas umur data sebelum ke `_legacy` |
| `tui` | `statusline: true`, `theme: kapsul`, `max_width: 120`, `background: dark` | status line; `background: light` untuk terminal terang |
| `knowledge_check.stale_commits` | `30` | knowledge dianggap usang setelah N commit baseline |
| `knowledge_check.baseline` | `{}` | branch deploy per service, mis. `{"api": "production"}`. Dipakai `knowledge`, bootstrap, dan `agy-review` tanpa `--base` |
| `learn` | `memory_chars: 3000`, `user_chars: 1500`, `skill_unused_days: 60`, `fact_unused_days: 120` | batas memori, skill, dan simpul memori yang dilaporkan lama tak dipakai |
| `update.autoPush` | `false` | push otomatis setelah update |
| `deny_commands` | daftar regex | perintah yang selalu diblokir (mis. `gh pr merge`, `npm publish`) |

### 4.3 Plugin pendamping (opsional, global)

| plugin | pasang | dipakai harness |
|---|---|---|
| ponytail | `claude plugin marketplace add DietrichGebert/ponytail` lalu `claude plugin install ponytail@ponytail --scope user` | badge `ponytail:<mode>` di status line; `/ponytail-review` sebelum `lucia-rv` (T-07) |
| hallmark | `claude plugin marketplace add nutlope/hallmark` lalu `claude plugin install hallmark@hallmark --scope user` | `hana-fe` untuk halaman baru/redesign (T-08): `sloplint` tanpa `--render`, cek visual lewat Claude in Chrome |

Harness tidak memasang atau memperbarui plugin ini.

---

## 5. Alur kerja harian

### 5.1 Buka sesi dengan tujuan

Jalankan `claude` di root, tulis tujuan di pesan pertama. Contoh: *"analisa promo checkout di event-backend, kenapa diskon dobel"*.
Agent membuat `docs/topics/<hari ini>/<slug>/` berisi `topic.md` dan `plan.md`. Nama topik tampil di status line. Jika judul tidak menghasilkan slug ASCII, topik memakai `topik-<hash pendek>` yang stabil untuk judul itu.

Service yang tampil dari aktivitas sesi mengikuti `services_dir` di konfigurasi harness.

### Gaya respons

Jawaban harness maksimal 8 baris kecuali pengguna meminta detail. Chat berisi hasil, satu baris bukti, dan langkah berikutnya bila berubah. Rincian masuk ke berkas topik atau lampiran. Dalam chat, sebut deskripsi tugas dan temuan agar jelas walau dibaca tanpa tabel. Klaim atau dugaanmu tentang kode atau penyebab masalah diperiksa dulu sebelum disetujui (O-15).

Bentuk jawaban mengikuti pertanyaannya (O-16), di semua project: "kenapa/bagaimana alurnya" → pohon, "posisinya di mana" (branch, PR, env) → jalur per branch, "apa keputusannya" → kartu. Satu diagram per jawaban, commit ditulis `sha · objektif`, dan jawaban kecil tetap teks biasa. Contohnya ada di `.claude/output-styles/harness.md`.

### 5.2 Diskusi

Agent menganalisa sebatas yang ditanya. Temuan (fakta dengan `path:baris`, atau dugaan) dan keputusan dicatat di `topic.md`. Pertanyaan keputusan cukup satu kalimat, dengan rekomendasi di urutan pertama bila ada opsi.

### 5.3 Rencana

Untuk perubahan yang tidak trivial, agent menulis 2–3 opsi beserta trade-off dan rekomendasinya di `## Pendekatan` `topic.md`, lalu kamu memilih sebelum tugas dibuat. Tugas ditulis ke `plan.md` dengan kolom nama, tugas, service, agent, dan status. Kolom `nama` pada tugas, temuan, dan keputusan memakai kebab-case deskriptif, mis. `harga-paket-default`. Topik lama tetap bisa dilanjutkan memakai format yang sudah ada. Sebelum menyentuh service, agent mengecek knowledge-nya (bagian 8).

### 5.4 Eksekusi

Eksekusi dimulai hanya setelah kamu bilang jelas: **"kerjakan"**, **"gas"**, atau **"lanjut eksekusi"**.
Orkestrator membagi tugas ke agent spesialis (paralel bila berkasnya tidak bertabrakan, migrasi selalu lebih dulu). Bukti (perintah, hasil test, link PR) masuk `## Aksi dan bukti` di `plan.md`. Sebelum push dan PR: `/ponytail-review` (bila terpasang), lalu `lucia-rv` dengan objektif, kriteria penerimaan, dan diff saja, tanpa usulan orkestrator. `VERDICT: clean` (tanpa BLOCKER dan MAJOR) dicatat dengan `node .claude/hooks/harness.mjs review <svc atau path repo> --clean`; guard menolak push branch kerja service yang HEAD-nya belum tercatat. Commit baru setelah review perlu review ulang. Tag dan repo root tidak dicek.

### 5.5 Tutup topik

Bilang **"topik selesai"**. Agent menulis:

| berkas | isi |
|---|---|
| `summary.md` | hasil topik, frontmatter `koreksi: N` |
| `docs/sessions/<hari ini>/<slug>.md` | rangkuman sesi |
| `docs/memory/INDEX.md` | satu baris topik selesai |
| `docs/knowledge/<svc>/summary.md` | catatan `## Menunggu merge` untuk perubahan yang belum merged |
| memori / skill | lewat skill `belajar` |

Balasan terakhir "siap /compact", lalu kamu ketik `/compact`.

### 5.6 Rangkum tanpa menutup

`/summarize [catatan]` kapan saja (mis. konteks hampir penuh), lalu `/compact`. Topik tetap terbuka.

### 5.7 Lanjutkan pekerjaan lama

Cukup kalimat biasa: *"lanjut topik promo checkout"*. Agent menjalankan `topic find promo checkout`, memilih yang cocok, lalu `topic use <tanggal/slug>` (topik tertutup dibuka lagi). Topik di `_legacy` dirujuk dengan topik baru `--ref`.

### 5.8 Struktur `docs/`

```
docs/
├── topics/YYYY-MM-DD/<slug>/   topic.md · plan.md · summary.md · lampiran/
├── sessions/YYYY-MM-DD/<slug>.md
├── memory/MEMORY.md · INDEX.md · f/<simpul>.md (setelah memori --pecah) · _arsip/
├── knowledge/<svc>/summary.md · patterns.md
├── _map.md                     peta service dan relasinya
└── _legacy/                    data lama hasil remap + INDEX.md
```

`docs/` di root kamu commit sendiri di `main`.

---

## 6. Tim agent

Sesi utama baru memakai `claude-opus-5-6` dengan effort medium. Tujuh agen menggunakan ID lengkap `claude-sonnet-5-6` atau `claude-opus-5-6` agar versinya jelas. Pastikan akun atau penyedia mendukung model tersebut. Pengaturan sesi atau parameter saat memanggil agen bisa mengubah model efektif. Lihat [konfigurasi model](https://code.claude.com/docs/en/model-config) dan [urutan pemilihan model agen](https://code.claude.com/docs/en/sub-agents#choose-a-model).

| agent | peran | model · effort | sebut dengan |
|---|---|---|---|
| `nikola-be` | backend: API, service, logika bisnis | Sonnet 5.6 · high | "be", "backend", "Nikola" |
| `hana-fe` | frontend: halaman, komponen, aksesibilitas | Sonnet 5.6 · high | "fe", "frontend", "Hana" |
| `freya-dba` | skema, migrasi, query berat (satu-satunya yang menyentuh migrasi) | Sonnet 5.6 · high | "dba", "database", "Freya" |
| `kofi-ops` | CI/CD, deploy, konfigurasi, container | Sonnet 5.6 · high | "ops", "devops", "Kofi" |
| `lucia-rv` | review diff read-only | Opus 5.6 · medium | "review", "Lucia" |
| `iris-au` | audit problem/issue sampai akar masalah, read-only; tanya-jawab dengan spesialis lewat orkestrator | Opus 5.6 · medium | "audit", "investigasi", "Iris" |
| `soren-qa` | uji API (`harness.mjs qa kirim`) dan UI (Claude in Chrome) dengan menjalankannya, di lokal atau di URL yang kamu sebut (hanya melihat); tidak mengubah kode; lihat [panduan QA](docs/qa-agent.md) | Sonnet 5.6 · high | "qa", "uji", "Soren" |
| `scout` | cari/baca kode cepat | haiku | otomatis |
| `runner` | jalankan test/lint/build | haiku | otomatis |

Contoh: *"suruh be perbaiki validasi kupon"* → `nikola-be`. *"Iris, kenapa checkout 500 sejak kemarin?"* → `iris-au` menelusuri, pertanyaannya ke spesialis diteruskan orkestrator, hasil akhirnya akar masalah plus tugas perbaikan untuk spesialis.

### Opini kedua dari Antigravity CLI (opsional)

`agy -p` (headless) dipanggil sebagai reviewer kedua dari model lain, sesuai FAQ dan Terms Antigravity (memanggil CLI resmi sebagai tool atau subagent diizinkan; mengambil token, menjadikannya proxy model, atau berbagi akses tidak). Mati bawaan, aktif per root:

```json
"second_opinion": { "agy": true, "timeout_s": 600, "model": "gemini-4-neon-high", "model_audit": "gemini-4-neon-xhigh", "max_kb": 400 }
```

| hal | perilaku |
|---|---|
| model | nama dari `agy models`; level effort ikut nama (`-low`/`-medium`/`-high`/`-xhigh`). `model` untuk review, `model_audit` untuk `--audit` (kosong = pakai `model`; keduanya kosong = bawaan agy). Pakai keluarga Gemini: `lucia-rv`/`iris-au` sudah Claude, jadi model `claude-*` lewat agy tidak menambah sudut pandang (`doctor` memperingatkan, juga untuk nama yang tidak ada). Kuota Gemini dipakai bersama semua model Gemini (`agy usage`); `xhigh` paling boros |
| kapan (T-11) | diff lintas service, perubahan keamanan atau migrasi, atau `iris-au` melapor `AKAR: belum pasti` |
| cara | `node .claude/hooks/harness.mjs agy-review <topik atau kata> <svc> [--base <ref>] [--audit]`. Contoh `agy-review konfigurasi pesan api`. Kueri yang skornya seri menampilkan kandidat. Jika slug muncul pada beberapa tanggal, pilih ID `tanggal/slug` untuk use, close, review dan task. Membuka lagi topik menghapus tanggal tutup dan baris indeks selesai. |
| base | `--base` opsional. Harness mencoba ref yang diberikan, lalu padanannya di `origin/`. Tanpa `--base`, patokan service di `knowledge_check.baseline` dipakai lebih dulu (`origin/<branch>`, lalu lokal); tanpa patokan, urutannya `main`, `origin/main`, lalu branch default dari `origin/HEAD` lokal. Base yang terpilih dicetak dan disimpan di laporan. |
| isolasi | diff dan berkas yang berubah disalin ke folder sementara di luar root; agy bekerja di salinan itu lalu salinannya dibuang. Di headless agy menyetujui sendiri edit di folder kerjanya, tapi menolak perintah shell dan tulis di luar folder kerja (diuji di Windows, agy 1.5.13) |
| tidak dikirim | berkas rahasia, symlink, file biner, dan perubahan yang memuat pola rahasia. Jika `topic.md` terdeteksi memuat rahasia, review dibatalkan |
| pembatasan service | isi `second_opinion.allow_paths` dengan peta nama service ke glob relatif, mis. `{"api":["src/**","test/**"]}`. Service tanpa entri ditolak saat peta dipasang. Peta membatasi diff dan file, sedangkan `topic.md` tetap bagian dari review |
| exit code | Untuk review aktif, 0 berarti tuntas, 1 gagal, 2 tidak tuntas. Fitur mati juga menghasilkan 2 tanpa laporan baru. Skrip lama dapat memakai `--legacy-exit` untuk mempertahankan exit 0 saat laporan berhasil ditulis, lalu wajib memeriksa status JSON. |
| ukuran | `max_kb` membatasi total byte diff, isi file, dan `topic.md` |
| hasil | `docs/topics/<topik>/agy-<review/audit>-<svc>.json` (status `tuntas`/`tidak tuntas`/`gagal`, temuan, aksi yang ditolak agy, berkas yang coba ditulis). `lucia-rv`/`iris-au` memverifikasi tiap temuan; yang tidak terbukti dibuang |
| guard | `agy` langsung lewat Bash ditolak, kecuali `agy usage`, `agy models`, `agy --help` |
| data | menurut Terms, interaksi bisa dipakai Google untuk melatih model dan dibaca reviewer manusia. Matikan di **Settings** Antigravity, dan aktifkan hanya di root yang kodenya boleh dikirim. Periksa sensitivitas sebelum mengaktifkan karena pemindaian pola hanya mendeteksi format yang dikenal |

---

## 7. Memori dan belajar

### Draf perubahan mekanis dengan Antigravity

Spesialis backend, frontend, dan ops dapat meminta draf lewat `agy-task` jika `second_opinion.agy` aktif. Pakai ID atau slug topik dan sebutkan berkas target serta contoh pola dengan `path:baris`.

```bash
node .claude/hooks/harness.mjs agy-task 2026-11-10/uji-tugas api "Tambah tes untuk src/math.js:3. Ikuti pola test/math.test.js:10."
```

CLI menerima instruksi dan salinan berkas Git terlacak pada keadaan pohon kerja saat ini. `second_opinion.allow_paths` juga berlaku untuk task. Berkas rahasia, biner, symlink, metadata Git, serta `node_modules` dilewati. Aktifkan hanya untuk kode yang boleh dikirim ke layanan eksternal. `second_opinion.model_task` memakai `model` bila kosong dan diperiksa oleh `doctor`.

Harness menyimpan `agy-task-<svc>-<n>.json` dan, jika ada perubahan, `agy-task-<svc>-<n>.patch` pada folder topik. Kegagalan CLI menghasilkan laporan `gagal` tanpa patch. Spesialis meninjau patch, menjalankan `git apply --check`, menerapkan perubahan yang dipilih di branch kerja, lalu menjalankan tes. Catat pemakaian patch di `plan.md` dan laporan sesuai T-12. Tugas migrasi/skema, kode keamanan, kontrak lintas service, serta konfigurasi deploy/CI tetap ditangani langsung oleh spesialis.

### 7.1 Dua memori

| berkas | lingkup | batas | dimuat |
|---|---|---|---|
| `docs/memory/MEMORY.md` | project (konvensi, jebakan, keputusan) | `learn.memory_chars` 3000 | tiap sesi lewat `CLAUDE.md` |
| `~/.harness/USER.md` | pribadi, semua project (gaya, preferensi) | `learn.user_chars` 1500 | tiap sesi lewat `CLAUDE.md` |

Cek yang termuat: `/memory` di sesi claude.

Memori bawaan Claude Code (`~/.claude/projects/<root>/memory/`) tidak dipakai (B-09): guard menolak Edit/Write dan tulis lewat shell ke sana, dan `doctor` memperingatkan bila masih ada berkas. Pindahkan isinya ke simpul atau `USER.md` lewat tabel keputusan, lalu hapus berkas asalnya (`rm` ke folder itu boleh).

### 7.2 Skill `belajar`

Agent menjalankan `belajar` sendiri saat:
- kamu mengoreksi cara kerja, gaya, atau fakta (di giliran itu juga);
- topik ditutup;
- sebelum `/compact` atau `/summarize`.

Yang disimpan hanya yang ada buktinya di percakapan. Bisa juga dipanggil manual: `/belajar`.

Pemicu langsung: *"ingat: …"* (memori project), *"ingat user: …"* (profil), *"lupakan …"* (hapus baris). Memori format 1.x (entri dipisah `§`) dirapikan dulu dengan `node .claude/hooks/harness.mjs memori --rapikan`.

### 7.2b Memori berjaringan (2.4.0)

`MEMORY.md` satu berkas cepat penuh. Setelah dipecah, tiap fakta project jadi satu simpul kecil yang saling bertaut, dan `MEMORY.md` memuat ringkasan simpul berdasarkan kekuatannya.

| hal | perilaku |
|---|---|
| validasi saat membaca | `memori --bangun` dan `ingat` melewati simpul di atas 1.000 karakter termasuk metadata atau yang isinya ditolak guard. `memori`, `memori --bangun` dan `doctor` menyebut slug dan alasannya. Berkas sumber tetap utuh. Setelah memperbaiki simpul, jalankan `memori --bangun` lagi. |
| integritas simpul | `memori --pecah` menolak simpul di atas 1.000 karakter termasuk metadata sebelum publikasi. Pisahkan fakta panjang secara manual. `--pakai` hanya mengubah `kuat` dan `dipakai`, mempertahankan metadata tambahan dan isi asli |
| simpul | `docs/memory/f/<slug>.md`: frontmatter `tag`, `asal` (topik asal), `kuat`, `dipakai`, dan opsional `ringkas:` satu kalimat (target ≤ 100 karakter, subjek → aturan atau aksi). Target isi satu fakta ≤ 400 karakter. Simpan bukti panjang di topik; `Terkait: [[simpul]], [[knowledge:<svc>]], [[topik:<tanggal>/<slug>]]` |
| working set | `MEMORY.md` disusun `memori --bangun` dari simpul terkuat (lalu yang paling baru dipakai) sampai batas `learn.memory_chars`. Tiap baris berisi ringkasan maksimal 160 karakter dan `[[slug]]`. Jika `ringkas:` kosong, dipakai kalimat pertama atau baris pertama isi. Tetap dimuat tiap sesi; jangan diedit langsung (guard menolak) |
| memanggil | `node .claude/hooks/harness.mjs ingat <kata>`: cocokkan tag, nama, isi; ikut tautan satu lompatan (keluar dan masuk); sebut topik/knowledge yang dirujuk. Urutan B-04: memori → `ingat` → skill → knowledge → `topic find` → kode |
| menguat | `ingat` mencatat simpul dengan skor tertinggi (maksimal 3); `topic close` menaikkan `kuat` simpul itu sekali lalu mengosongkan catatan (`.claude/state/memori-dipanggil.json`). Simpul lain yang terbukti menjawab → `memori --pakai <simpul>` (kuat +1). Simpul hasil migrasi memakai tanggal berkas asal untuk `asal` dan `dipakai` |
| audit | `memori --audit` (hanya baca): simpul tidak valid, di atas target, tanpa ringkasan, tautan ke simpul yang tidak ada atau diarsip, rujukan topik/knowledge yang hilang (topik di `docs/topics/` atau `docs/_legacy/` dianggap ada), dan kapasitas working set. Semua item ditampilkan. Perbaikan lewat Edit atau skill `belajar` setelah kamu setuju |
| lupa | hanya dilaporkan: simpul di luar working set yang tidak dipakai > `learn.fact_unused_days` (120) muncul di `memori`/`growth`. Arsip lewat `memori --arsip <simpul>` setelah kamu setuju; tidak ada yang diarsip otomatis |
| cakupan | per root. `USER.md` tetap satu berkas |
| `"ringkas memori"` | skill `belajar` melengkapi atau memendekkan ringkasan dulu. Isi > 400 karakter boleh dipadatkan jika ada tautan ke folder topik yang masih ada. Jika tidak, isi tetap dan agent bertanya dulu. Laporan mencantumkan slug yang dipadatkan atau dilewati dan working set sebelum → sesudah. `memori` menampilkan jumlah ringkasan > 100 karakter dan maksimal 5 contoh slug |
| `"ingat: …"` / `"lupakan …"` | jadi tulis simpul + `memori --bangun` / `memori --hapus <simpul>` |

`ingat <kata>` adalah perintah yang dijalankan agent untuk memanggil fakta; *"ingat: …"* dari kamu tetap berarti menyimpan.

**Migrasi** (sekali per root, `docs/memory/MEMORY.md` tiap root terpisah):

| # | langkah | perintah |
|---|---|---|
| 1 | `doctor` menyebut INFO "memori masih satu berkas"; agent menawarkannya sekali (B-08) | `node .claude/hooks/harness.mjs doctor` |
| 2 | rencana: tiap baris `- ` → nama simpul, tag (service yang disebut), asal (tanggal pertama yang tidak melewati hari ini; bila cocok satu topik, langsung ke topik itu. Jika tidak ada tanggal yang memenuhi, asalnya `MEMORY.md`). Belum menulis apa pun | `node .claude/hooks/harness.mjs memori --pecah` |
| 3 | terapkan: simpul ditulis (kuat 1), `MEMORY.md` disusun ulang dari ringkasan (isi lengkap tersimpan di simpul), cadangan di `.claude/state/MEMORY.md.bak` | `node .claude/hooks/harness.mjs memori --pecah --apply` |
| 4 | tautan: tidak ditebak script. Bertambah lewat skill `belajar` saat topik ditutup, atau sekaligus: *"tautkan memori"* | — |
| 5 | tinjau lalu commit `docs/` di `main`. Batal: hapus `docs/memory/f/`, lalu `git checkout -- docs/memory/MEMORY.md` | `git status` · `git diff` |

### 7.3 Skill hasil belajar

Cara kerja berulang jadi `.claude/skills/<nama>/SKILL.md` dengan frontmatter `asal: belajar` dan `dibuat`. Claude Code memuatnya otomatis menurut deskripsi. Skill milik harness tidak boleh diubah agent (dijaga guard lewat `.claude/harness.manifest.json`).

### 7.4 Laporan growth

Sejak 2.9.0, `growth` menambahkan laporan 30 hari. Lihat [sumber data dan contoh CLI](docs/growth.md) serta [inspeksi sumber](docs/metrics-feasibility.md).
Metrik lokal aktif secara bawaan di `.claude/state/metrics/` dengan retensi 90 hari. Atur `"metrics": {"enabled": false}` untuk berhenti mencatat dan membaca metrik. Mulai 2.12.0, hook `SessionEnd` mencatat aktivitas lokal dan `metrics sync` memeriksa sesi yang terlewat. Atur `"metrics": {"auto_import": false}` untuk tetap memakai impor manual saja. [Cakupan, privasi dan pemulihan](docs/growth.md#impor-otomatis).

Sejak 2.11.0, terminal interaktif menampilkan [dashboard](docs/growth.md#dashboard-terminal) untuk inspeksi sesi, growth, doctor, knowledge dan memori. Jalankan perintah berikut tanpa pipa untuk melihat grafik. Inspeksi hanya membaca data. Lihat [impor subagent dan pemetaan jalur](docs/growth.md#inspeksi-sesi-dan-impor).

```sh
node .claude/hooks/harness.mjs metrics inspect --limit 20
node .claude/hooks/harness.mjs metrics inspect --detail
```

```bash
node .claude/hooks/harness.mjs growth --days 30 --compare
node .claude/hooks/harness.mjs growth --agent scout --json
node .claude/hooks/harness.mjs growth --review --memory --knowledge
```

Untuk laporan lengkap termasuk ringkasan lama, jalankan perintah berikut.

```bash
node .claude/hooks/harness.mjs growth
```

Koreksi dihitung dari 10 topik terakhir menurut tanggal penutupan. Nilai kosong dilewati. Laporan juga memuat ukuran memori, skill hasil belajar beserta pemakaian terakhir, status knowledge, koreksi per topik. Skill tidak dipakai > 60 hari disarankan diarsip:

```bash
node .claude/hooks/harness.mjs growth --arsip <skill>
```

Arsip dipindah ke `docs/_legacy/_lama/skills/<skill>` (tidak dihapus).

---

## 8. Knowledge service

### 8.1 Cek status

```bash
node .claude/hooks/harness.mjs knowledge [svc]
```

| status | arti | tindakan agent |
|---|---|---|
| belum ada | `docs/knowledge/<svc>/summary.md` tidak ada | bootstrap ringkas dulu |
| segar | baseline maju ≤ `stale_commits` sejak `source_commit` | pakai |
| usang | baseline maju > `stale_commits` | sebut di jawaban, segarkan bagian yang dipakai |
| ada (umur tidak terbaca) | baseline atau commit acuan tidak dapat diverifikasi | periksa ref dan `source_commit` sebelum menggunakan fakta |

Saat memeriksa service, `doctor` dan `growth` memperbarui cache `.claude/state/knowledge.json` untuk status line. Keduanya membiarkan isi dokumen knowledge tetap utuh.

Kolom baseline menampilkan `ref@sha (alasan)`. Prioritasnya patokan service di `knowledge_check.baseline` (alasan `config`), lalu `origin/HEAD` yang valid, kemudian production, main, master di origin, lalu lokal (`cadangan`). Patokan yang tidak ditemukan disebut di alasan, mis. `config rilis tidak ada; origin/HEAD`. Isi patokan untuk service yang di-deploy dari branch selain `origin/HEAD` agar status "usang" tidak palsu. Bootstrap mengikuti kolom ini walau summary belum tersedia; beberapa service sekaligus dijalankan per gelombang maksimal 4 `scout`.

### 8.2 Bootstrap

| mode | kapan | hasil |
|---|---|---|
| ringkas | otomatis saat topik pertama menyentuh service tanpa knowledge | `summary.md` ≤ 40 baris |
| lengkap | kamu minta: `/bootstrap <svc>` | `summary.md` ≤ 80 baris, `patterns.md`, baris di `docs/_map.md` |
| konfirmasi merge | catatan "menunggu merge" sudah merged | fakta dipindah, baris dihapus |

### 8.3 Catatan "menunggu merge"

Saat topik ditutup, perubahan yang belum merged dicatat di `summary.md` service:

```
## Menunggu merge
- 2026-11-26 · promo-checkout · fix/promo-dobel@a1b2c3d · validasi kupon dipindah ke service
```

`harness.mjs knowledge` memeriksa tiap baris dengan `git merge-base --is-ancestor`; yang sudah merged dipindah ke fakta oleh skill `bootstrap`.

---

## 9. Status line

```
▐event▌ ▐promo-checkout▌ event-backend*, event-web? · Opus 5.6 · medium · ponytail:full
▐konteks 72% !▌ 144k/200k · 5j 61% ! · 7h 30% · +310 −88
```

| bagian | sumber |
|---|---|
| nama root | `harness.config.json` → `project` / nama folder |
| topik sesi | dibaca dari transcript sesi ini (bukan topik terakhir di disk) |
| service | service yang disentuh topik; `?` knowledge belum ada, `*` usang |
| model · effort | Claude Code |
| `ponytail:<mode>` | `~/.claude/.ponytail-active`, bila plugin terpasang |
| konteks | token respons API terakhir dibagi jendela auto-compact (`/autocompact`, `autoCompactWindow`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`) bila diatur, selain itu jendela model |
| 5j, 7h | batas pemakaian dari respons API terakhir; jam reset muncul saat ≥ 85% (7h dengan nama hari: `reset Sen 06:00`) |
| `+N −M` | baris berubah; hanya bila sesi punya topik |

| tanda | arti |
|---|---|
| `?` setelah service | knowledge service belum ada |
| `*` setelah service | knowledge service usang |
| `~` setelah service | umur knowledge belum dapat diverifikasi |
| `!` | 60–84% (kuning) |
| `!!` | ≥ 85% (merah) |
| `konteks ?` | belum ada respons API di sesi ini |
| `status line galat: …` | baca `.claude/state/statusline.log` |

Baris terlalu lebar: yang dibuang lebih dulu ponytail, model, `+N −M`, service, token; topik dipersingkat dengan `…`. Konteks, batas yang ≥ 60%, dan jam reset selalu tampil.

Tema (`tui.theme`): `kapsul` (bawaan), `tenang`, `kontras` (untuk terminal gelap), `mono` (otomatis bila `NO_COLOR`). Terminal berlatar terang: `"tui": { "background": "light" }`. Tiap jalan dicatat di `.claude/state/statusline.log`.

---

## 10. Akun git per service

### 10.1 Konfigurasi

```json
"git": { "host": "github.com", "default_account": "akun-kantor", "services": { "<svc-pengecualian>": "akun-pribadi" } }
```

Root memakai akun `gh` aktif. Konfigurasi ini hanya untuk repo di `source-code/`.

### 10.2 Pasang

```bash
node .claude/hooks/harness.mjs git-auth
```
```bash
node .claude/hooks/harness.mjs git-auth --apply
```

| remote | hasil |
|---|---|
| SSH beralias (`git@github-work:org/repo.git`) | `SSH <alias>: helper tidak perlu`; kunci SSH sudah memilih akun |
| HTTPS | credential helper lokal yang meminta `gh auth token --user <akun>`; token tidak ditulis ke berkas |
| GitLab / host lain | belum didukung |

### 10.3 Perintah `gh` di repo service

```bash
GH_TOKEN="$(gh auth token --user <akun>)" gh pr create -R <owner/repo> ...
```

Untuk HTTPS, status terpasang memerlukan penanda akun dan urutan helper yang sesuai. `git-auth which <svc>` mencetak akun, `git-auth repo <svc>` mencetak `owner/repo`. Jangan `gh auth switch` dan jangan logout akun.

### 10.4 Commit dan PR atas nama kamu

Commit, PR, dan komentar di repo service tanpa penanda AI (aturan G-07). Body PR memakai Ringkasan, Titik perubahan dengan permalink ke commit, Verifikasi, dan Risiko bila relevan (G-08). Titik perubahan menjelaskan dampak perilaku berdasarkan baris sisi baru diff. Merge PR selalu kamu yang melakukan.

---

## 11. Guard keamanan

Hook `PreToolUse` (`.claude/hooks/guard.mjs`) menolak payload yang tidak valid dan memeriksa path tujuan aktual sebelum edit. Aturan shell menggunakan parsing dan pencocokan pola. Gunakan izin tool dan sandbox Claude Code untuk membatasi akses filesystem dan jaringan.

| kelompok | contoh |
|---|---|
| secret | baca/tulis `.env`, kunci privat, `credentials`; cetak env/token (kecuali di dalam `$(...)` atau ke `/dev/null`); `~/.secrets` di luar `$(cat …)` dalam curl/wget, atau curl `-v` saat memakainya |
| git destruktif | `reset --hard`, `clean -f`, `branch -D`, force push, `--no-verify` |
| branch dilindungi | push ke branch dilindungi; commit di branch dilindungi pada repo service (root boleh commit `docs/` di `main`) |
| shell berbahaya | `rm -rf` luas, `curl … \| sh` |
| `deny_commands` | `gh pr merge`, `npm publish`, `terraform apply`, `DROP TABLE`, dst. |
| memori dan skill | melebihi batas karakter, pola injeksi/secret di `MEMORY.md`, `USER.md`, simpul `docs/memory/f/`, `.claude/skills/**`; mengubah skill milik harness; edit langsung `MEMORY.md` setelah memori dipecah; simpul > 1.000 karakter; simpul baru atau yang bertambah panjang melewati `ringkas:` 100 / isi 400 karakter |
| memori lewat shell | redirect, `tee`, `sed -i`, `cp`/`mv`/`rm`, fungsi shell dengan path relatif dari dalam `docs/memory/f`, dan skrip Python/Node yang menulis sambil menyebut path memori; tulis ke memori bawaan Claude Code |
| review sebelum push | `git push` branch kerja di repo service tanpa catatan `harness.mjs review <svc> --clean` untuk HEAD itu (T-07) |

### Token untuk curl (S-07)

Token API disimpan user di `~/.secrets/`, satu berkas per token, nama bebas:

```bash
mkdir -p ~/.secrets && chmod 700 ~/.secrets
```

```bash
printf '%s' 'TOKEN' > ~/.secrets/<nama> && chmod 600 ~/.secrets/<nama>
```

Agent menulis dan menjalankan curl dengan token dibaca saat itu juga, tanpa pernah melihat nilainya:

```bash
curl -X POST "https://api.example.com/v1/orders" -H "Authorization: Bearer $(cat ~/.secrets/<nama>)" -H "Content-Type: application/json" -d '{"id":1}'
```

Berkas berisi baris header utuh (`Authorization: Bearer …`) juga bisa: `-H @~/.secrets/<nama>`. Guard menolak `cat`/`echo`/`cp` ke `~/.secrets`, `$(cat ~/.secrets/…)` di luar curl/wget, curl `-v`/`--trace` saat memakai secret, serta Edit/Write ke `~/.secrets`; `Read(~/.secrets/**)` ditolak lewat `permissions.deny`. `ls` dan `test -f` boleh.

Tidak ada hook Stop, UserPromptSubmit, atau SessionStart.

---

## 12. Remap dan migrasi dari 1.x

### 12.1 Remap `docs/` lama

Di sesi claude: `/remap`. Agent menampilkan rencana dulu:

| data | tujuan |
|---|---|
| < `legacy_months` (2 bulan, menurut tanggal di nama) | `docs/topics/` atau `docs/sessions/` |
| lebih lama | `docs/_legacy/` + `INDEX.md` |
| `.harness/`, `.codex/`, `.agents/` | hanya dicetak skrip hapusnya; kamu yang menjalankan |

Setelah setuju, agent menjalankan `remap --apply`. Commit hasilnya sendiri di `main`.

### 12.2 Upgrade dari 1.x

1. Update seperti biasa (bagian 13). Hook alur, skill `/harness:*` lama, dan kunci config 1.x dibuang otomatis; `docs/` tidak disentuh.
2. Isi `git` di `harness.config.json` lalu `git-auth --apply`.
3. `/remap`, tinjau, commit.

---

## 13. Memperbarui harness

### 13.1 Satu atau semua project (disarankan)

```bash
node ~/agent-harness/scripts/harness-update.mjs ~/dev/project-a --dry-run
```
```bash
node ~/agent-harness/scripts/harness-update.mjs ~/dev/project-a
```
```bash
node ~/agent-harness/scripts/harness-update.mjs --all
```
```bash
node ~/agent-harness/scripts/harness-update.mjs ~/dev/project-a --rollback
```

Alurnya: pindah ke `main` bila bersih → `pull --ff-only` → update di tempat → satu commit lokal `chore(harness): update to vX.Y.Z` → `doctor`. Tidak di-push kecuali `update.autoPush` atau `--push`. Dari dalam sesi claude: `/harness:update`.

Commit harus terverifikasi dan `doctor --json` harus menghasilkan laporan valid tanpa baris GAGAL sebelum push. Jika commit ditolak, periksa `git status`. Jika pemeriksaan gagal, periksa `doctor` dan commit lokal yang dilaporkan. Gunakan `update --rollback` bila perlu. Rollback berhenti jika pembaruan sudah dibatalkan atau versi berubah lagi. Jika push ditolak, periksa remote dan commit lokal sebelum push manual. Menjalankan update pada versi sama tidak mengulangi push.

Dengan `--all`, kegagalan satu root tetap memberi kesempatan root lain diproses. Exit code akhir 1 berarti ada kegagalan. Tanpa remote, pembaruan tetap lokal.

`--no-pull` hanya melewati pull installer. Root dengan origin tetap menjalankan fetch dan pull saat update nyata. Untuk pemeriksaan lokal gunakan `--dry-run`.

Panduan [uji konsistensi dan review](docs/qa-2.6.5.md) mencakup persiapan sebelum update dan verifikasi sesudahnya.

### 13.2 Aturan update

- Hanya berkas milik harness yang diganti; rule/agent buatan kamu di `.claude/` dibiarkan.
- Berkas harness usang dibuang menurut `.claude/harness.manifest.json`.
- `harness.config.json` digabung: nilai kamu menang, kunci baru ditambahkan, kunci 1.x dibuang.
- Di `settings.json`, update memindahkan `claude-opus-5-5` ke `claude-opus-5-6` dan `claude-sonnet-5-5` ke `claude-sonnet-5-6`. Alias, ID khusus penyedia dan varian bersufiks tetap seperti semula.
- `settings.json`: `effortLevel`, `outputStyle`, atribusi, statusLine kustom, dan semua `permissions` milik kamu dibawa; hook kustom dilaporkan, tidak dibawa.
- Versi sama → tidak berubah; versi terpasang lebih baru → ditolak (`--force` untuk keduanya).
- Pohon kotor → berhenti; commit dulu atau `--allow-dirty`.

### 13.3 Daftar project

```bash
node ~/agent-harness/scripts/update-all.mjs --list
```

`--scan ~/dev` mendaftarkan project yang sudah ber-harness; `--add` / `--remove` mengatur manual. `update-all.mjs` tanpa opsi sama dengan `harness-update.mjs --all` (satu jalur update, langsung di `main`; branch `harness-update` lama tidak dipakai lagi). Plugin global baru termuat di sesi berikutnya (atau `/reload-plugins`).

---

### 13.4 Sudah pakai versi sebelumnya: langkah setelah update

Mulai 2.12.0, periksa pilihan `metrics.auto_import`, lalu jalankan `node .claude/hooks/harness.mjs metrics sync` sekali per root untuk memasukkan sesi lama dalam retensi. Lihat hasilnya dengan `node .claude/hooks/harness.mjs growth --days 30 --compare`. Lihat [panduan uji](docs/qa-2.12.0.md).

Update hanya mengganti berkas. Fitur 2.1 (memori, knowledge, skill hasil belajar) baru terasa setelah dipancing beberapa kali. Lakukan sekali per root, urut:

| # | langkah | cara / kalimat pemicu | hasil |
|---|---|---|---|
| 1 | (dari 1.x saja) migrasi | bagian 12.2: isi `git` → `git-auth --apply` → `/remap` | data lama rapi, akun git per service |
| 2 | buka sesi baru | tutup sesi lama, jalankan `claude` lagi | `CLAUDE.md` baru (import memori) termuat |
| 3 | cek pemasangan | `/harness:init` | `doctor` tanpa GAGAL; baris knowledge per service terlihat |
| 4 | cek memori termuat | `/memory` | `docs/memory/MEMORY.md` dan `~/.harness/USER.md` tercantum |
| 4b | (dari 1.x) rapikan memori `§` | `node .claude/hooks/harness.mjs memori --rapikan`, tinjau, lalu `--apply` | satu baris `- ` per fakta; `growth` menghitung benar |
| 5 | isi profil kamu | *"ingat user: jawab bahasa Indonesia, ringkas, keputusan pakai tabel rekomendasi dulu"* | `USER.md` berisi preferensi; berlaku di semua project |
| 6 | isi memori project | *"ingat: docs di-commit di main, service X pakai akun Y"* | `MEMORY.md` berisi fakta lintas topik |
| 7 | knowledge service utama | `node .claude/hooks/harness.mjs knowledge`, lalu untuk yang "belum ada": *"bootstrap <svc> lengkap"* | `docs/knowledge/<svc>/summary.md` + `patterns.md`; status line tanpa `?` |
| 8 | commit `docs/` | commit sendiri di `main` | memori dan knowledge tersimpan di repo |

Service lain tidak perlu di-bootstrap manual: versi ringkas dibuat otomatis saat topik pertama menyentuhnya.

**Pemicu harian agar harness makin pintar:**

| kalimat / perintah | yang terjadi |
|---|---|
| koreksi langsung: *"jangan begitu, harusnya …"*, *"lain kali …"* | `belajar` jalan di giliran itu; jadi memori atau skill |
| *"ingat: …"*, *"ingat user: …"*, *"lupakan …"* | tulis/hapus baris di `MEMORY.md` / `USER.md` |
| *"tutup"* saat agent menawarkan topik terbuka > 7 hari | topik lama ditutup ringkas; summary, catatan merge, `belajar` ikut jalan |
| *"topik selesai"* | summary, rangkuman sesi, catatan menunggu merge, `belajar` |
| `/summarize` sebelum `/compact` | rangkuman sesi + `belajar` |
| *"PR-nya sudah merge"* atau `/bootstrap <svc>` | catatan menunggu merge dipindah jadi fakta knowledge |
| *"bootstrap <svc> lengkap"* saat status line menunjukkan `*` | knowledge usang disegarkan |
| `node .claude/hooks/harness.mjs growth` (mis. tiap minggu) | lihat apa yang sudah dipelajari; arsip skill yang tidak terpakai |

Topik lama dari 2.0 tetap bisa dilanjutkan dengan kalimat biasa (bagian 5.7). Topik yang ditutup sebelum 2.1 tidak punya `koreksi:`; itu normal.

## 14. Referensi

### 14.1 CLI `node .claude/hooks/harness.mjs`

| perintah | guna |
|---|---|
| `doctor` | cek pemasangan, versi, knowledge, sisa 1.x |
| `topic new "<judul>" [--ref <topik>]` | buat topik |
| `topic list [--open] [--stale <hari>]` | daftar topik; `--stale` = terbuka dan tidak disentuh > N hari |
| `topic find <kata>` | cari di topik, sesi, dan `_legacy` |
| `topic use <tanggal/slug>` | jadikan aktif (buka lagi bila tertutup) |
| `topic close <tanggal/slug>` | tutup (butuh `summary.md`) |
| `topic active` | topik aktif |
| `remap [--apply] [--json]` | rencana / terapkan remap |
| `git-auth [--apply]` | status / pasang akun git per service |
| `git-auth which <svc>`, `git-auth repo <svc>` | akun dan `owner/repo` service |
| `knowledge [svc]` | status knowledge dan catatan menunggu merge |
| `growth [--arsip <skill>]` | laporan memori, skill, knowledge, topik (terbuka · impor · ditutup); arsip skill |
| `memori [--rapikan [--apply]]` | status memori (karakter, kandidat dipindah saat ≥ 90%; setelah dipecah: simpul, working set, yang lama tak dipakai); rapikan format 1.x (`§`) ke baris `- ` |
| `memori --pecah [--apply]` | rencana / terapkan: tiap baris `MEMORY.md` jadi simpul `docs/memory/f/<slug>.md` |
| `memori --bangun` | susun ulang `MEMORY.md` (working set) dari simpul |
| `memori --pakai\|--arsip\|--hapus <simpul>` | kuat +1 · pindah ke `docs/memory/_arsip/` · hapus; working set disusun ulang |
| `ingat <kata>` | panggil simpul yang cocok (tag, nama, isi) beserta tetangga dan rujukannya |
| `agy-review <topik> <svc> [--base <ref>] [--audit]` | opini kedua dari Antigravity CLI di salinan sementara (bila `second_opinion.agy` aktif) |
| `update [--all] [--rollback] [--dry-run] [--push]` | jalankan updater |

### 14.2 Skill

| skill | dipanggil | guna |
|---|---|---|
| `topic` | otomatis | buka, lanjutkan, tutup topik |
| `/summarize [catatan]` | kamu / otomatis saat tutup | rangkuman sesi ke `docs/sessions/` |
| `/belajar` | otomatis / kamu | simpan memori dan skill |
| `/bootstrap <svc>` | kamu / otomatis (ringkas) | knowledge service |
| `/remap` | kamu | rapikan `docs/` lama |
| `/antislop*` | hanya kamu | aturan kualitas UI dan tulisan; salinan dari [anti-slop](https://github.com/miqdadbadjuber/anti-slop) karya Miqdad Badjuber (bagian 14.5) |
| `/harness:init` | kamu | cek pemasangan dan akun git |
| `/harness:update` | kamu | perbarui harness |

### 14.3 Aturan (`.claude/rules/`)

| berkas | ID | isi |
|---|---|---|
| `output.md` | O-01..O-16 | jawaban langsung, ringkas, objektif, sebatas yang ditanya |
| `orkestrator.md` | T-01..T-12 | delegasi ke agent, bukti, review |
| `git.md` | G-01..G-08 | akun per service, branch kerja, dan body PR dengan titik perubahan |
| `security.md` | S-01..S-07 | data, secret, token curl, dependency, tindakan berisiko |
| `minimalis.md` | M-01..M-07 | ambil solusi terkecil |
| `knowledge.md` | K-01..K-04 | format knowledge service |
| `belajar.md` | B-01..B-08 | memori, belajar, cek knowledge, memori berjaringan |

### 14.4 Berkas harness di root

| path | isi |
|---|---|
| `AGENTS.md`, `CLAUDE.md` | aturan kerja; `CLAUDE.md` meng-import memori |
| `harness.config.json` | konfigurasi |
| `.claude/hooks/` | `guard.mjs`, `statusline.mjs`, `harness.mjs` + modul |
| `.claude/agents/`, `.claude/skills/`, `.claude/rules/` | tim, skill, aturan |
| `.claude/state/` | cache status line, knowledge, pemakaian skill, log (tidak di-commit) |
| `.claude/harness.version`, `.claude/harness.manifest.json` | versi dan daftar berkas milik harness |

### 14.5 Kredit pihak ketiga

| komponen | sumber | lisensi |
|---|---|---|
| skill `antislop`, `antislop-code`, `antislop-copywriting`, `antislop-human`, `antislop-layoutmobile`, `antislop-ui` | [miqdadbadjuber/anti-slop](https://github.com/miqdadbadjuber/anti-slop) v3.2.30 (`35b54dc`) oleh Miqdad Badjuber | MIT |
| bahan di `antislop-ui` dan `antislop-human` | "web-quality-skills" oleh Addy Osmani | MIT |

Teks aturan disalin (bukan plugin hulu) dengan sedikit penyesuaian; daftar perubahan dan teks lisensi lengkap di `THIRD_PARTY.md` dan `kernel/.claude/skills/antislop*/LICENSE*`.

---

## 15. Pemecahan masalah

| gejala | langkah |
|---|---|
| `※ recap` muncul | fitur Claude Code, bisa dimatikan lewat `/config` |
| `result:` / `needs input:` muncul | kemungkinan berasal dari mode sesi background Claude Code. Asalnya belum terverifikasi |
| status line hilang | sebelum 2.2.4: hilang setelah `cd` ke subfolder (path relatif) → update harness. Masih hilang: kirim isi `cat .claude/state/statusline.log`. Claude Code memang menyembunyikannya saat menu help dan prompt izin terbuka |
| `gh` di sesi claude 401 padahal di terminal normal | tutup dan buka ulang Claude Code; jangan logout akun |
| `git-auth` "belum terpasang" | `git-auth --apply` |
| `git-auth` "remote bukan github.com" | host lain belum didukung; pakai kredensial yang ada |
| `doctor` GAGAL | ikuti perbaikan di kolom keterangan, lalu jalankan lagi |
| USER.md tidak termuat | cek `/memory`; pastikan `~/.harness/USER.md` ada |
| update ditolak "pohon kotor" | commit dulu atau `--allow-dirty` |
| `growth` 0 fakta padahal memori berisi | format 1.x (`§`): `memori --rapikan` |
| `doctor` "MEMORY.md tidak sesuai simpul" | simpul atau format working set berubah: jalankan `memori --bangun` di tiap root yang memorinya sudah dipecah |
| `doctor` menyebut topik kosong | folder tanpa berkas berisi; boleh dihapus |
| `doctor` menyebut topik salah nama | berisi berkas; ganti nama sesuai isinya (`git mv`), jangan dihapus |
| perintah diblokir guard | baca alasan `[harness] DIBLOKIR: …`; tindakan berisiko dilakukan sendiri |

### Belum teruji

- Credential helper `git-auth` HTTPS di Windows (diuji otomatis di Linux).
- Import `@~/.harness/USER.md` di Windows.

---

## 16. Pengembangan harness

`install.mjs` adalah titik masuk installer. Modul di `scripts/installer/` menangani prasyarat, deteksi, persiapan staging, penggabungan settings, penerapan, dan laporan.

| perintah | guna |
|---|---|
| `npm test` | installer, update, topik, remap, guard, akun git, knowledge, growth |
| `node scripts/check-repo.mjs` | konsistensi repo |
| `node scripts/bump.mjs patch\|minor\|major\|X.Y.Z` | naikkan versi di `VERSION`, `package.json`, `plugin.json`, config kernel, `lib.mjs` |

CI menjalankan test dan check-repo di Linux dan Windows. Rilis: bump → PR → merge → tag `v<versi>` pada commit merge. Riwayat: `CHANGELOG.md`.

Lisensi: MIT. Komponen pihak ketiga: bagian 14.5 dan `THIRD_PARTY.md`.
