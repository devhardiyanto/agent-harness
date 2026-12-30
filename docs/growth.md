# Growth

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
- `--json` berisi agregat skema 1. `null` atau tanda — berarti belum ada data. Hitungan sampel nol tetap ditampilkan. `quality` memuat retensi dan jumlah duplikat atau baris tidak valid di seluruh penyimpanan. Setiap periode menampilkan versi pencatat.
- `growth --arsip <skill>` tetap operasi terpisah yang memindahkan skill. Jangan gabungkan dengan filter.

## Impor otomatis

Mulai 2.12.0, `SessionEnd` aktif secara bawaan pada instalasi baru dan update. Buka sesi baru. Pilih satu topik dengan `topic new` atau `topic use`, bekerja seperti biasa, kemudian keluar. Jalankan `growth --days 30 --compare` di root. Untuk memasukkan sesi lama dalam retensi atau sesi yang ditutup paksa, jalankan `node .claude/hooks/harness.mjs metrics sync`. Perintah ini aman diulang.

- **Pilihan lokal.** `metrics.auto_import: false` menghentikan hook dan inventaris berkas, sementara impor eksplisit serta laporan lama tetap tersedia. `metrics.enabled: false` mematikan seluruh metrik. Tidak ada panggilan model atau pengiriman transkrip.
- **Bukti.** Hook memeriksa ID dan lokasi transkrip induk dalam direktori Claude untuk root itu. Perlu hasil tool yang sukses untuk perintah `topic new`, `topic use` atau `topic close`, termasuk di dalam perintah gabungan, atau akses ke berkas dalam folder satu topik yang ada. Teks chat dan topik terakhir di status line tidak cukup. Membuat, memakai, menutup atau menulis topik adalah bukti kerja dan mengalahkan topik yang hanya dibaca atau disebut. Bukti kerja di dua topik membuat sesi ambigu. Tanpa bukti kerja, dua topik yang dirujuk juga membuatnya ambigu.
- **Tanpa topik pasti.** Aktivitas sesi ambigu dan sesi tanpa topik masuk total project, tetapi tidak ke angka per topik. Baris transkrip yang tak terbaca juga membuat topik tidak pasti.
- **Penyimpanan.** Setiap sesi yang diamati memiliki satu berkas `auto-<hash>.jsonl` di direktori metrik lokal. Baris pertama memuat waktu perubahan terakhir transkrip saat diperiksa dan status. Baris berikutnya hanya berisi metrik tersaring dengan ID yang di-hash. Tidak ada prompt, keluaran alat, nama topik atau jalur kode. Berkas kedaluwarsa dibersihkan saat hook berikutnya berhasil menulis. Retensi juga berlaku saat membaca.
- **Sesi lanjutan.** Sesi yang berakhir diproses beserta anak langsungnya. Setelah itu hook menyusulkan maksimal lima sesi dari tujuh hari terakhir yang belum diperiksa dan tidak berubah selama sepuluh menit. Susulan berikutnya tidak dimulai setelah 1,5 detik. Seluruh bukti sesi itu diperiksa ulang agar konflik dan hasil yang terlambat terdeteksi. Hanya snapshot sesi yang berubah yang diganti secara atomik. Jika sesi menjadi ambigu, atribusi ke topik sebelumnya ditarik. Impor eksplisit untuk topik yang berbeda diprioritaskan. Riwayat agent yang tugasnya ada di impor itu tetap dilengkapi dari snapshot. Satu sesi hanya dapat diimpor manual ke satu topik. Untuk topik sama, ID identik digabung saat pelaporan.
- **Sesi cabang.** Percakapan yang disalin ke sesi baru membawa ID pesan dan alat yang sama. Aktivitas itu dihitung sekali, dari sesi asal. Hanya aktivitas baru di sesi cabang yang ditambahkan. Ini juga berlaku bila keduanya diimpor manual, dengan urutan apa pun. Tanpa impor otomatis, sesi asal tidak dikenali: total tetap sekali, tetapi bisa masuk ke topik sesi cabang.
- **Hitung ulang.** Snapshot menyimpan penanda format dan pemetaan. Setelah `services`, `service_agents`, `path_agents` atau `retention_days` berubah, atau transkrip agent menyusul, sesi yang transkripnya masih ada berstatus belum diperiksa sampai `metrics sync` atau susulan hook berjalan.
- **Cakupan.** `auto_coverage` di laporan global menghitung sesi unik yang sudah diperiksa menurut waktu perubahan terakhirnya pada periode kini. Waktu setiap event menentukan periode pekerjaan. `unprocessed` menghitung sesi lokal yang transkrip induk atau agent-nya dimodifikasi dalam periode ini tanpa pemeriksaan terbaru, termasuk sesi aktif, sesi sebelum update atau sesi yang berakhir paksa. Nilai ini terpisah dari penyebut. Inventaris hanya membaca metadata. Sesi yang tidak tersedia di mesin ini tidak bisa dihitung. `failed` tetap total, dan dirinci menjadi `failed_available` (transkripnya masih ada), `failed_missing` (tanpa transkrip) dan `failed_unknown` (inventaris tidak terbaca). `historical` menghitung sesi yang berhasil dibaca dulu dan transkripnya kini tidak ada.
- **Sesi tanpa transkrip.** Sesi yang ditutup sebelum transkripnya ditulis tidak dicatat. Bila transkripnya pernah dibaca lalu tidak ada lagi, hasil baca terakhir tetap dihitung. Transkrip yang ada tetapi rusak, bertaut, atau tidak boleh dibaca tetap `failed`.
- **Sumber delegasi.** `delegation_sources` memisahkan panggilan agent pada periode laporan menurut ketersediaan transkrip sesinya. Riwayat tersimpan tetap dihitung selama dalam retensi. Sesi cabang yang sesi asalnya sudah terhapus tampil sebagai riwayat, walau salinannya masih bisa diperiksa.
- **Transkrip induk yang dipulihkan.** `metrics sync` memeriksa ulang sesi yang waktu berkasnya mundur atau isinya memendek. Bila waktu dan ukurannya sama persis, perubahan isi tidak terdeteksi. Transkrip yang waktunya lebih lama dari retensi tidak diperiksa ulang. Penambahan dalam 60 detik sejak diperiksa tidak masuk `unprocessed`, karena biasanya hanya metadata penutup sesi. `metrics sync` tetap memeriksanya sekali.
- **Transkrip agent yang hilang.** Aktivitas agent yang pernah tercatat dipertahankan selama masih dalam retensi dan panggilannya masih ada di transkrip induk. Aktivitas dalam retensi juga dihitung bila panggilannya sendiri sudah lewat retensi; panggilan dan token lama tidak ikut. Panggilan yang dibuat agent itu sendiri tidak ikut dipertahankan.
- **Status sync.** `lengkap` dan `sebagian` memakai exit 0. `gagal` memakai exit 1: tidak ada satu pun sesi yang terbaca, atau ada yang tidak tersimpan. Sesi ambigu dan tanpa topik bukan kegagalan. Snapshot sesi yang gagal tidak dihitung sampai sesi itu terbaca lagi; impor manualnya tetap dihitung. Transkrip yang seluruh isinya rusak termasuk gagal, yang rusak sebagian tetap dihitung, dan yang kosong berstatus tanpa topik. Awal ID sesi yang gagal ditampilkan untuk `metrics inspect --session`.
- **Batas.** Jika hook terhenti, penyimpanan terkunci atau batas waktu klien terlewati, laporan bisa tetap memakai snapshot terakhir. Jalankan `metrics sync` untuk memeriksa ulang. Panggilan reviewer tidak membuktikan verdict. Pesan pengguna tidak membuktikan intervensi. Tanggal tutup dan fakta memori tidak diubah.
- **Topik tanpa tanggal tutup.** `topic dates` menampilkan usulan beserta buktinya. Commit yang menambah empat rangkuman atau lebih dianggap migrasi dan tidak dipakai. Tinjau usulan, lalu jalankan `topic dates --apply`. Tanggal dari git menunjukkan kapan `summary.md` dibuat, jadi cek bila topik ditutup jauh setelahnya.

## QA pada root nyata

Tutup sesi Claude di root itu, lalu jalankan dari checkout repo ini. Skrip memakai hook dari checkout, tanpa memasang update.

```sh
node scripts/qa-growth.mjs /path/root-a /path/root-b
```

ID tiap panggilan agent dibaca langsung dari transkrip, lalu dicocokkan dengan catatan Growth. Jumlah yang sama dengan ID berbeda tetap gagal.

| Hasil | Arti | Exit |
|---|---|---|
| PASS | Semua transkrip yang tersedia terbaca dan cocok | 0 |
| PASS WITH WARNINGS | Ada yang tidak bisa diuji atau dipulihkan, mis. sesi gagal tanpa transkrip | 0 |
| INCONCLUSIVE | Transkrip berubah selama QA karena sesi Claude masih berjalan. Tutup sesinya lalu ulangi | 1 |
| FAIL | Transkrip yang tersedia gagal dibaca, delegasi tidak cocok, penyimpanan rusak, sync tidak stabil, atau hook terlalu lama | 1 |

Rekonsiliasi dan hitungan gagal memakai seluruh masa retensi. Tanpa `--keep`, snapshot awal dikembalikan. Bila proses lain mengubah snapshot di antara langkah, QA root itu berhenti sebagai FAIL dan berkas tersebut tidak disentuh. Perubahan yang terjadi tepat saat sebuah langkah berjalan tidak bisa dibedakan, jadi tutup sesi Claude di root itu lebih dulu.

Bila hook SessionEnd melewati target, ukur tahapnya. Skrip ini hanya mencetak ukuran dan durasi, lalu mengembalikan snapshot.

```sh
node scripts/profile-hook.mjs /path/root-a
```

Target QA 5.000 ms adalah peringatan dini. Hook baru dihentikan Claude Code pada timeout 10.000 ms. Bila itu terjadi, data tidak hilang: `metrics sync` memprosesnya kemudian. Hook juga melewati sesi lain yang tertinggal bila ukurannya di atas 64 MB, supaya penutupan sesi tetap cepat. Sesi seperti itu menunggu `metrics sync`.

## Dashboard terminal

Di terminal interaktif, jalankan perintah langsung dari root project. `metrics inspect` membaca sesi lokal tanpa memasukkan data ke Growth. `growth` membaca catatan yang sudah disimpan dan dokumen project.

```sh
node .claude/hooks/harness.mjs metrics inspect --limit 20
node .claude/hooks/harness.mjs metrics inspect --session 1234abcd --detail
node .claude/hooks/harness.mjs growth --compare
node .claude/hooks/harness.mjs doctor --detail
node .claude/hooks/harness.mjs knowledge --detail
node .claude/hooks/harness.mjs memori
```

Inspeksi menampilkan distribusi peran berdasarkan jumlah panggilan dan hingga lima sesi terbaru. Gunakan `--detail` untuk melihat rincian seluruh sesi yang dipilih. Di Growth, panah membandingkan nilai periode ini dengan periode sebelumnya. Hari ini masih berjalan. Angka naik tidak selalu berarti perbaikan.

Warna mengikuti kemampuan terminal. Gunakan `NO_COLOR=1` untuk mematikan warna. Terminal sempit mengganti grafik dengan rasio. Keluaran pipa memakai teks tanpa ANSI. Jika Git Bash meneruskan stdout sebagai pipa, minta grafik tanpa warna dengan:

```sh
HARNESS_DASHBOARD=1 node .claude/hooks/harness.mjs metrics inspect --limit 20
```

Untuk otomasi, gunakan `--json` pada `doctor`, `metrics inspect` atau `growth`. Kolom baru bersifat tambahan. Skema laporan Growth dan inspeksi tetap 1.

### Memeriksa hasil tugas latar

Setelah update, jalankan dari setiap root. Perintah ini hanya membaca transkrip lokal dan tidak mengimpor metrik. Untuk memeriksa satu sesi, ganti `1234abcd` dengan awalan ID yang muncul di dashboard.

```sh
node .claude/hooks/harness.mjs metrics inspect --limit 20
node .claude/hooks/harness.mjs metrics inspect --session 1234abcd --detail
```

Baca angka dalam urutan berikut.

1. **Transkrip terkait** mengukur berapa panggilan yang punya berkas anak cocok. Sebuah berkas anak bisa ada walau hasil akhirnya belum diketahui.
2. **Kategori dikenali** mencakup spesialis, alias, bawaan dan plugin. Untuk kompatibilitas skema 1, `agents.unknown` di JSON masih mencakup bawaan dan plugin. Lihat `identities` untuk rinciannya.
3. **Hasil akhir** menghitung selesai, gagal, timeout dan batal dibagi semua panggilan langsung. **Berhasil dari hasil akhir** membagi jumlah selesai dengan jumlah hasil akhir. Misalnya 10 panggilan dengan 6 selesai, 2 gagal dan 2 belum terverifikasi menghasilkan cakupan 8/10 dan keberhasilan 6/8. Tanpa hasil akhir, keberhasilan ditampilkan sebagai tanda pisah. Kualitas kode tetap perlu diuji.
4. Di JSON setiap sesi, jumlah semua nilai `lifecycle` harus sama dengan `calls`. Jumlah `unverifiedReasons` harus sama dengan `lifecycle.unverified`. Periksa `--detail` jika jumlahnya besar. Bandingkan ID sesi yang sama karena daftar sesi terbaru berubah seiring waktu.

Untuk `queue-operation`, hanya `enqueue` dan `remove` dengan satu blok XML utuh yang dapat memberikan bukti. ID tugas harus cocok dengan satu peluncuran di sesi itu, ID alat wajib cocok, dan waktu notifikasi harus paling cepat saat peluncuran. Kedua operasi bisa membawa salinan bukti yang sama. Status diambil dari isi notifikasi. Menghapus entri antrean saja tidak menandakan tugas selesai. Salinan di `api-request-blob` dan pesan pengguna biasa diabaikan.

Sejak 2.11.2, parser menerima `<note>` sebagai isi tambahan. Tag di dalam catatan tidak menentukan status, identitas maupun durasi. Untuk diagnosis, buka `metrics inspect --detail` atau lihat `sessions[].queueXml` pada `--json`. Angka ini menghitung catatan antrean induk yang memuat penanda XML sebelum dicocokkan dengan tugas. Satu catatan yang diterima belum tentu cocok dengan peluncuran.

- `accepted` menghitung notifikasi yang lolos pembacaan awal.
- `structure` mencakup bentuk, tag atau urutan yang tidak didukung. `duplicate` berarti satu kolom XML berulang di dalam satu notifikasi.
- `identity`, `status` dan `metadata` menandai penolakan terkait identitas, status atau metadata pembungkus. Hanya satu alasan dihitung per catatan.

Lihat [prosedur QA](qa-2.11.2.md). Setelah pencocokan, periksa `unverifiedReasons` per tugas.

| Alasan di JSON | Makna |
|---|---|
| `missingId` | ID tugas atau sesi tidak tersedia atau tidak valid. |
| `ambiguousId` | Beberapa peluncuran di sesi yang sama memakai ID tugas yang sama. |
| `missingTool`, `toolMismatch` | ID alat hilang dari notifikasi antrean atau berbeda dari peluncuran. |
| `early` | Waktu notifikasi mendahului peluncuran. |
| `conflict` | Bukti identitas atau hasil akhir bertentangan pada pemindaian ini. |
| `noNotice` | Tidak ada notifikasi yang dapat dipakai, termasuk format atau status yang tidak dikenali. |

Untuk menguji impor, gunakan satu sesi yang seluruhnya membahas satu topik. Ikuti [langkah impor](#inspeksi-sesi-dan-impor) dengan topik yang sama. Bandingkan `growth --json` sesudah impor pertama dan pengulangan tanpa perubahan transkrip. Jumlah tugas dan token harus tetap. Impor ulang dapat menambahkan hasil yang belum ada. Hasil akhir lama yang sudah tersimpan tidak dihapus otomatis bila bukti baru bertentangan. Periksa konflik sebelum memakai Growth untuk evaluasi.

### Kualitas pengukuran

- `lifecycle` merangkum panggilan langsung per sesi. Hasil akhir meliputi selesai, gagal, timeout dan batal. `running` hanya jika ada status aktif eksplisit pada catatan terakhir yang relevan. Ini bukan pemantauan proses secara langsung. Tugas tanpa bukti masuk `unverified`.
- Notifikasi XML harus berasal dari antrean atau metadata sistem yang dikenali. ID sesi, ID tugas, waktu dan ID tool bila tersedia harus cocok dengan peluncuran. Kutipan dalam pesan pengguna biasa dan teks hasil tool tidak dapat menetapkan status akhir tugas latar.
- `identities` memisahkan spesialis, alias, nama bawaan, nama dengan namespace plugin, peran kosong dan nama yang tak dikenal. Kategori plugin berdasarkan bentuk nama. Lima alias dari versi lama adalah `backend`, `frontend`, `devops`, `dba` dan `reviewer`. Peran lain tidak dipaksakan menjadi spesialis.
- `dedup` membagi pengulangan menjadi pesan, alat, tumpang tindih antarberkas dan konflik. Jika dua nilai berbeda untuk ID yang sama, pemeriksaan mengutamakan nilai pertama dan menghitung konflik. Periksa konflik sebelum memakai angka untuk evaluasi.
- `cache.read` dan `cache.creation` menghitung token pembacaan dan pembuatan cache yang dilaporkan per ID pesan. Growth menampilkan sampel dan total dalam `cache_read_input_tokens` dan `cache_creation_input_tokens`. Nilai kosong berbeda dari nol. Jangan menjumlahkan angka ini sebagai tagihan.
- `writes` mengelompokkan panggilan alat tulis berdasarkan lokasi dan ekstensi menjadi kode, dokumentasi, metadata dan lainnya. Kategori ini juga mencakup percobaan gagal. Ketepatan delegasi hanya memakai edit service yang berhasil dan dapat diklasifikasikan.
- Tidak perlu migrasi manual dari 2.9 atau 2.10. Impor ulang sesi yang sama pada topik semula dapat melengkapi bidang kosong, menghubungkan anak, dan menambahkan hasil tugas yang sebelumnya belum ada. Waktu, versi pencatat dan token yang sudah terisi tetap dipertahankan. Retensi yang dikonfigurasi tetap berlaku.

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
    "auto_import": true,
    "retention_days": 90,
    "service_agents": { "api": "nikola-be", "web": "hana-fe" }
  }
}
```

Tambahkan bagian ini ke harness.config.json sesuai kebutuhan. Pemetaan bawaan kosong. Retensi 1–3650 hari. Ketika nonaktif, data lama tetap di disk dan pencatatan baru berhenti. Metrik disimpan sebagai JSONL per bulan UTC di `.claude/state/metrics/` yang diabaikan Git. Baris valid kedaluwarsa dilewati saat baca dan dibersihkan pada penulisan berikutnya. Baris rusak perlu diperiksa sendiri. Jika penyimpanan sibuk atau tidak tersedia, pencatatan otomatis bisa terlewat. Operasi utama tetap berjalan.

File memuat waktu, versi, enum, angka dan hash SHA-256 untuk pengenal. Hash deterministik dapat dikaitkan antarcatatan. Perlakukan file sebagai data lokal privat. Jangan bagikan log mentah. Rujukan bukti disimpan sebagai hash, jadi pertahankan rujukan yang bisa dibaca dalam plan.md. Jangan memasukkan rahasia ke argumen terminal. Tidak ada layanan tambahan.

## Inspeksi sesi dan impor

Jalankan perintah berikut di setiap root. Perintah pertama hanya membaca lima sesi terbaru beserta transkrip anak yang dapat dihubungkan. Tidak ada penulisan metrik saat inspeksi. Gunakan `--limit 1` sampai `--limit 50` atau pilih satu sesi.

```sh
node .claude/hooks/harness.mjs metrics inspect
node .claude/hooks/harness.mjs metrics inspect --session 1234abcd --json
node .claude/hooks/harness.mjs metrics inspect --transcript /path/sesi.jsonl
```

Pemilih delapan digit heksadesimal mengikuti awalan UUID sesi atau hash nama untuk berkas ekspor. Pencarian dibatasi ke folder project di `~/.claude/projects` atau `$CLAUDE_CONFIG_DIR/projects`. Jika nama folder berbeda, pilihan ambigu, atau sesi berada di direktori lain, berikan jalur eksplisit. Pastikan sendiri bahwa sesi berasal dari project dan topik yang dipilih. Penyebutan nama topik dalam log belum membuktikan cakupan sesi.

Setelah memeriksa satu sesi yang hanya membahas satu topik, ganti tanggal, slug, dan ID contoh berikut. Atur pemetaan dulu karena impor berulang mempertahankan klasifikasi yang sudah tersimpan.

```sh
node .claude/hooks/harness.mjs metrics 2026-01-01/contoh --session 1234abcd --with-subagents
node .claude/hooks/harness.mjs growth --days 30
node .claude/hooks/harness.mjs doctor
```

Tanpa `--with-subagents`, impor hanya membaca berkas induk seperti 2.9.0. Opsi ini juga berlaku dengan `--transcript`. Cakupan impor tambahan terbatas pada anak langsung. Setiap panggilan Agent/Task dipasangkan ke satu hasil lewat sesi dan ID tool. Importir hanya mengikuti `agentId` yang valid ke `<sesi>/subagents/agent-<id>.jsonl`. ID yang rancu, metadata yang bertentangan atau tautan simbolik tidak memberi atribusi. Berkas yang belum ada dapat ditemukan saat impor ulang. Teks prompt, perintah shell, jalur edit, dan isi pesan tidak disalin ke penyimpanan.

### Membaca hasil

- `links.percent` menghitung panggilan dengan transkrip yang cocok. `missing` menunjukkan file atau direktori yang belum ada. `unknown` mencakup bukti yang kurang atau bertentangan.
- `launches.pending` menghitung peluncuran tanpa hasil akhir di periode yang sama. Status akhir memerlukan hasil tool atau notifikasi terstruktur dengan ID yang cocok. Notifikasi tanpa identitas yang cocok dan baris terakhir file tidak cukup. Durasi hanya berasal dari angka yang tersedia.
- `activity` menghitung panggilan Bash, Read dan alat tulis termasuk yang belum berhasil. Atribusi aktivitas mencakup sesi utama. Edit service untuk metrik ketepatan hanya dihitung setelah sukses. Bash tidak dianggap bukti edit.
- Token input dan output dihitung satu kali per ID pesan dalam sesi dan topik. Total token pada hasil delegasi diabaikan agar tidak menggandakan rincian. Nilai kosong berarti data tidak tersedia. Periksa `by_agent` dengan `growth --json`. Laporan dapat berbeda dari tagihan.
- `pending` saat impor mencakup tugas dan edit tanpa hasil. `pendingEdits` memisahkan jumlah edit yang masih menunggu. `recorded` adalah jumlah catatan diterima, termasuk yang sudah ada. Periksa jumlah event Growth sebelum dan setelah impor ulang.
- `doctor` melaporkan status penyimpanan per root, termasuk retensi, data kosong, dan masalah baca atau duplikasi. `installed_version` pada Growth terpisah dari versi pencatat event lama.

### Pemetaan untuk berbagai project

Atur hanya pemetaan yang sesuai dengan repo. Pemetaan bersifat opsional dan digunakan untuk mengukur kesesuaian edit. Pemetaan tidak menugaskan spesialis. Contoh untuk service bernama `api` di bawah `services_dir` mana pun:

```json
{
  "metrics": {
    "service_agents": { "api": "nikola-be" },
    "path_agents": { "api/resources/views": "hana-fe", "api/Dockerfile": "kofi-ops" }
  }
}
```

Untuk layout `single`, gunakan `root` sebagai nama service, misalnya `root/src/ui`. Direktori internal harness, memori, knowledge, topik dan sesi tidak masuk penyebut edit single. Gunakan slash dan huruf sesuai nama berkas. Migrasi dan workflow GitHub mendapat prioritas, kemudian jalur literal paling spesifik, lalu peran service. Jika peran aktual atau acuan tidak tersedia, edit tetap `unknown`.

## Batas impor

Importir memakai waktu dalam retensi, ID pesan dan pasangan tool_use/tool_result. Pesan sistem, hasil alat dan prompt subagent dikecualikan dari hitungan pesan manusia sejauh dapat dikenali. Periksa juga `invalid`, `skipped` dan `failed`. Perubahan melalui shell tidak dihitung sebagai edit. Satu panggilan dengan transkrip terkait belum membuktikan tugas selesai atau peran sesuai.

## Putusan berbukti

Orkestrator mengikuti T-13. Gunakan contoh berikut hanya pada fixture dengan topik dan bukti yang sesuai. Ganti ID dengan ID asli. Jangan mencatat task atau edit manual yang sudah diimpor. Dua sumber berbeda tidak otomatis dapat dikaitkan.

```sh
node .claude/hooks/harness.mjs metrics contoh task cek-1 completed --agent scout --evidence plan.md:10
node .claude/hooks/harness.mjs metrics contoh edit api-1 matched --agent nikola-be --evidence plan.md:11
node .claude/hooks/harness.mjs metrics contoh finding ID-1 rejected --source agy --evidence plan.md:12
node .claude/hooks/harness.mjs metrics contoh escape SHA-1 confirmed --source lucia --evidence plan.md:13
node .claude/hooks/harness.mjs metrics contoh review uji-1 blockers --source soren --evidence plan.md:14
node .claude/hooks/harness.mjs metrics contoh patch agy-task-api-1 modified --evidence plan.md:14
node .claude/hooks/harness.mjs metrics contoh test agy-task-api-1 passed --evidence plan.md:15
node .claude/hooks/harness.mjs metrics contoh fact kasus-1 correct --evidence plan.md:16
node .claude/hooks/harness.mjs metrics contoh pattern api-1 matched --agent nikola-be --evidence plan.md:17
node .claude/hooks/harness.mjs metrics contoh interventions 2 --evidence plan.md:18
```

Gunakan ID percobaan atau edit yang berbeda untuk setiap aktivitas. Untuk memperbarui keputusan, pertahankan ID tugas dan sumber, lalu rujuk bukti baru. Untuk agy gunakan ID eksekusi yang dicetak CLI diikuti tanda hubung dan nomor temuan mulai 1. Draf dan tes memakai nama laporan tanpa ekstensi. CLI mewajibkan rujukan untuk putusan terverifikasi, tetapi pemeriksaan isi bukti tetap tugas reviewer.

## Interpretasi

- Ketepatan delegasi membagi edit sesuai peran dengan seluruh edit yang bisa diklasifikasi. Target 90%. Edit unknown dilaporkan terpisah. Di layout multi-repo, edit service oleh sesi utama selalu tidak sesuai (T-01) dan jumlahnya tampil di `edits.direct`. Impor manual tanpa `--with-subagents` tetap mencatatnya sebagai unknown.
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
