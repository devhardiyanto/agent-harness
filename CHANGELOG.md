# Changelog

## 2.16.3
- Sesi yang ditutup sebelum transkripnya ditulis tidak lagi dicatat gagal. Bila transkrip yang pernah dibaca kemudian terhapus, hasil baca terakhir tetap dihitung. Catatan lama tidak diubah.
- Hook SessionEnd membaca transkrip besar lebih cepat. Sesi lain yang tertinggal di atas 64 MB menunggu `metrics sync`, supaya hook tidak melewati timeout.
- `scripts/qa-growth.mjs` memberi hasil `INCONCLUSIVE` bila transkrip berubah selama QA, dan menyebut kelompok angka yang berubah. Kerusakan penyimpanan tetap FAIL, termasuk yang baru muncul setelah sync pertama. Target dan timeout hook ditampilkan terpisah.
- Skrip baru `scripts/profile-hook.mjs` mengukur tahap hook pada root nyata, tanpa mencetak isi atau ID sesi.

## 2.16.2
- Growth membedakan sesi gagal yang transkripnya masih ada dari yang sudah tidak ada. Anjuran `metrics sync` hanya muncul bila transkripnya masih ada.
- Bagian baru `Sumber delegasi` menunjukkan berapa panggilan yang masih bisa diperiksa ulang dan berapa yang tinggal riwayat. Total token, tugas dan delegasi tidak berubah.
- Jumlah panggilan per peran menampilkan jenis agent: bawaan, plugin, tanpa identitas, atau tak dikenal. Aktivitas dan token tetap `unknown`, karena jenisnya hanya tercatat di panggilan.
- `metrics sync` memeriksa ulang transkrip induk yang dipulihkan dari cadangan lama. Sesi gagal yang pernah diimpor manual juga dicoba ulang, dan aktivitas yang ditambahkan kurang dari 60 detik setelah pemeriksaan tidak lagi terlewat.
- `scripts/qa-growth.mjs` mencocokkan identitas tiap delegasi, bukan jumlahnya, dan membedakan PASS, PASS WITH WARNINGS dan FAIL. Tanpa `--keep`, snapshot awal dikembalikan seluruhnya.
- JSON `growth` mendapat `failed_available`, `failed_missing`, `failed_unknown`, `historical` dan `delegation_sources`. Kolom lama tetap ada.

## 2.16.1
- Dua sesi yang menyalakan server bersamaan tidak lagi saling menimpa catatan, sehingga `qa stop` tetap bisa mematikan keduanya. Server yang dinyalakan 2.16.0 tetap dikenali.
- Cookie di `qa kirim` dipisah per alamat termasuk port, dan token di URL ikut menentukan user. `"Cookie": ""` mengirim permintaan tanpa sesi.
- Berkas token berisi baris header utuh ditolak walau tanpa spasi. Pesannya tidak menampilkan isi berkas.
- Token yang ditolak dibedakan dari hak akses: 403 hanya dianggap token kedaluwarsa bila jawabannya menyebut begitu.
- Growth menghitung sekali aktivitas sesi asal dan cabang yang diimpor manual. Catatan lama tidak dihapus.
- `metrics sync` memeriksa ulang sesi yang transkrip agent-nya menyusul, dan sesi lama setelah `retention_days` berubah.
- `metrics sync` menampilkan status lengkap, sebagian, atau gagal beserta awal ID sesi yang gagal. Perhatikan: exit 1 kini juga berlaku bila tidak ada satu pun sesi yang terbaca.
- Aktivitas agent yang sudah tercatat tidak hilang saat transkripnya terhapus, kecuali panggilan yang dibuat agent itu sendiri. Aktivitas dalam retensi dihitung walau panggilannya sudah lewat retensi.
- Transkrip yang seluruh isinya rusak kini berstatus gagal, bukan tanpa topik. Sesi yang sempat gagal dibaca pulih di sync berikutnya.
- Sync pertama setelah update menghitung ulang semua sesi dalam retensi.

## 2.16.0
- `soren-qa` menguji API sebagai beberapa user lewat token di `~/.secrets`. Daftarkan nama berkasnya di `qa.services.<svc>.tokens`, lalu cukup sebut `user-a` di prompt. Cara login service itu tidak berpengaruh.
- Service yang punya `tokens` hanya menerima token di daftarnya, jadi token production tidak bisa terkirim ke staging. Service tanpa `tokens` tetap menerima `{{rahasia:<nama berkas>}}` seperti sebelumnya.
- Subfolder di `~/.secrets` terbaca lewat `tokens`. `harness.mjs qa` menampilkan user uji dan berkas yang belum ada, tanpa isinya.
- Cookie di `qa kirim` dipisah per `{{rahasia:<nama>}}` di header, supaya sesi satu user tidak terbawa ke user lain atau ke kasus tanpa login.
- Token kedaluwarsa dilaporkan sebagai permintaan memperbarui berkasnya, bukan FAIL. `accounts` dan `login_ref` kini hanya untuk menguji form login.
- Ukuran ponsel dicek di awal uji UI. Bila jendela browser tidak bisa diubah, `soren-qa` langsung memintamu mengeluarkannya dari maximize.
- Uji UI berjalan satu per satu, dan screenshot disalin ke `lampiran/`. Uji API tetap boleh paralel.
- Pesan `qa start` untuk server milik sesi lain tidak lagi menyuruh menunggu.
- [Panduan uji](docs/qa-2.16.0.md), termasuk uji 2.15.0.

## 2.15.0
- Kerja sama antar sesi Claude diatur (T-15). Satu sesi utama melapor ke kamu. Permintaan ke sesi lain ditulis sebagai tiket di `lampiran/`, jadi penerimanya tidak perlu membaca chat.
- Sesi hanya saling membalas saat status berubah, dan berhenti setelah dua putaran perbaikan. Kamu dipanggil untuk izin, keputusan, dan hasil akhir.
- `harness.mjs qa pakai` dan `qa lepas` menandai Chrome atau server yang sedang dipakai satu sesi. Selama Chrome ditandai, `soren-qa` di sesi lain ditolak memakainya. `qa start` menandai server, `qa stop` melepasnya. Tanda Chrome habis setelah dua jam, tanda server berlaku selama servernya hidup.
- `soren-qa` yang kehabisan langkah dilanjutkan tanpa bertanya. Uji ulang perbaikan kecil memakai agent yang sama.
- `plan.md` topik baru punya bagian `Sekarang`, terpisah dari riwayat. PR yang membawa migrasi menyebut urutan rilisnya.
- [Panduan uji](docs/qa-2.15.0.md).

## 2.14.1
- `TaskStop` tidak lagi diblokir. Sejak 2.13.0 pola hook ikut mencegat alat lain, sehingga agent tidak bisa mematikan server yang ia nyalakan.
- Menutup celah `soren-qa`: agent bisa menjangkau alamat yang tidak kamu sebut, menjalankan program lain, dan mengubah kode lewat shell. Shell bebasnya diganti `harness.mjs qa kirim <berkas>`. Tiap alamat dan izin tulis diperiksa sebelum dikirim, dan rahasia disamarkan di bukti.
- Perlu tindakan: mengisi form di browser kini butuh `write: true` pada alamat halaman itu, juga di lokal. Tambahkan ke service frontend di `qa.services` bila form-nya ingin diuji. `localhost` dan `127.0.0.1` dengan port yang sama dianggap satu alamat.
- URL tetap dinamis. Alamat apa pun yang kamu tulis di chat bisa diperiksa, termasuk yang memakai port atau IP. Nama berkas seperti `README.md` tidak lagi dianggap alamat.
- Mencari `process.env` atau `import.meta.env` di kode tidak lagi dianggap membaca berkas rahasia.
- `qa stop` mencocokkan waktu mulai proses sebelum mematikannya, dan melapor bila server tidak mau berhenti.
- Config `"qa": {}` tidak lagi membuat perintah `qa` gagal. `login_ref` menolak semua berkas rahasia yang dikenal guard.
- [Panduan uji](docs/qa-2.14.1.md).

## 2.14.0
- `soren-qa` bisa memeriksa URL apa pun yang kamu tulis di chat, termasuk staging dan production, tanpa mengubah config. Bawaannya hanya melihat: guard menolak pengisian form dan permintaan tulis.
- Alamat yang tidak kamu sebut tetap ditolak. URL dari laporan agent, isi halaman, atau tempelan panjang tidak dihitung.
- Alur spesialis, uji, perbaikan, dan uji ulang berjalan tanpa diminta, maksimal dua putaran. Orkestrator berhenti dan bertanya untuk celah keamanan, keputusan desain, dan production.
- `qa start` dan `qa stop` menyalakan dan mematikan server lokal dari perintah di `qa.services.<svc>.start`. Server yang kamu nyalakan sendiri tidak dimatikan.
- `soren-qa` boleh login di alamat lokal dengan akun uji yang kamu daftarkan di `accounts` dan `login_ref`.
- Perhatikan: `qa.services` kini menerima alamat selain localhost. `write: true` di sana mengizinkan uji yang mengubah data. Ikuti [panduan QA](docs/qa-agent.md).

## 2.13.0
- Agent baru `soren-qa` menguji perubahan API dan UI dengan menjalankannya, sebelum review `lucia-rv` (T-14). Ia menyusun kasus dari objektif, wajib mencoba menggagalkan perubahan, dan melapor PASS, FAIL atau BELUM DIUJI per kondisi.
- `nikola-be` menyerahkan koleksi API Bruno di `docs/api/<svc>/`. `hana-fe` menyerahkan panduan halaman dan acuan UI di folder topik.
- Uji UI berjalan penuh lewat Claude in Chrome. Buka sesi dengan `claude --chrome`. Tanpa Chrome, hasilnya belum diuji, bukan lulus.
- Guard membatasi `soren-qa` ke alamat lokal. Uji yang menulis data butuh izin per service di `qa.services`. `harness.mjs qa` menampilkan kesiapannya.
- Keempat spesialis lebih hemat: pakai ulang, hapus yang jadi tidak perlu, baru menulis (M-08 sampai M-11). Function baru diberi satu kalimat tujuan. Dokumentasi lama dicocokkan dengan kode sebelum diubah. Komentar satu baris dan hanya untuk alasan. `lucia-rv` menagihnya sebagai MINOR.
- `freya-dba` memastikan jenis dan versi database production dan lokal sebelum menulis SQL. Penghematan tidak berlaku untuk skema dan data.
- Cara menguji tiap service dicatat di `docs/knowledge/<svc>/qa.md`.
- Setelah update, atur alamat service lokal. Ikuti [panduan QA](docs/qa-agent.md).

## 2.12.1
- Percakapan yang disalin ke sesi cabang kini dihitung sekali. Di dua project uji, 2.12.0 menghitung delegasi 6–10% dan token 4–6% terlalu tinggi.
- Edit service yang dilakukan langsung oleh sesi utama tampil sebagai pelanggaran T-01 dan mengurangi persentase kesesuaian. Sebelumnya edit ini tersembunyi di "tidak terklasifikasi".
- `metrics sync` menghitung ulang sesi setelah update ini atau setelah pemetaan service berubah. Tidak perlu lagi menghapus berkas `auto-*.jsonl`.
- Setelah update, jalankan `metrics sync` sekali per root. Persentase kesesuaian dapat turun karena edit sesi utama ikut dihitung.

## 2.12.0
- Growth mencatat delegasi, hasil tugas, durasi dan token di mesin lokal saat sesi berakhir. Buka sesi baru setelah update. Untuk tetap memakai impor manual saja, atur `metrics.auto_import` ke `false`.
- Sesi dengan satu topik kerja masuk angka topik itu. Sesi lintas topik atau tanpa topik tetap masuk total project. Membaca topik lama sebagai rujukan tidak membuat sesi ambigu.
- `metrics sync` memeriksa sesi dalam retensi yang belum tercatat, termasuk sesi sebelum update dan yang ditutup paksa. `SessionEnd` juga menyusulkan maksimal lima sesi dari tujuh hari terakhir.
- `topic dates` mengusulkan tanggal tutup dari `INDEX.md`, `summary.md` atau riwayat git. Berkas baru berubah dengan `--apply`.
- Perhatikan: impor manual sesi yang sudah tercatat manual di topik lain kini ditolak. Sebelumnya tugas dan tokennya dihitung dua kali.
- Dashboard menampilkan cakupan sesi, distribusi panggilan dan durasi rata-rata. [Panduan uji](docs/qa-2.12.0.md).

## 2.11.3
- Sesi utama baru, Lucia dan Iris memakai Opus 5.6. Nikola, Hana, Freya dan Kofi memakai Sonnet 5.6. Scout dan Runner tetap memakai Haiku. Tingkat effort tidak berubah.
- Update memigrasikan dua ID model resmi 5.5 di pengaturan project ke 5.6 dalam keluarga yang sama. Alias serta ID kustom tetap dipertahankan.
- Gunakan Claude Code 2.1.354 atau lebih baru dan buka sesi baru sesudah update. Pastikan model tersedia untuk akun dan penyedia yang digunakan.

## 2.11.2
- Inspeksi dan impor kini membaca notifikasi tugas dengan elemen `<note>`. Isi catatan tidak menentukan identitas, durasi atau status tugas.
- `metrics inspect --detail` menampilkan jumlah notifikasi XML yang diterima dan alasan penolakan sebelum pencocokan dengan tugas. JSON skema 1 mendapat penghitung `queueXml`.
- Lihat [bukti uji kandidat dan langkah verifikasi setelah update](docs/qa-2.11.2.md). Tidak perlu migrasi manual.

## 2.11.1
- Inspeksi dan impor mengenali hasil tugas latar dari antrean `enqueue` dan `remove` dengan ID sesi, tugas, alat dan waktu yang sesuai. Satu tugas dihitung sekali. Bukti akhir yang bertentangan dalam satu transkrip membuat status belum terverifikasi.
- Dashboard memisahkan agen bawaan, plugin dan peran tak dikenal. Cakupan hasil akhir, persentase selesai dan alasan tugas belum terverifikasi ditampilkan terpisah.
- Jalankan `metrics inspect --limit 20` untuk memeriksa riwayat lokal. Impor ulang sesi satu topik dapat melengkapi hasil yang sebelumnya kosong. Lihat [panduan QA](docs/growth.md#memeriksa-hasil-tugas-latar).

## 2.11.0
- Dashboard terminal menampilkan distribusi delegasi, aktivitas dan tren. Gunakan `metrics inspect --detail`, `doctor --detail` atau `knowledge --detail` untuk melihat rincian.
- Tugas latar mengenali notifikasi XML dari metadata dengan identitas yang sesuai. Tugas tanpa bukti akhir dipisahkan dari status aktif eksplisit.
- Inspeksi membedakan lima alias historis, kategori peran, penyebab duplikat dan jenis berkas yang ditulis. Token baca dan pembuatan cache dihitung terpisah.
- Impor ulang dapat melengkapi catatan lama tanpa menggandakan ID yang sama. Tidak perlu migrasi manual. Lihat [panduan dan batas pengukuran](docs/growth.md).

## 2.10.0
- Periksa sesi lokal tanpa menulis data lewat `metrics inspect`. Impor satu sesi dengan `--session` atau `--transcript`, tambahkan `--with-subagents` untuk mengikuti anak yang cocok.
- Growth merinci aktivitas, token, tugas asinkron, kecocokan transkrip dan cakupan klasifikasi per peran. Doctor memeriksa penyimpanan metrik.
- Pemetaan opsional `metrics.path_agents` mendukung jalur yang berbeda dalam satu service dan layout satu repo. Lihat [panduan](docs/growth.md).

## 2.9.0
- Growth menampilkan delegasi, intervensi, review, draf, pemakaian fakta dan pola per periode. Gunakan `growth --json --days 30 --compare` untuk dua periode.
- Pencatatan agregat lokal aktif secara bawaan dengan retensi 90 hari. Nonaktifkan lewat `metrics.enabled`. Impor transkrip memerlukan perintah eksplisit dan satu topik per berkas.
- `knowledge` melaporkan pola yang belum tersedia. Spesialis merujuk pola dan reviewer memeriksa penyimpangan.
- Laporan lama tetap muncul pada `growth` tanpa opsi. Pemanggil yang membaca teks perlu memperhitungkan bagian baru atau memakai `--json`.

## 2.8.4
- Bentuk jawaban mengikuti pertanyaannya (O-16): pohon untuk sebab-akibat dan alur, jalur per branch untuk posisi branch/PR/env, kartu untuk satu keputusan. Commit ditulis `sha · objektif`. Output style `harness` memuat contoh ketiganya.

## 2.8.3
- Installer tidak lagi mendaftarkan git worktree di `services_dir` sebagai service. Nama worktree yang sudah tercatat dari update sebelumnya dibuang dari `services` saat update.

## 2.8.2
- Agent memeriksa klaim atau dugaan user sebelum menyetujuinya dan menyanggah dengan bukti bila berlawanan (O-15).
- Perubahan yang tidak trivial mendapat bagian `## Pendekatan` di `topic.md`: 2–3 opsi dengan trade-off dan rekomendasi, dipilih user sebelum `plan.md` diisi.
- Spesialis memperbaiki bug setelah ada test yang gagal karena bug itu dan melaporkan "gagal sebelum → lulus sesudah". Repo tanpa test disebut di laporan beserta langkah verifikasi manual.
- Guard tidak lagi menolak perintah yang menyebut folder bernama `env` (mis. `docs/md/md01/_private/env`). `env` tanpa argumen dan `printenv` tetap ditolak.

## 2.8.1
- `memori --audit` menampilkan semua simpul bermasalah tanpa memotong daftar.
- Rujukan topik yang sudah dipindah ke `docs/_legacy/<tanggal>/<slug>` tidak lagi dilaporkan hilang.

## 2.8.0
- `knowledge_check.baseline` menetapkan branch deploy per service. `knowledge`, bootstrap, dan `agy-review` tanpa `--base` memakainya sebelum `origin/HEAD`. Kolom baseline kini menampilkan `ref@sha (alasan)`.
- `memori --audit` melaporkan simpul tidak valid, di atas target, tanpa ringkasan, tautan rusak, rujukan topik atau knowledge yang hilang, dan kapasitas working set tanpa mengubah berkas.
- Bootstrap beberapa service berjalan per gelombang maksimal 4 `scout`. Scout tidak menulis berkas, termasuk berkas sementara.
- Perhatikan: kolom baseline di `knowledge` berubah format. Skrip yang membaca kolom itu perlu menyesuaikan.

## 2.7.0
- Guard menolak tulis memori lewat shell, fungsi shell dengan path relatif, dan skrip Python/Node. Memakai Edit/Write tetap diperiksa batas dan isinya.
- Guard menolak simpul baru atau yang bertambah panjang melewati `ringkas:` 100 atau isi 400 karakter. Simpul lama tetap bisa dipadatkan.
- Memori bawaan Claude Code tidak dipakai (B-09): guard menolak penulisan ke sana dan `doctor` memperingatkan berkas yang tersisa.
- `ingat` mencatat simpul teratas dan `topic close` menaikkan kekuatannya sekali, tanpa menunggu `memori --pakai`.
- Push branch kerja repo service butuh catatan review `harness.mjs review <svc> --clean` untuk commit terakhir (T-07). `lucia-rv` dinilai terhadap objektif dan kriteria, dan `clean` berarti tanpa BLOCKER dan MAJOR.
- Perhatikan: push dari repo service kini ditolak sampai review dicatat. Tag, branch lain dan repo root tidak dicek.

## 2.6.6
- Review yang belum lengkap meminta satu pemeriksaan ulang. Temuan umum dengan lokasi kosong tampil sebagai `(umum)`.
- Guard memperingatkan saat konfigurasi rusak. CLI menjelaskan tipe pengaturan yang diharapkan.
- Memori melewati simpul yang melanggar batas atau aturan isi tanpa mengubah berkas asli. Laporan membaca tiap simpul sekali.
- Topik mempertahankan akhir baris saat ditutup dan dibuka kembali. Growth menolak benturan nama arsip.

## 2.6.5
- Installer, rule dan panduan delegasi mengikuti `services_dir`. CLI melaporkan konfigurasi rusak, memeriksa helper HTTPS dan menjelaskan cakupan `--no-pull`.
- Slug ganda memerlukan tanggal. Buka ulang membersihkan indeks selesai. Growth mengikuti tanggal penutupan dan mengabaikan nilai koreksi kosong.
- Bootstrap memakai baseline knowledge. Tanda `~` menunjukkan umur knowledge belum diketahui.
- Review memvalidasi isi temuan. Perhatikan perubahan exit code pada laporan gagal (1) dan tidak tuntas (2). Gunakan `--legacy-exit` jika pemanggil masih membaca status langsung dari JSON.
- Panduan reviewer mencakup commit, staged, unstaged dan file baru. Jalankan `npm run test:consistency` di repo installer untuk uji terfokus.

## 2.6.4
- Installer mempertahankan `ops/` dan komponen lokal di folder lama. Benturan dengan file lokal dilaporkan sebelum staging.
- Update memverifikasi commit dan laporan `doctor` sebelum push. Kegagalan commit, pemeriksaan atau push menghasilkan status gagal. `--all` tetap memproses root lain. Rollback berulang berhenti jika versi sudah berubah.
- `memori --pakai` hanya mengubah kekuatan dan tanggal pemakaian. `memori --pecah` memeriksa batas 1.000 karakter termasuk metadata sebelum menulis simpul.

## 2.6.3
- `memori` melaporkan ringkasan di atas target 100 karakter. Batas tampilan tetap 160 karakter.
- "ringkas memori" mendahulukan ringkasan, meminta persetujuan sebelum memadatkan isi tanpa rujukan topik yang masih ada, dan melaporkan perubahan working set.

## 2.6.2
- Body PR service memakai titik perubahan perilaku dengan permalink ke baris sisi baru diff. Laporan spesialis menyertakan titik perubahan sebagai bahan penyusunan PR.

## 2.6.1
- Working set menampilkan ringkasan maksimal 160 karakter plus tautan simpul. `ingat` tetap menampilkan fakta lengkap.
- Skill `belajar` menargetkan isi simpul maksimal 400 karakter dan menangani permintaan "ringkas memori". Laporan memori menunjukkan simpul yang panjang atau belum diringkas.
- Setelah `update --all`, jalankan `node .claude/hooks/harness.mjs memori --bangun` di tiap root yang memorinya sudah dipecah. Opsional: minta "ringkas memori" untuk simpul yang sudah ada.

## 2.6.0
- Pisahkan pemeriksaan prasyarat, penerapan instalasi, dan laporan akhir ke modul installer.
- Deteksi service dari aktivitas sesi mengikuti `services_dir`. Nilai frontmatter seperti `$&` ditulis secara literal.
- Judul tanpa slug ASCII mendapat slug stabil dari hash pendek.

## 2.5.1
- Jawaban ringkas dengan batas 8 baris, bukti singkat, dan penanda koreksi bila dugaan berubah. Laporan panjang spesialis disimpan di lampiran topik.
- Topik baru memakai nama deskriptif untuk tugas, temuan, dan keputusan. Topik lama tetap bisa dipakai.
- Ringkasan `agy-task` menyimpan rujukan berkas relatif ke service.

## 2.5.0
- Tambah `agy-task` untuk draf pekerjaan mekanis sesuai T-12. CLI bekerja di salinan berkas Git terlacak yang sudah disaring dan menghasilkan laporan serta patch bernomor. Spesialis meninjau, menerapkan bila sesuai, dan menjalankan tes.
- `second_opinion.model_task` dapat mengatur model task; `doctor` memeriksanya bersama model review dan audit.

## 2.4.2
- `agy-review` mencoba ref lokal dan remote. Tanpa base eksplisit, branch default remote menjadi fallback terakhir. Laporan dan ringkasan mencantumkan base terpilih.
- Topik dapat dicari dengan kata biasa. Kueri yang skornya seri menampilkan kandidat tanpa menjalankan review.
- Review membaca output terstruktur, membuang awalan `kode/` dari lokasi, dan menyembunyikan jendela konsol Antigravity di Windows, termasuk pada `doctor`.
- Migrasi simpul memakai tanggal pertama yang tidak melewati hari ini sebagai asal.

## 2.4.1
- Guard memblokir payload hook tidak valid dan memeriksa tujuan aktual penulisan. Guard berbasis aturan tetap perlu izin dan sandbox Claude Code.
- Review Antigravity menyaring diff, file berubah, dan topik sebelum dikirim, mendukung daftar path per service, dan memeriksa kegagalan CLI.
- Remap membatalkan operasi file saat penerapan gagal dan mencatat lokasi aktual di indeks. Instalasi membatasi path manifest dan commit ke perubahan harness.
- Migrasi memori menyiapkan seluruh simpul sebelum dipublikasikan. Operasi arsip mencegah penimpaan arsip lama.
- Runtime minimum Node.js 22. CI menguji patch Node 22 dan 24 terbaru pada Linux dan Windows.

## 2.4.0
Memori berjaringan: fakta project tidak lagi terpaku di satu berkas.
- **Simpul** `docs/memory/f/<slug>.md`: satu fakta per berkas dengan `tag`, `asal`, `kuat`, `dipakai`, dan tautan `[[simpul]]`/`[[knowledge:<svc>]]`/`[[topik:…]]`. `MEMORY.md` tetap dimuat tiap sesi tapi jadi working set: simpul terkuat yang muat di batas 3.000 karakter, disusun `harness.mjs memori --bangun`.
- **`harness.mjs ingat <kata>`**: memanggil simpul yang cocok (tag, nama, isi) beserta tetangga satu lompatan dan topik/knowledge yang dirujuk. B-04 jadi memori → `ingat` → skill → knowledge → `topic find` → kode.
- **`memori --pakai|--arsip|--hapus <simpul>`**: menguatkan, mengarsip ke `docs/memory/_arsip/`, atau menghapus simpul. Lupa hanya dilaporkan (`memori`, `growth`): simpul di luar working set yang tidak dipakai > `learn.fact_unused_days` (120); arsip setelah user setuju.
- **Migrasi `memori --pecah [--apply]`**: rencana dulu, lalu tiap baris `MEMORY.md` jadi simpul (tag dari nama service, asal dari tanggal baris dan topik di hari itu, kuat 1), cadangan di `.claude/state/MEMORY.md.bak`. Tautan tidak ditebak: diisi skill `belajar` atau atas permintaan "tautkan memori". `doctor` memberi INFO selama memori masih satu berkas, dan PERINGATAN bila `MEMORY.md` tidak sesuai simpul.
- **Aturan B-08** dan skill `belajar` (bagian 2b): cara menulis simpul. **Guard**: setelah dipecah, `MEMORY.md` tidak boleh diedit langsung; simpul dicek pola injeksi/secret dan maks 1.000 karakter; tulis simpul lewat shell ditolak.
- Cakupan per root; `USER.md` tetap satu berkas.

## 2.3.0
Opini kedua dari Antigravity CLI (opsional).
- **`harness.mjs agy-review <topik> <svc> [--base <ref>] [--audit]`**: diff dan berkas yang berubah disalin ke folder sementara di luar root, `agy -p` (headless, JSON terstruktur) menilai salinan itu, hasilnya ke `docs/topics/<topik>/agy-<mode>-<svc>.json`, salinannya dibuang. Berkas rahasia tidak dikirim. Status `tidak tuntas` bila agy menolak aksi atau jawabannya bukan JSON temuan; perubahan di salinan dicatat.
- **Aturan T-11**: kapan dipakai (lintas service, keamanan/migrasi, `iris-au` belum pasti). `lucia-rv` dan `iris-au` memverifikasi temuan agy sebelum dipakai.
- **Guard**: `agy` langsung lewat Bash ditolak (di headless agy menyetujui sendiri edit di folder kerjanya); `agy usage`/`models`/`--help` boleh.
- **Config** `second_opinion` (`agy: false` bawaan, `timeout_s`, `model`, `model_audit`, `max_kb`). `model` untuk review, `model_audit` untuk audit (kosong = `model`); nama dari `agy models`, effort ikut nama (mis. `gemini-4-neon-high`). **`doctor`** mengecek `agy`, mencocokkan model dengan `agy models`, dan memperingatkan model `claude-*` (opini kedua tidak beragam).
- Dasar keputusan: uji di Windows (agy 1.5.13): `--mode plan` tidak menulis tapi berhenti menunggu persetujuan; tanpa mode plan, edit di folder kerja disetujui sendiri, shell dan tulis di luar folder kerja ditolak (`denied_actions`); output tetap keluar saat di-redirect.

## 2.2.7
Token untuk curl lewat `~/.secrets/`.
- **Aturan S-07**: token API dibaca dari berkas user di `~/.secrets/<nama>` (nama bebas) hanya sebagai nilai di curl/wget: `-H "Authorization: Bearer $(cat ~/.secrets/<nama>)"` atau `-H @~/.secrets/<nama>`. Agent bisa menjalankan request tanpa melihat tokennya.
- **Guard**: menolak membaca, mencetak, menyalin, atau menulis `~/.secrets` (Bash, Edit/Write), substitusi `$(cat ~/.secrets/…)` di luar curl/wget, dan curl `-v`/`--verbose`/`--trace` yang akan mencetak header. `ls` dan `test -f` tetap boleh. `Read(~/.secrets/**)` masuk `permissions.deny`.
- **README** bagian 11: cara membuat berkas token (`printf '%s' 'TOKEN' > ~/.secrets/<nama>`, `chmod 600`) dan contoh curl.

## 2.2.6
Memori penuh: dipindah, bukan dipotong.
- **Pesan guard** saat `MEMORY.md`/`USER.md` lewat batas menyebut kelebihannya (`lebih 21`) dan baris kandidat: baris bertanggal dulu, lalu yang terpanjang. Agent diminta memindahkan fakta bertanggal atau khusus satu service ke `docs/knowledge/<svc>/` atau topiknya, bukan memotong kalimat sampai muat.
- **Skill `belajar`**: urutan saat memori penuh (riwayat bertanggal → topik/knowledge, fakta satu service → knowledge, gabungkan yang mirip).
- **`doctor`**: baris baru "kapasitas memori" (PERINGATAN sejak 90% batas). **`memori`** menampilkan kandidat untuk berkas yang ≥ 90%.
- **Agent baru `iris-au`** (Iris, Incident Auditor; opus): audit read-only untuk problem/issue sampai akar masalah. Pertanyaannya ke spesialis dijembatani orkestrator (T-10), hasilnya akar masalah, dampak, dan tugas perbaikan per spesialis.
- **Effort per agent**: spesialis sonnet (`nikola-be`, `hana-fe`, `freya-dba`, `kofi-ops`) `effort: high`; agent opus (`lucia-rv`, `iris-au`) `effort: medium`. Dicek `check-repo`.
- **Satu cara hitung** untuk guard, `growth`, `doctor`, dan `memori`: `\r\n` (Windows) dihitung satu karakter.

## 2.2.5
- **Status line**: jam reset batas 7 hari menyebut hari (`7h 87% !! (reset Sen 06:00)`), karena reset mingguan bisa beberapa hari lagi. Batas 5 jam tetap jam saja.

## 2.2.4
Status line tidak lagi hilang.
- **Tetap tampil setelah `cd`**: perintah status line mencari `.claude/hooks/statusline.mjs` dari folder kerja ke atas, sehingga tetap jalan saat sesi berada di `source-code/<svc>` (sebelumnya path relatif → skrip tidak ditemukan → baris kosong). Diuji dari subfolder lewat bash.
- **Galat tidak mengosongkan baris**: Claude Code membuang hasil sebelumnya saat satu kali gagal; kini skrip selalu keluar 0 dan menampilkan hasil terakhir sesi yang sama (`.claude/state/statusline.last`). Galat tetap dicatat di `statusline.log`.
- Input bukan objek (`null`) tidak lagi membuat skrip gagal.

## 2.2.3
Repo publik: tanpa nama internal.
- **Contoh netral**: akun git, organisasi, alias SSH, path, nama root, dan nama service di README, aturan `git.md`, komentar `gitauth.mjs`, test, dan CHANGELOG diganti contoh umum (`akun-kantor`, `github-work`, `~/dev/project-a`, `shop-api`).
- **Pemasangan tanpa `gh`**: README 3.1 memakai `git clone` biasa ke `~/agent-harness`; `gh` hanya untuk PR dan repo service privat.
- **Dokumen riwayat dibuang**: `PILOT.md`, `docs/HANDOFF.md`, `docs/v1.15/` (rancangan 1.x, tersedia di riwayat git). `ROADMAP.md` ditulis ulang sebagai daftar sisa 2.x.

## 2.2.2
Status line: angka token konteks persis.
- **Token = input + output respons terakhir**: angka sekarang sama dengan "/clear to save …" Claude Code (sebelumnya hanya input, selisih ±1k). Persen dihitung dari token yang sama, sehingga angka dan persen selalu cocok.
- **Format persis**: satu desimal untuk ribuan (`469.2k`), dua untuk juta (`1.25M`); nol di belakang dibuang (`200k`, `1M`).
- **Sesudah `/compact`**: token 0 ditampilkan `konteks ?` sampai respons berikutnya, bukan `0%` atau persen lama.

## 2.2.1
Status line, dari audit antislop (mode after; nomor 1–8, 10, 12, 13 disetujui, 9 dan 11 tidak).
- **Kontras**: kapsul root latar 23, topik latar 240, konteks merah latar 124 (teks putih ≥ 6:1); nama service memakai warna teks bawaan terminal; `tenang` redup = 90, merah tebal; `kontras` memakai teks tebal bawaan untuk root/topik (dirancang untuk terminal gelap). Opsi baru `tui.background: "light"` untuk terminal terang.
- **Makna tanpa warna**: penanda `!` (60–84%) dan `!!` (≥ 85%) pada konteks dan tiap batas 5j/7h, juga di mono; tiap batas berwarna sendiri (batas aman tidak ikut merah). Hijau/kuning/merah hanya untuk status; `+N −M` jadi teks redup.
- **Pemotongan berprioritas**: saat baris terlalu lebar, dibuang berurutan ponytail, model, `+N −M`, service, token; topik dipersingkat dengan `…`; jam reset ikut batasnya; `+N −M` satu segmen. Lebar dibaca dari terminal dulu, lalu `COLUMNS`.
- **Keadaan**: sebelum respons API pertama baris 2 tampil `konteks ?` (tinggi tidak melompat); saat galat, baris 2 menunjuk ke `.claude/state/statusline.log`.
- **Konsistensi**: satu aturan pemisah untuk semua tema; prefiks `▌` di tenang/kontras/mono dihapus (mono memakai `[ ]` seperti kapsul). Alasan dan rasio kontras tiap warna ditulis di kode; legenda tanda di README.

## 2.2.0
Pemeliharaan (hasil review sub agent) dan temuan uji di root nyata.
- **Satu jalur update**: `update-all.mjs` tanpa opsi menjalankan `harness-update.mjs --all` (langsung di `root_branch`, satu commit). Alur lama dengan branch `harness-update` dan `--cleanup-project` dibuang.
- **Tanpa mencocokkan teks**: `harness-update` menentukan "sudah terbaru" dari versi terpasang vs installer, dan membaca hasil `doctor --json` (opsi baru).
- **Test jalur update**: update di `main`, sudah terbaru, pohon kotor, folder hilang, `autoPush` ke origin, `--rollback`.
- **Satu sumber**: helper skrip di `scripts/util.mjs` (versi, JSON, tabel, `claude`, tulis atomik); path dan header `USER.md` dari `memory.mjs` untuk guard dan installer; `check-repo` ikut memeriksa versi di `lib.mjs` dan sintaks semua skrip; `antislop` masuk default config.
- **`deny_commands` digabung**: larangan bawaan (termasuk yang baru) selalu berlaku; daftar di config menambah, tidak mengganti.
- **Tulis atomik**: `projects.json`, `installer.json`, state topik, pemakaian skill, cache knowledge, `INDEX.md`, memori.
- **Topik** (uji event): folder berisi berkas tapi bernama dari path dilaporkan `doctor` sebagai "topik salah nama" (ganti nama, jangan hapus); hanya folder tanpa berkas berisi yang "topik kosong". Status 1.x `merged`/`done`/`promoted`, juga bila hanya di `summary.md`, dihitung ditutup.
- **Status line**: topik sesi tidak lagi hilang setelah transcript besar dilompati per 1 MB (penanda awal baris salah setelah blok tanpa baris baru).
- Bersih-bersih: kode mati dibuang (cek `root_branch dilindungi` yang selalu OK, `getInstaller`, opsi `skip`), `AGENTS.md` disamakan dengan kode (batas memori 3.000 karakter; aturan `freya-dba` bukan tugas guard).

## 2.1.3
Perbaikan bug dari review logika (sub agent).
- **Guard per segmen**: perintah dipecah per `&&`, `||`, `;`, `|`, baris baru, dan subshell (kutip dihormati); `cd`/`pushd` diikuti antar segmen, `git -C` dan path Git Bash `/c/...` dikenali. Tertutup: commit di branch dilindungi lewat `pushd`, `( … )`, path berkutip, atau baris baru; `git push origin :main`, `'main'`, beberapa refspec, `--all`/`--mirror`, `+refspec`, `-uf`; `echo "$(gh auth token)"` dan `echo $GH_TOKEN`; `rm -rf ./`, `~/`, `/*`, `--recursive --force`; menulis `MEMORY.md`/`USER.md` lewat shell. Tidak lagi salah blokir `git push feat && npm i --force`, `git log --grep push`, `git stash push`. Pola `deny_commands` rusak dilewati (dilaporkan `doctor`), tidak lagi memblokir semua perintah. Pembanding path MEMORY.md tidak peka huruf besar di Windows.
- **Memori**: `memori --rapikan` tidak lagi membuang baris berawalan `#` (mis. `#123`) di entri 1.x; MEMORY.md dicadangkan ke `.claude/state/MEMORY.md.bak`.
- **install --update**: `model`, `effortLevel`, `outputStyle`, `attribution`, `includeCoAuthoredBy`, statusLine kustom, dan semua kunci `permissions` milik user dipertahankan; hook kustom bentuk `command` + `args` dilaporkan; rule `svc-*.md` buatan user tidak dibuang; pesan pemulihan `--in-place` = `git reset --hard <tag>`.
- **Remap**: topik 2.x yang masih `open` tidak dipindah ke `_legacy`; `docs/topics/README.md` bukan topik.
- Berkas contoh seperti `.env.production.example` boleh ditulis.

## 2.1.2
Hasil review `growth` di tiga root project.
- **Memori 1.x**: `MEMORY.md`/`USER.md` dengan entri dipisah `§` kini terbaca (`growth` tidak lagi 0 fakta). Perintah baru `harness.mjs memori --rapikan [--apply]` mengubahnya ke satu baris `- ` per fakta dengan header 2.1 (USER.md dicadangkan ke `USER.md.bak`). `doctor` memberi PERINGATAN selama format 1.x masih ada.
- **Pemicu memori** (aturan B-06, B-07): "ingat: …" → `MEMORY.md`, "ingat user: …" → `USER.md`, "lupakan …" → hapus baris, lewat skill `belajar` di giliran itu juga.
- **Status topik**: `promoted` (1.x) dihitung ditutup; folder tanpa frontmatter `status` (hasil remap) = `impor`, bukan terbuka. `growth` menampilkan terbuka · impor · ditutup; topik aktif hanya dari topik terbuka; topik impor tanpa `topic.md` bisa ditutup.
- **Topik lama dan sampah**: `topic list --stale <hari>`; skill `topic` menawarkan menutup topik terbuka > 7 hari (mode ringkas) saat topik baru dibuat. `doctor` menyebut topik sampah (`tanpa-nama`, slug dari path, folder kosong) untuk dihapus sendiri.

## 2.1.1
Perbaikan status line dari uji di root project.
- **Konteks terhadap jendela auto-compact**: JSON status line hanya memberi jendela model (`context_window_size`, mis. 1M), sedangkan compact bisa diatur lebih kecil (`/autocompact 400k`). Status line kini membaca `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, lalu `modelSettings.<model>.autoCompactWindow` / `autoCompactWindow` di settings (local → project → user), dan menghitung `konteks %` serta `208k/400k` terhadap jendela itu bila lebih kecil. Angkanya kini sama dengan `/context`.
- **Service di status line**: hanya nama yang ada di `services` config atau folder `source-code/`; teks bebas di kolom service `plan.md` (mis. "keduanya") tidak lagi tampil.

## 2.1.0
Harness yang tumbuh (keputusan G1–G12, satu rilis). Diadaptasi dari learning loop Hermes Agent: memori dan skill dari pengalaman, plus pengetahuan service yang diperiksa sebelum eksekusi.
- **Knowledge berbukti** (G1–G3): `harness.mjs knowledge [svc]` menampilkan status per service (belum ada / segar / usang N commit terhadap baseline) dan catatan `## Menunggu merge` beserta status merged-nya. Initialize otomatis: service yang belum punya knowledge di-bootstrap ringkas saat pertama disentuh topik (skill `bootstrap` kini bisa dipanggil agent). Update otomatis: saat topik ditutup, tiap service yang berubah dapat baris "menunggu merge" (`branch@sha`), lalu dijadikan fakta setelah terbukti masuk baseline. Status line menandai service topik dengan `?` (belum ada) atau `*` (usang). `doctor` melaporkannya.
- **Label kepastian** (G2, aturan `O-07`): fakta (path:baris), dugaan, belum dicek; rencana dan eksekusi hanya dari fakta.
- **Memori hidup** (G4–G6): `CLAUDE.md` mengimpor `docs/memory/MEMORY.md` dan `~/.harness/USER.md` (dibuat installer bila belum ada), sehingga dimuat tiap sesi tanpa hook. Agent menulis sendiri lewat skill `belajar` (aturan `B-01`–`B-05`: hanya yang ada buktinya, satu fakta satu tempat). Batas 3.000/1.500 karakter (`learn.*`); guard menolak tulisan yang melewati batas, berisi perintah tersembunyi, secret literal, atau karakter tak terlihat.
- **Skill dari pengalaman** (G7–G9): skill `belajar` menyimpan cara kerja berulang dan koreksi user sebagai skill proyek `.claude/skills/<nama>/` (`asal: belajar`). Urutan: perbaiki skill yang ada, lalu skill payung, baru skill baru. Dijalankan saat topik ditutup, sebelum `/summarize`/`/compact`, dan langsung saat user mengoreksi. Guard melindungi skill bawaan harness.
- **Ukur dan rawat** (G10–G11): `harness.mjs growth` menampilkan memori (fakta, karakter), skill hasil belajar dan kapan terakhir dipakai, knowledge service, jumlah topik, serta koreksi user per topik (`koreksi:` di `summary.md`). Skill yang tidak dipakai > 60 hari diusulkan diarsip: `growth --arsip <skill>` memindahkannya ke `docs/_legacy/_lama/skills/` (tidak dihapus). Pemakaian skill dicatat status line dari transcript.
- **Status line**: membaca transcript ≤ 1 MB per refresh, selalu mencetak minimal nama root, dan mencatat durasi serta galat terakhir ke `.claude/state/statusline.log` untuk menyelidiki status line yang hilang.

## 2.0.6
Review kode sejak 2.0.0, plugin hallmark untuk frontend, dan temuan remap di root project.
- **remap**: berkas titik (`.gitkeep`, `.DS_Store`) tidak lagi dipindah. Sebelumnya `docs/topics/.gitkeep` menjadi topik palsu `<tgl>/tanpa-nama/lampiran/.gitkeep` di setiap update. Folder `tanpa-nama` sisa itu dihapus oleh remap berikutnya, dan kernel tidak lagi memasang `docs/topics/.gitkeep`.
- **Status line, transcript UTF-8**: batas baris dicari di level byte. Sebelumnya ekor transcript yang terpotong di tengah karakter multibyte (✓, emoji) menggeser posisi baca, sehingga baris berikutnya bisa gagal dibaca.
- **Status line, terminal sempit**: lebar minimum 20 kolom, sehingga `COLUMNS` kecil tidak lagi membuat status line kosong.
- **`topic close` wajib menyebut topik**. Sebelumnya tanpa argumen ia menutup topik terbuka terakhir di project, yang bisa milik sesi lain. `findTopic('')` tidak lagi memilih apa pun.
- **Guard**: `cd <dir>; git commit` dikenali seperti `cd <dir> && …`. `gh pr merge` kembali masuk `deny_commands` bawaan (merge = keputusan user). Root lama yang config-nya masih memuat daftar 1.x sudah punya aturan ini.
- **hallmark** (H1–H3): plugin global terpisah. `hana-fe` memakainya untuk halaman baru/redesign: Floor wajib, `sloplint` tanpa `--render`, cek visual lewat Claude in Chrome bila tersedia, foto eksternal ditanyakan dulu. Aturan `T-08`, README bagian "Plugin pendamping". antislop tetap manual.
- Komentar kode di hooks dirapikan (antislop-code): tanpa riwayat versi atau keputusan, cukup alasan/batasan.

## 2.0.5
Temuan pemakaian di root project (sesi lanjutan yang besar).
- **Lanjut topik dengan kalimat biasa** (U1 a): `harness.mjs topic find <kata>` mencari di `docs/topics` dan `docs/_legacy` (skor: slug/judul ×3, isi ×1); `topic use <topik>` mengaktifkan topik untuk sesi ini (`dipakai: …`, topik `closed` dibuka lagi). Skill `topic`: satu kandidat jelas langsung dipakai, beberapa → satu pertanyaan, hanya di legacy → topik baru dengan `--ref`. User tidak perlu menyebut slug.
- **Lingkup topik di status line** (F2): service dari kolom `service` di `plan.md` topik + `source-code/<svc>` yang disentuh tool di sesi ini, mis. `ce-console-api, ce-microservices-go` (maks 3, sisanya `+N`).
- **`+N −M` hanya tampil bila sesi sudah punya topik** (U2 b).
- **Status line tidak hilang di sesi besar** (F1): baris transcript tanpa kata kunci dilewati tanpa parse JSON, tiap refresh membaca ≤ 2 MB, dan sesi lama yang besar (resume) mulai dibaca dari 2 MB terakhir.
- **Guard: `gh auth token … >/dev/null` diizinkan** (G1): token yang dibuang ke `/dev/null`/`NUL` tidak tercetak, jadi tidak diblokir. `2>/dev/null` saja (stdout tetap tercetak) dan pipe tetap diblokir.

## 2.0.4
Tim agent bernama orang (K20, keputusan N1 a: satu tim untuk semua project).
- **Agent spesialis**: `backend` → `nikola-be`, `frontend` → `hana-fe`, `dba` → `freya-dba`, `devops` → `kofi-ops`, `reviewer` → `lucia-rv`. `scout` dan `runner` tetap. Deskripsi tiap agent diawali label (mis. "Nikola, Backend Engineer").
- Berkas agent lama dibuang otomatis saat update (lewat manifest). Agent buatan user tidak disentuh.
- Aturan `T-02`: sebutan user "be"/"backend"/"Nikola", "fe"/"frontend"/"Hana", "dba"/"database"/"Freya", "ops"/"devops"/"Kofi", "review"/"Lucia" dipetakan ke agent yang benar. `AGENTS.md`, `T-04`, `T-07`, README, dan `check-repo` memakai nama baru.

## 2.0.3
Temuan uji 2.0.2 di tiga root project.
- **Topik di status line = topik sesi ini** (T1 a): dibaca dari transcript sesi (`transcript_path`), hanya dari bukti kerja: input tool (path berkas/perintah di `docs/topics/<tgl>/<slug>/`) dan keluaran `topic new`. Teks chat dan keluaran lain (mis. tabel remap) diabaikan. Dibaca bertahap; posisi disimpan di `.claude/state/topic-<sesi>.json`. Sesi baru tampil "belum ada topik". Sebelumnya: topik terbuka terakhir di project, sehingga topik lama hasil remap ikut tampil.
- `+0 −0` tidak ditampilkan; tema kapsul memakai pemisah `·` antar teks (mis. sebelum badge `ponytail:`).
- Skill `summarize`: slug = topik sesi ini.

## 2.0.2
Status line baru (keputusan D1–D4, tema C) dan penyesuaian ponytail (P1–P3).
- **Status line dua baris, tema `kapsul` (bawaan)**: baris 1 root · topik · model · effort; baris 2 konteks % + token (`context_window.*`), batas 5 jam/7 hari (`rate_limits.*`, jam reset saat ≥ 85%), `+/−` baris (`cost.total_lines_*`). Kapsul konteks hijau < 60%, kuning 60–84%, merah ≥ 85%. Warna xterm-256, tanpa emoji. Tema `tenang`, `kontras`, `mono` (`NO_COLOR`) tetap ada. Root yang masih bertema `tenang` (bawaan lama) dipindah ke `kapsul` sekali saat update.
- **Beda angka dengan `/context`** (K6): status line memakai respons API terakhir; `/context` menambah perkiraan pesan sesudahnya, jadi bisa sedikit lebih tinggi sampai respons berikutnya.
- **`refreshInterval` dihapus**: Claude Code me-refresh status line sendiri (pesan baru, `/compact`, reset batas). Lebar mengikuti `COLUMNS` − 4.
- **ponytail** (plugin global terpisah, dipasang user): badge `ponytail:<mode>` di baris 1 bila `~/.claude/.ponytail-active` ada dan bukan `off`. Aturan `T-07`: `/ponytail-review` sebelum `reviewer` bila terpasang. `minimalis.md` tetap.
- `git-auth` hanya menampilkan petunjuk `--apply` bila ada service yang belum terpasang.

## 2.0.1
Temuan pemakaian pertama 2.0.0 di tiga root project: remote repo service berupa SSH dengan alias per akun (`git@github-work:org/repo.git`).
- **`git-auth` mengenali remote SSH beralias**: status `SSH <alias>: helper tidak perlu` (kunci SSH per alias sudah memisahkan akun; helper HTTPS tidak dipasang). Alias dicek lewat `ssh -G`. Remote HTTPS tetap memakai credential helper. Tabel kini memuat kolom `repo`.
- **`git-auth repo <svc>`** mencetak `owner/repo` dari remote, untuk `gh ... -R <owner/repo>` (gh tidak mengenali alias SSH). Aturan `G-02`, `G-03`, dan `T-03` diperbarui.
- **`doctor` tidak lagi OK palsu**: baris "akses git per service" hanya OK bila tiap service terpasang (HTTPS) atau SSH; service dengan remote lain/tanpa remote dilaporkan sebagai INFO.
- **Commit dan PR di project tanpa penanda AI**: aturan `G-07`, dan `settings.json` kernel mematikan attribution bawaan Claude Code (`attribution.commit`/`attribution.pr` kosong, `includeCoAuthoredBy: false`).

## 2.0.0
Rombak besar (keputusan K1–K23, 2026-11-24): harness jadi orkestrator + tim agent dengan **topik** sebagai catatan kerja. Gerbang alur 1.x dibuang.
- **Dibuang**: work item (`docs/work`, draft→merged, AC, align, setuju, quick, kirim), semua hook alur (SessionStart, UserPromptSubmit, Stop, PostToolUse, PreCompact, SessionEnd, `gate.mjs`, `ask.mjs`, …), memori 1.x (pending, playbooks, recall, pelajaran), pilot, tidy, gc, persona G-xx, `work-item.md`, `playbook.md`, agent `explorer`/`implementer`, skill plugin `/harness:*` selain `init` dan `update`. Kunci config 1.x dibuang saat update.
- **Topik** (`docs/topics/YYYY-MM-DD/<slug>/`: `topic.md`, `plan.md`, `summary.md`, `lampiran/`): skill `topic` membuka dari pesan pertama sesi, menutup saat user bilang "topik selesai" (summary + rangkuman sesi + `MEMORY.md`, lalu "siap /compact"). `harness.mjs topic new|list|close|active`.
- **`/summarize`** menulis ke `docs/sessions/YYYY-MM-DD/<slug>.md` (slug = topik aktif).
- **`/remap`** (`harness.mjs remap [--apply]`): `docs/work`, topik datar, `docs/topik`, sesi dengan format nama apa pun, `docs/reports` → bentuk baru bila < `remap.legacy_months` (2) bulan, ke `docs/_legacy/YYYY-MM-DD/<slug>/` + `INDEX.md` bila lebih tua. Arsip dan sisa 1.x → `docs/_legacy/_lama/`. `.harness/`, `.claude/state`, `.codex/`, `.agents/`, `.wt/`, `.tmp/` hanya dicetak sebagai skrip hapus.
- **`/bootstrap <svc>`**: knowledge per service dari branch baseline, lewat `scout`.
- **Akun git per service** (`git.default_account`, `git.services`; `harness.mjs git-auth [--apply]`, `git-auth which <svc>`): credential helper lokal per repo meminta token akunnya ke `gh auth token --user`, tanpa `gh auth switch`. Aturan `.claude/rules/git.md`.
- **Hook tinggal satu**: `guard.mjs` (PreToolUse) untuk keamanan: secret, cetak env/token, perintah destruktif, force push, push/commit ke branch dilindungi (root boleh commit `docs/` di `main`).
- **Status line** satu baris: root · topik aktif · model · effort. Persen konteks dihapus agar tidak berbeda dengan `/context`.
- **Gaya respon** (`rules/output.md`, output style `harness`): jawaban langsung, ringkas, objektif; analisa dan keputusan sebatas yang ditanya.
- **Orkestrator** (`rules/orkestrator.md`): sesi utama tidak mengedit `source-code/`; tugas ke spesialis, paralel bila tidak bentrok.
- antislop tetap terpasang, hanya saat dipanggil (`disable-model-invocation`).
- `AGENTS.md` ditulis ulang (≤ 60 baris).

## 1.24.0
ROADMAP §12 **O1**: orkestrator menulis rencana eksekusi sebelum kode diedit.
- **`### Rencana eksekusi`** di bagian 4 `plan.md` (template baru): `| T1 | tugas | AC | agent | urutan | status |`. Urutan sama = paralel; status `rencana | jalan | selesai | gagal`. Ditulis sesi utama saat "kerjakan"; bukan bagian beku, jadi bisa diisi setelah approved.
- **Hook menolak edit kode service** (Edit/Write dan tulis lewat shell) untuk item standard bentuk tunggal yang `approved`/`in-progress` selama tabel itu belum berisi satu tugas pun. Pesannya menyebut format baris dan perintah untuk menampilkannya. Lajur quick dan item bentuk lama tidak terkena. Saklar: `orchestrator.require_plan` (bawaan `true`).
- **`harness.mjs tasks <slug> [--md]`**: menampilkan rencana dan jumlah tugas selesai.
- Skill build (langkah 4a) dan `AGENTS.md`: sesi utama = orkestrator (tulis rencana → tampilkan `tasks --md` sebagai laporan, bukan permintaan persetujuan → panggil spesialis per tugas, paralel bila urutannya sama → periksa diff dan laporan sebelum menandai `selesai`). Pesan Stop "build belum dimulai" ikut menyebut rencana.

## 1.23.0
Langkah pertama 2.0 (ROADMAP §12, **R1**; keputusan D37): **Plane dicabut**. Semua dikendalikan mesin lokal masing-masing.
- Dibuang: `plane.mjs`, perintah `harness.mjs plane …` (kini hanya pesan "dicabut"), intent `tarik`, sinkron status di latar (`planeKick`), komentar Plane di konteks prompt, pengiriman keputusan ke kartu, hitungan `Plane N` di status line, blok `plane` di `harness.config.json`, bagian Plane di `AGENTS.md`/README, dan test Plane (v190 serta sebagian v1130/v1131).
- Kunci `plane` lama di `harness.config.json` diabaikan. `doctor` dan `migrate` menampilkannya sebagai **info** (tidak menggagalkan); boleh dihapus manual. Data `.harness/plane/` dan kartu di Plane tidak disentuh.
- ROADMAP: status per 2026-11-22, R1 ✅.

## 1.22.11
Penutup uji nyata di root project: gerbang pilot §10 **hijau** (S1–S4 dan GitHub asli, PR di repo service merged; `pilot --hours 6` = "Siap 2.0").
- **Model bawaan sesi: Opus 5.5, effort medium** (`.claude/settings.json`: `"model": "claude-opus-5-5"`, `"effortLevel": "medium"`; permintaan user). `/model` atau `/effort` di dalam sesi tetap bisa menggantinya. Subagent tidak berubah (scout/runner Haiku, reviewer Opus, spesialis Sonnet).
- **Rekap yang hanya berisi usulan memori tidak menahan giliran** (H9): setelah item merged, Stop menahan sekali hanya untuk menampilkan satu baris usulan memori lama.
- ROADMAP §10 ditandai hijau, beserta buktinya.

## 1.22.10
Temuan uji nyata di project event (H5–H8), lanjutan 1.22.9.
- **`kerjakan` tidak berhenti sebelum spesialis dipanggil** (H5): agent mengubah status ke `in-progress`, membuat daftar tugas, lalu berhenti; rekap Stop malah menyuruhnya menutup giliran. Kini gerbang Stop menahan sekali bila item `in-progress` belum punya satu pun bukti ("build belum dimulai: panggil spesialis"), dan rekap tidak menahan saat status baru berubah ke `in-progress`.
- **Usulan checks untuk vitest tanpa `run`** (H6): `propose-checks` mengusulkan `npm run test -- --run` (atau `--run` untuk pnpm/yarn/bun). Tanpa itu vitest masuk mode watch dan gate menggantung.
- **Kegagalan baseline bisa diterima user** (H7): gate `done` menolak item karena 7 test dan 1 error lint yang sudah gagal di production, padahal item tidak menyentuhnya. User kini bisa mengetik `terima baseline <slug>`: hook mencatat check yang gagal di frontmatter plan.md (terikat sidik jari kode; usang bila kode berubah), gate menandainya **DITERIMA** (bukan lulus) di `gate.md`, dan `test_command` ikut diterima. Agent tidak bisa menulis penerimaan itu (ditolak hook). Pesan gate yang gagal menyebut jalan ini.
- **Blok "BUTUH KEPUTUSANMU" sebelum pemilih di tengah build/review** (H8): persona G-18, O-09, dan skill build kini mewajibkan blok itu sebelum `AskUserQuestion` yang bukan dari tabel keputusan.

## 1.22.9
Temuan uji nyata di project event (bukan sandbox).
- **Saran membuka topik untuk prompt analisa**: sesi tanpa item atau topik yang menerima prompt berbentuk analisa/audit/penjelasan kini mendapat konteks yang menyarankan membuka topik, sekali per sesi (penanda `.harness/state/topicnudge-<sid>`). Sebelumnya hasil analisa hanya tertulis di chat dan hilang setelah sesi ditutup.
- **Klaim dugaan bisa dijawab "belum tahu"**: pemilih klaim punya opsi ketiga "belum tahu", dan ketikan `C1 belum tahu` juga diterima. Status klaim menjadi `belum diketahui (user, …; risiko terbuka)`: tidak dikonfirmasi, tidak dibantah, dan tidak ditanyakan ulang. Sebelumnya user terpaksa memilih benar/salah atau klaimnya terus ditanyakan. Untuk baris keputusan (D), "belum tahu" diabaikan dan keputusannya tetap terbuka.
- **Tabel keputusan tidak menelan baris "Berikutnya"**: `formatDecision` menambah baris kosong sebelum "Berikutnya", sehingga baris itu tidak lagi dirender sebagai baris tabel.
- **`open --mine` hanya item sesi terakhir**: tabel "Belum selesai" kini diambil dari item yang disentuh sesi terakhir; event log (semua sesi) hanya cadangan bila daftarnya kosong. Sebelumnya item sesi lain ikut tampil, dan banner **⚠ BUTUH KEPUTUSANMU** menunjuk item yang salah.

## 1.22.8
Penutup seri uji sandbox (T1–T20, N1–N9, E1–E5 lulus).
- **Label blok keputusan di tabel "Belum selesai"**: item yang masih punya keputusan atau klaim terbuka kini berlabel **Keputusan**. Label **Persetujuan** hanya untuk item yang tinggal menunggu "setuju"/"align ok". Sebelumnya semuanya berlabel Persetujuan.
- ROADMAP §10: S4 ✅ (bukti uji T12). Uji GitHub asli dilakukan di project event.

## 1.22.7
Temuan uji ulang sandbox (1.22.6).
- **`open --mine` tidak kosong untuk item yang baru dibuat**: tabel "Belum selesai" disaring dari event log, padahal item yang baru dibuat belum punya event. Akibatnya agent menulis penjelasan teknis ke chat ("tabel dari hook kosong…"). Kini item yang disentuh sesi terakhir juga ikut dihitung.

## 1.22.6
Temuan uji sandbox T19 dan catatan topik.
- **Permintaan beda objective tidak mengubah item aktif** (T19): "tambahkan juga avatar di profil" pada item audit yang sudah aligned membuat agent mengubah bagian 3, sehingga persetujuan terbuka lagi dan detail avatar (D5–D7) tertanam di item yang salah. Konteks lanjutan kini meminta agent menilai dulu objective-nya. Bila berbeda, plan.md tidak disentuh; user ditanya "item baru" (rekomendasi) atau "gabung ke item ini", dengan catatan bahwa gabung membuka lagi persetujuan.
- **Persona G-17 dipertegas**: chat tidak mengulang tabel/temuan yang sudah ada di berkas topik/item, dan tanpa narasi proses.
- **`sandbox.mjs --reset` memakai ulang foldernya**: yang dihapus hanya isinya, jadi reset tetap jalan walau terminal sedang berada di folder sandbox.

## 1.22.5
Temuan uji ulang sandbox (1.22.3).
- **Usulan agent tidak lagi dianggap keputusan user** (N9): agent mengisi kolom jawaban D1–D4 dengan `default: …`, sehingga keempatnya tidak pernah ditanyakan dan pemilih hanya memuat C6. Jawaban berawalan `default`/`bawaan`/`usulan`/`rekomendasi`/`asumsi` kini tetap terbuka. Skill impact meminta usulan ditulis sebagai opsi pertama dengan kolom jawaban kosong.
- **Pesan tahan keputusan tidak menempel tabel** (N1b, pelengkap N1 di 1.22.3): agent diminta menampilkan `harness.mjs decide <slug> --md`, sehingga tabel keputusan hanya tampil sekali.

## 1.22.4
- **`sandbox.mjs --reset` di Windows**: bila folder sandbox masih dipakai (sesi claude, terminal, atau Explorer yang terbuka di dalamnya), keluar pesan jelas berisi langkahnya, bukan stack trace `EPERM`. Penghapusan dicoba ulang beberapa kali, dan berkas penanda `.sandbox/MARKER` dihapus paling akhir, sehingga reset yang gagal di tengah tetap bisa diulang.

## 1.22.3
Temuan uji sandbox sesi 1–2 (N1, N2, N4–N8).
- **Opsi pemilih tidak terpotong** (N8): opsi dipecah hanya di penanda `a)`/`(a)`/`a.` bila ada ≥ 2 penanda. `;` dan `/` di dalam teks opsi tidak lagi memecahnya menjadi potongan kalimat.
- **Izin "jadikan item"/"item baru" tidak hangus oleh perintah yang gagal** (N7): guard tidak lagi menghabiskan tiket. Tiket berlaku 15 menit dan baru dihapus setelah `new`/`topic promote` benar-benar membuat item.
- **Status line menampilkan topik** (N5): `topik: <slug> ◆ diskusi`, bila sesi membahas topik tanpa item.
- **Handoff dibangun ulang saat sesi dibuka** (N6). Sebelumnya agent di sesi baru bisa membaca handoff lama ("masih done") untuk item yang sudah merged, karena sesi sebelumnya belum ditutup.
- **Rekap kosong tidak menahan giliran** (N4).
- **Pesan tahan Stop tidak menempel tabel** (N1). Agent diminta menampilkan `harness.mjs open --mine --md`, jadi tabel hanya tampil sekali.
- **Skill review: Decision log diisi sebelum done** (N2). Pelajaran setelah `done` diambil dari Decision log; sebelumnya log kosong sehingga pemilih pelajaran tidak muncul.

## 1.22.2
Temuan uji sandbox T12: commit dan PR berhasil, tetapi `harness.mjs ship` menolak merge karena URL PR dari gh tiruan (`https://sandbox.invalid/backend/pull/1`) tidak berbentuk `https://host/owner/repo/pull/N`.
- **gh tiruan** kini membuat URL `https://sandbox.invalid/sandbox/<repo>/pull/N`. Entri lama di `.sandbox/prs.json` dan URL lama yang dirujuk ikut dikenali, jadi sandbox yang sudah berjalan bisa melanjutkan tanpa reset (salin `scripts/fake-gh.mjs` ke `.sandbox/bin/`).

## 1.22.1
Temuan uji sandbox T8: setelah AC ditulis, blok **⚠ BUTUH KEPUTUSANMU** tidak muncul.
- **`harness.mjs next`** kini mencetak blok keputusan bila ada langkah yang menunggu "setuju"/"align ok" dari user. Agent menampilkan tabel dari `next --md`, bukan dari rekap.
- **Rekap Stop tidak lagi dianggap sudah tampil** bila tabelnya memuat blok keputusan tetapi pesan agent tidak. Sebelumnya rekap dilewati karena sel "aksi" sudah ada di pesan agent, sehingga bloknya hilang.

## 1.22.0
Feedback user (2026-11-21), keputusan D37–D39 di ROADMAP §12.
- **Blok "butuh keputusan"** (D38): tabel keputusan (`decide`, pesan tolak `align ok`, tahanan Stop) dan rekap "Belum selesai" yang menunggu "setuju"/"align ok" kini diawali:
  > ## ⚠ BUTUH KEPUTUSANMU
  > **<apa>** ada di `<path berkas>`. Tolong dibaca ulang sebelum kita eksekusi.

  TUI tidak bisa memperbesar huruf; heading di dalam blockquote adalah penekanan terkuat yang dirender. Persona G-18 dan aturan O-09 meminta hal yang sama untuk keputusan yang ditulis agent.
- **Hasil persona masuk berkas** (D39, persona G-17): temuan, opsi, dan rekomendasi ditulis ke `plan.md` (bagian 2/3, Decision log) atau berkas topik; chat hanya ringkasan + path.
- **ROADMAP**: Plane dicabut di 2.0 (D37, menggantikan D36 = B); 2.0 = orkestrator lokal (definisi + task R1, O1–O4, R2–R5). `AGENTS.md` menandai bagian Plane "dicabut di 2.0". Kode Plane belum dicabut; itu rilis R1.

## 1.21.1
- **ID persona `R-` → `G-`** (`G-01`–`G-16`). Prefiks `R-` bentrok dengan aturan antislop `R-01`–`R-40` yang dikutip reviewer di kolom `aturan`. Catatan 1.21.0 menyebut `P-01–P-16`, yang juga bentrok dengan playbook; yang terpasang `R-`, dan kini `G-`.
- **ROADMAP diperbarui**:
  - status per 2026-11-20;
  - daftar rilis 1.14–1.21;
  - gerbang pilot (S4 dan GitHub asli masih terbuka);
  - arah 2.0 ditinjau ulang sebagai keputusan terbuka D36 (A: Plane sumber kebenaran; B: berkas lokal sumber, Plane cermin + diskusi), dengan task per arah.

## 1.21.0
Feedback pilot: setiap diskusi baru langsung dijadikan work item, dan gaya jawaban harness terasa kaku dan naratif.
- **Topik untuk diskusi, analisa, audit, dan review** (`docs/topics/<tanggal-slug>.md`, status `open | promoted | closed`):
  - Berisi Pertanyaan, Temuan (fakta/dugaan/rekomendasi + bukti), Keputusan final, dan Lanjutan.
  - Perintah: `harness.mjs topic new|list|promote|close`. User bisa memulai dengan "topik: <judul>".
  - Sesi yang membahas topik terikat ke topik itu: prompt lanjutan dicatat di sana, dan `harness.mjs new` ditolak.
  - Menjadi work item hanya bila user mengetik **"jadikan item"**. Hook memberi izin sekali untuk `topic promote <topik> <type>`; item baru membawa `topic: <slug>` dan bagian 1–3 diisi dari topik. "item baru" tetap berlaku.
  - `docs/topics` dipertahankan saat pasang ulang.
- **Persona baru** (`.claude/rules/persona.md`, P-01–P-16): rekan engineer yang skeptis tetapi fair.
  - Bukti di atas klaim; fakta, dugaan, dan rekomendasi dipisah; tidak mengarang.
  - Alur diskusi tangkap → pisahkan wajib/opsional/belum jelas → cek ke kode → opsi → rekomendasi berlabel **GAS / GAS DENGAN CATATAN / CEK DULU / JANGAN DULU**.
  - Bahasa sehari-hari yang lugas, tanpa pembuka, penutup, atau narasi proses.
- **Batas "maksimal 5 baris" dihapus** dari `AGENTS.md`, `output.md` (O-01/O-02), output style `harness`, pesan awal sesi, dan skill. Gantinya: panjang mengikuti isi. Laporan kerja tetap ringkas; diskusi boleh lebih panjang bila tiap baris membawa isi.

## 1.20.0
Permintaan dari uji sandbox: hook Stop terlalu sering menahan giliran, dan diskusi panjang dalam satu sesi harus tetap satu work item.
- **Satu sesi = satu work item** (`session_item.single`, bawaan `true`). Selama sesi chat (termasuk subagent-nya) punya item yang belum merged, prompt biasa diberi konteks "Sesi ini sedang membahas item … : permintaan ini LANJUTAN item itu". Draft: perbarui bagian 1–3. Setelah approved: Decision log, `amend`, atau reopen. `harness.mjs new` ditolak guard-bash. Item baru hanya bila user mengetik "item baru" (tiket sekali pakai) atau item aktif sudah merged. Semua diskusi, keputusan, dan pelajaran tetap terlacak di satu item.
- **Stop lebih longgar**:
  - Giliran yang menunggu agent latar belakang (mis. "reviewer sedang menilai") tidak ditahan sama sekali; gerbang berjalan di giliran berikutnya.
  - `stop_gate.max_blocks` bawaan turun dari 2 ke 1.
  - Rekap "Belum selesai" hanya menahan giliran bila status item sesi ini berubah (`recap.hold`: `status` bawaan, `always`, atau `never`).
  - Peringatan "item belum punya klaim" sekali per item.
- Config project yang sudah punya `stop_gate.max_blocks: 2` tetap memakai nilainya. Ubah sendiri di `harness.config.json` bila ingin 1.

## 1.19.6
Patch dari ulangan uji B: agent menulis keputusan D tanpa klaim, lalu "align ok" user ditolak ("tabel klaim kosong") tanpa jalan keluar.
- **"align ok" tanpa klaim tidak lagi ditolak**. Hook tidak mencatat aligned, tetapi mengarahkan agent menjalankan skill align sekarang (klaim vs bukti kode), lalu menutup dengan tabel keputusan. User mengetik "align ok" lagi setelah tabel itu dijawab.
- **Stop menahan giliran** bila item satu berkas yang disentuh sesi ini punya baris D tetapi belum punya klaim, agar celah ini tertutup sebelum user mengetik apa pun.
- **`decide` tanpa klaim**: "Berikutnya (agent): skill align …", bukan menyuruh user mengetik "align ok".
- **Skill impact**: baris lama "sarankan quick:" (sisa sebelum 1.19.3) dihapus. Ditambah aturan bahwa giliran pertama item satu berkas belum selesai tanpa minimal satu klaim.

## 1.19.5
Patch dari uji B sandbox (item `validasi-bio-profil-maks-300-karakter-di`).
- **"push PR + merge" tidak lagi macet di commit**: guard-bash membaca isi pesan commit (mis. `301 -> galat`, `> 300`, kata `rm`/`mv`) sebagai operasi tulis ke service, lalu menolaknya karena item sudah `done`. Sekarang isi string berkutip dan badan heredoc diabaikan saat mendeteksi tulis lewat shell. `sh -c "..."` dan `eval` tetap diperiksa utuh.
- **Cabang untuk larangan commit/push dibaca dari `git -C <dir>` atau `cd <dir> &&`**, bukan dari cwd sesi. Sebelumnya `git -C source-code/<svc> commit` dari root dinilai memakai cabang root (`main`).
- **Pemilih pelajaran dengan satu pelajaran tidak lagi gagal** ("Invalid tool parameters"; AskUserQuestion butuh minimal 2 opsi). Opsi kedua "Jangan simpan" ditambahkan dan tidak dipetakan ke pelajaran mana pun.
- **Rekap tidak tampil dua kali**: giliran tidak ditahan bila tiap sel "aksi" di tabel rekap sudah ada di pesan terakhir agent.
- **Item satu berkas**: teks "jawab temuan di align.md" dan "dibuat kode dari align.md" menjadi "bagian 3 plan.md".
- **Sandbox**: `checks` untuk frontend dan backend diisi `npm test`, jadi gate menjalankan test dan tidak berhenti di TIDAK DIPERIKSA. `package.json` frontend diberi `"type": "module"`.

## 1.19.4
Patch dari uji sandbox (item `tombol-save-profileform-nonaktif-sampai`).
- **Klaim dugaan ikut pemilih** (benar/salah). Jawabannya ditulis hook ke kolom status klaim: `dikonfirmasi (user, pemilih)` atau `bertentangan (user, pemilih)`; yang kedua wajib dikoreksi agent.
- **Jawaban yang diketik dicatat hook**, termasuk beberapa sekaligus: "C4 benar dan C5 benar", "C4 a, D1: b", "C2 salah: <koreksi>", "semua benar". Hanya bila seluruh ketikan berupa jawaban dan cocok dengan tepat satu item draft. Agent tidak lagi diminta mencatat jawaban.
- **Naskah pemilih tidak lagi tampil sebagai JSON di layar**: argumennya ditulis ke `.harness/state/ask/args-<sesi>.json` dan pesan hook hanya menyebut path-nya.
- **"Buka sesi baru" jadi opsional** setelah `setuju`: "kerjakan <slug>" boleh di sesi yang sama; sesi baru disarankan bila konteks > 50%.
- **Sandbox**: agent diberi tahu di awal sesi bahwa push, PR, dan merge berjalan penuh ke remote lokal.

## 1.19.3
Patch dari uji sandbox.
- **Sandbox: `gh` tiruan tidak lagi bergantung pada PATH.** Di Windows, shell sesi claude ternyata tetap memakai `gh` asli. Sekarang tiruan dipasang tiga lapis: `CLAUDE_ENV_FILE` (fungsi `gh` di-source sebelum tiap perintah Bash agent), `HARNESS_GH` (hook harness memanggil tiruan langsung), dan PATH di peluncur. Ketiganya juga ditulis ke `.claude/settings.local.json` sandbox, jadi `claude` biasa di folder sandbox pun memakai tiruan. Sandbox lama: buat ulang dengan `--reset`.
- **Tidak lagi mendorong `quick:`**: pesan "tidak ada work item", penolakan gate, dan AGENTS.md kini menyuruh agent membuat item dari permintaan biasa; `quick:` disebut sebagai pilihan user sendiri.

## 1.19.2
Patch dari pilot di root project.
- **Stop hook**: giliran tidak lagi ditahan untuk tabel keputusan kalau keputusan dan klaim terbuka berjumlah 0. Giliran yang hanya menunggu agent latar belakang ("sedang mengerjakan", "hasilnya belum ada") juga tidak ditahan; rekapnya muncul di giliran berikutnya, bukan dua kali di tengah pekerjaan.
- **Tabel recap**: teks aksi mengikuti bentuk item. Untuk item satu berkas tertulis "isi ### Bukti di plan.md" dan "### Tinjauan plan.md", bukan `progress.md`/`review.md`. Sel panjang dipotong di batas kata dengan "…".
- **`/summarize [catatan]`**: argumen kini catatan tambahan untuk rangkuman (yang perlu ditekankan, ditambah, atau dilewati), seperti instruksi opsional `/compact` tetapi arahnya menambah. Argumen bukan lagi nama berkas; nama tetap dari nama sesi atau topik, kecuali catatannya jelas menyebut berkas di `docs/sessions/`.
- **Sandbox latihan** (`node scripts/sandbox.mjs [folder] [--reset]`, bawaan `~/harness-sandbox`): root dengan service `frontend` dan `backend`. Semua remote berupa repo bare lokal dan `gh` diganti tiruan (PR, check selalu hijau, merge = push fast-forward ke remote lokal), aktif hanya bila claude dibuka lewat `start.cmd`/`start.sh`. Alur penuh sampai "push PR + merge" bisa dicoba tanpa menyentuh project nyata atau GitHub. `--reset` hanya menghapus folder yang berpenanda sandbox.
- **Audit**: tiap tool yang dijalankan subagent dicatat dengan `agent` (`agent_type`) dan `agent_id` di `.claude/audit/`, sebagai bukti uji M0 nomor 2 dan dasar menyalakan `bidang.enforce`.

## 1.19.1
Patch dari uji di root project.
- **`tidy`**: item lajur quick (bentuk folder) tidak lagi dilaporkan "brief.md tidak ada", karena lajur itu memang hanya punya `plan.md` dan `progress.md`. `--apply` tanpa item usang atau grup gabung kini menyatakan "Tidak ada yang diterapkan" (sebelumnya mencetak ulang rencana tanpa keterangan).
- **`bidang`**: kalau `services` kosong, perintah ini memberi petunjuk dan tidak lagi mencetak tabel kosong.
- **`spike.mjs report`**: uji 1 menampilkan `TIDAK ADA DATA` (bukan `TIDAK`) kalau tidak ada catatan pemilih, karena itu juga terjadi saat pemilih tidak pernah dipakai.
- **Installer**: langkah berikutnya memakai kalimat pendek (`verifikasi knowledge <svc>`, `menu`), bukan `/harness:impact` atau `/harness:status`.

## 1.19.0
Milestone 5 rancangan "Sederhana" (D30 b): antislop sebagai salinan teks aturan.
- **Enam skill antislop 3.2.30** (MIT, commit `35b54dc`) di `kernel/.claude/skills/antislop*`, terpasang ke tiap root. Diubah: petunjuk installer hulu dan pembacaan berkas preferensi di luar project dibuang, mode dari `antislop.mode`, skrip pemeriksa kontras dan izin `Bash(python *)` tidak disertakan. Atribusi dan daftar perubahan: `THIRD_PARTY.md`.
- **Dimuat lewat spesialis** (frontend: inti + UI + human + layoutmobile; semua spesialis kode: antislop-code), bukan di tiap sesi.
- **Baris gate `antislop (UI)`** untuk item berbidang frontend; tidak menggagalkan. Reviewer mengutip `R-xx`.
- **`check-repo`** memeriksa salinan: tanpa perintah unduh/pasang, tanpa `Bash(...)`, URL hanya host rujukan, lisensi dan `THIRD_PARTY.md` ada.
- Config baru: `antislop.enabled`, `antislop.mode`.

## 1.18.0
Milestone 4 rancangan "Sederhana": pengetahuan yang tumbuh, tanpa token model.
- **Rujukan otomatis**: prompt biasa dicocokkan kode dengan pekerjaan yang sudah selesai (summary item, arsip, playbook, sesi); maks 2 baris rujukan masuk konteks. Item yang sedang dikerjakan dan teks templat tidak dirujuk.
- **Hitungan pemakaian** di `.harness/state/usage.json`; rujukan yang lama tak terpakai diusulkan dibuang di laporan.
- **Pelajaran lewat pemilih**: Decision log item `done` diantrekan dengan label bidang, lalu ditawarkan sebagai pemilih multiSelect di akhir giliran; yang dipilih disimpan, sisanya dibuang (dicatat hook `ask.mjs`).
- **Playbook per bidang**: frontmatter `bidang:` (aturan P-07); "kerjakan <slug>" menyebut playbook bidang untuk spesialisnya.
- **`harness.mjs growth`**: umur root, pelajaran, playbook per bidang, item, rujukan terpakai, kandidat dibuang. Status line menampilkan umur root.
- Config baru: `growth.recall`, `recall_max`, `recall_min_score`, `prune_days`, `lessons_via_picker`.

## 1.17.0
Milestone 3 rancangan "Sederhana" (D29, D29b a): persona = spesialis per bidang.
- **Agent spesialis** `backend`, `frontend`, `devops` (baru) dan `dba` (label bidang). `implementer` menjadi cadangan untuk service tanpa bidang.
- **Bidang diketahui sejak diskusi**: dari frontmatter item, ucapan user ("backend: …", "ini frontend", "minta DBA …"), `bidang.map` di config, atau tebakan nama service. Tampil di status line (awal baris 2) dan di kartu Plane (baris "Bidang"; kartu yang bidangnya baru terdeteksi dikirim ulang sekali).
- **Eksekusi oleh spesialis**: "kerjakan <slug>" menyebut agent per service (dba lebih dulu untuk `schema`); skill build memanggil spesialis, bukan `implementer`.
- **`harness.mjs bidang`**: tabel service → bidang → sumber → spesialis.
- **`bidang.enforce`** (bawaan mati): menolak edit kode service berbidang dari sesi utama, bila payload hook tanpa `agent_type`. Bergantung pada uji M0 nomor 2.

## 1.16.0
Milestone 2 rancangan "Sederhana" (D34 a, D35 a, D33 a).
- **Satu berkas per item** (`item.bentuk: "tunggal"`, bawaan): `plan.md` dengan empat bagian (Objective, Penjelasan, Dampak & konfirmasi, Eksekusi) menggantikan enam berkas. Item lama tidak dimigrasi dan tetap berjalan; `"folder"` mengembalikan bentuk lama.
- **Gerbang untuk bentuk tunggal**: satu lapisan baca (`readPart`) memberi brief/impact/align/progress/review dari bagian berkas, jadi `done`, Stop, rekap, ringkasan, Plane, dan `tidy` membaca kedua bentuk lewat jalan yang sama. `align: aligned` di frontmatter hanya ditulis hook ("align ok"); AC ditolak sebelum aligned; bagian 1–3 dan teks AC beku setelah approved, sementara `### Bukti`, `### Tinjauan`, dan log tetap bisa ditulis. Lajur quick dan `amend` ikut bentuk tunggal.
- **Pemilih keputusan**: hook Stop memberi naskah `AskUserQuestion` dari baris D (maks 4, opsi dari kolom opsi). Hook `ask.mjs` (PostToolUse, matcher `AskUserQuestion`) mencatat jawaban ke baris D bila teks pertanyaannya cocok dengan naskah; pertanyaan lain diabaikan.
- **Menu**: ketik "menu", "?", atau "lalu apa" untuk pemilih langkah berikutnya. "setuju" dan "push PR + merge" tetap diketik.
- **Skill alur dipanggil agent**: `impact`, `align`, `plan`, `build`, `review`, `ship` menjadi `user-invocable: false` dan bisa dipanggil model; skill menjelaskan bentuk tunggal. `AGENTS.md` ditulis ulang mengikuti empat langkah.
- Config baru: `item.bentuk`, `tui.ask`, `tui.menu`.

## 1.15.2
Merapikan work item (keputusan D36 a, D37 b, D38 a).
- **`harness.mjs tidy`**: rencana tiga bagian, dihitung kode. (1) Struktur: item yang tidak sesuai versi sekarang (berkas wajib, frontmatter, status, service, slug dari kalimat prompt), hanya dilaporkan. (2) Usang: `draft`/`approved`/`done` tanpa PR yang tidak disentuh 14 hari, `merged` lebih dari 30 hari (`tidy.stale_days`, `tidy.merged_days`). (3) Gabung: item terbuka yang disentuh satu sesi digabung ke item yang statusnya paling jauh; AC disambung dengan nomor lanjutan, bukti ikut.
- **`tidy --apply` hanya manusia** (ditolak `guard-bash` bila dari agent). Item diarsipkan utuh ke `docs/work/_archive/<slug>/` dan dicatat di `docs/memory/ARCHIVE.md`; tidak dihapus. Arsip tetap ditemukan `recall` dan `ref:<slug>`, tetapi tidak muncul di `sisa`, rekap, status line, dan sinkron Plane. Kartu Plane tidak disentuh.
- **Status line `+N`**: jumlah item terbuka lain yang disentuh sesi ini, agar status line tidak menyembunyikannya.

## 1.15.1
- **Model dan effort di status line**: baris kedua diawali model dan effort sesi (mis. `Sonnet 5.5 · high`), dibaca dari `model.display_name` dan `effort.level` di JSON sesi Claude Code. Effort hanya tampil bila model mendukungnya.
- **Laporan uji M0**: log kosong (belum ada sesi setelah `on`) kini mencetak pesan "Log kosong", bukan tabel berisi TIDAK.
- `docs/v1.15/SPIKE.md`: hasil sementara uji M0 di root project (status line proyek tampil lewat `claude agents`, nama sesi terkirim, skill `user-invocable: false` tidak bisa dipanggil user).

## 1.15.0
Milestone 1 dari rancangan "Sederhana" (`docs/v1.15/`, keputusan D29–D35). Aditif; mematikan `tui.statusline` dan menghapus `outputStyle` mengembalikan tampilan 1.14.
- **Status line harness** (`statusLine` → `.claude/hooks/statusline.mjs`): root, item sesi ini, status, `AC n/m`, checks; baris kedua keputusan terbuka, komentar Plane baru, jumlah pelajaran, konteks %. Tema `tui.theme` (`tenang`, `kontras`, `mono`), `NO_COLOR` dihormati, `tui.max_width`. Galat apa pun menghasilkan satu baris polos.
- **Nama sesi untuk `/summarize`**: status line menyimpan `session_name` ke `.harness/state/session-name`.
- **Gaya keluaran proyek** `harness` (`.claude/output-styles/harness.md`, `outputStyle`): tabel, maksimal 5 baris, kalimat pendek; `keep-coding-instructions: true`.
- **Saran tanpa `/harness:`**: pesan gerbang, `next`, `sisa`, `decide`, rekap, handoff, dan konteks hook kini menyebut kalimat pendek. Dijaga test yang memindai sumber. `/harness:init` dan `/harness:update` tetap; bentuk slash lain tetap diterima.
- **Kalimat pendek baru**: "kerjakan <slug>" (memicu skill build), "verifikasi knowledge <svc>", "terapkan pola <slug> <P1|semua>".
- **Uji M0** (`node .claude/hooks/spike.mjs on | report | off`, dijalankan manusia): empat pemeriksaan di Claude Code asli; langkah di `docs/v1.15/SPIKE.md`.
- `bench` mengukur `statusline.mjs`.
- Rancangan direvisi: persona = spesialis per bidang, satu berkas per item, antislop disalin (`docs/v1.15/PRD.md`, `TECH.md`).

## 1.14.1
- **`/summarize`** (skill proyek di `.claude/skills/summarize`, tanpa awalan `harness:`): merangkum percakapan sesi secara kronologis, hanya versi terakhir yang disepakati, ke `docs/sessions/<nama>.md`. Nama berkas pendek: argumen, nama sesi (`harness.mjs session-name`, terisi mulai 1.15 lewat status line), atau 2–4 kata topik. Berkas yang sudah ada **diperbarui**, bukan digandakan; bila user menyinggung berkas rangkuman, agent membacanya lalu memperbaruinya di akhir giliran.
- Rancangan 1.15 "Sederhana": `docs/v1.15/PRD.md`, `docs/v1.15/TECH.md` (belum ada kode).

## 1.14.0
Keputusan D26–D28. Hanya dokumen dan aturan; tidak ada hook atau config baru.
- **Advisor Opus sebagai panduan opt-in** (README, `AGENTS.md`): user menyalakan `/advisor opus` untuk tugas besar dan `/advisor off` sesudahnya. Harness tidak menyalakannya dan `doctor` tidak menagihnya, karena tiap konsultasi membaca seluruh percakapan tanpa cache. Saat aktif, agent hanya berkonsultasi untuk AC/plan, keputusan lintas service/skema, atau galat yang berulang.
- **`reviewer` tanpa `isolation: worktree`** (dicatat di agent dan dijaga test): worktree baru bercabang dari branch utama, sehingga perubahan yang belum di-commit tidak terlihat.

## 1.13.2
- **Tabel CLI bergaris kotak**: semua tabel keluaran `harness.mjs` (`plane check`, `doctor`, `sisa`/`open`, `next`, `decide`, `pilot`, `migrate`, ...) kini dicetak dengan garis kotak (`┌─┬─┐`), sehingga tampil sebagai tabel saat dijalankan lewat `!` di Claude Code atau di terminal biasa, yang tidak merender Markdown. Sel panjang dibungkus per kata agar muat di lebar terminal (bawaan 120 kolom bila tak diketahui; `HARNESS_TABLE_WIDTH` untuk mengubah).
- **`--md` untuk agent**: `harness.mjs <cmd> --md` mencetak Markdown rata kolom. Skill dan aturan (O-04, O-07, O-08 baru, AGENTS.md) meminta agent memakai `--md` dan menempel tabel di luar code block, sehingga dirender TUI di balasan.
- Tabel di berkas (`gate.md`, `handoff.md`, summary) dan teks yang disuntik hook tetap Markdown biasa.

## 1.13.1
Perbaikan dari pemakaian 1.13.0 di root project (keputusan D25).
- **Token Plane dibersihkan sebelum dipakai**: CR di akhir (`~/.bashrc` ber-CRLF di Windows), spasi/baris baru, dan tanda kutip pembungkus dibuang. Sebelumnya ini berujung `HTTP 403 Given API token is not valid`. `plane check` menampilkan baris Info bila token sempat dibersihkan, tanpa isi token.
- **`token_env` harus nama variabel**: `plane check` dan `doctor` menolak bila isinya mirip token (diawali `plane_api_`, bukan pola nama variabel), dengan saran mencabut token yang telanjur tertulis di config. Tanpa permintaan jaringan.
- **Rekap "Belum selesai" sebagai tabel Markdown** (`recap.render`, bawaan `"assistant"`): hook Stop menahan giliran sekali saat isi rekap berubah, dan agent menutup dengan tabel itu (dirender TUI). Tidak ditahan bila pesan terakhir agent sudah memuatnya (`last_assistant_message`) atau giliran itu sudah pernah ditahan (`stop_hook_active`). `"system"` = perilaku lama (`systemMessage`, teks polos).
- **Slug pendek di tabel**: kolom item dan perintah di `next`/`sisa`/rekap memakai slug tanpa tanggal bila unik, jadi sel tidak terpotong.

## 1.13.0
Rilis jembatan ke **2.0.0 "satu pintu"** (keputusan D6–D19 di `ROADMAP.md`). Aditif: tidak ada yang dihapus, folder `docs/work` tetap ada.
- **Plane = pintu diskusi** (`plane.push_content`, `pull_comments`, `mention_user_id`, `pull_min_interval_s`): kartu kini berisi **Tujuan** (Objective di `brief.md`), **Konteks**, **Keputusan** (D yang terjawab, klaim dikoreksi/diterima, Decision log), dan **Checklist** AC (to-do list Plane; AC berbukti dicentang). Dikirim setelah tiap `plane sync`, hanya bila isinya berubah. Judul kartu diringkas.
- `plane pull [slug]`: kartu + komentar ditarik ke cermin lokal `.harness/plane/<slug>.md` (tidak di-commit, hanya dibaca). Komentar manusia yang baru masuk inbox dan muncul **sekali** sebagai konteks di prompt berikutnya; centang checklist yang dibuat di Plane ditandai bila bukti lokal belum ada. Ditarik di latar saat awal sesi dan tiap prompt (maks 1×/menit); ketikan **`tarik`** = tarik sekarang.
- **Deskripsi yang diedit di Plane tidak ditimpa** (D20): `push` menyimpan hash deskripsi seperti yang tersimpan di Plane; bila berubah sejak kiriman terakhir, kiriman DITAHAN dan agent diberi tahu lewat inbox untuk menyelaraskan, lalu `plane push <slug> --force`. Centang checklist tidak dihitung sebagai ubahan.
- `plane comment <slug> <teks>` (agent membalas di kartu) dan `plane ask <slug> --decide` (tabel keputusan align, dibuat kode, dengan **@mention** ke `mention_user_id`). Hook Stop mengirim `ask --decide` di latar saat menahan giliran karena keputusan (D19: @mention hanya saat keputusan menahan pekerjaan). Komentar agent ditandai `[harness] agent`.
- `plane migrate` (dry-run bawaan: rencana per item + daftar knowledge yang akan jadi Pages), `--apply` (buat/perbarui kartu termasuk item `merged`, tempel `summary.md` sebagai komentar sekali, tandai `plane_migrated`), `--verify` (baca balik: tiap AC harus ada di kartu). **Folder lokal tidak dihapus** di 1.13 (D18); penghapusan dan knowledge → Pages di 2.0.
- **Pilot 2.0** (`pilot.enabled`, `hours` 6, `max_misfires` 0, `min_ships` 1; `pilot --hours N|--days N`): frasa yang ditangkap hook, slash `/harness:*`, penahanan Stop, dan koreksi dicatat lokal di `.harness/state/intent-log.jsonl` (prompt dipotong 60 karakter). `harness.mjs pilot` menilai S1–S4. Ketikan **`bukan itu`** / `salah tangkap` = intent terakhir ditandai salah tangkap dan dibatalkan bila bisa (izin merge dicabut, memori dihapus lagi).
- **Slash usang**: `/harness:approve`, `status`, `next`, `quick` memberi pengganti pendeknya (D8: di 2.0 hanya `init` dan `update` yang tampil).
- **`harness.mjs migrate [--apply]`** dan baris `doctor` "siap 2.0" (info): align format lama, flag yang dikunci di 2.0 (D7: flag tetap ada sebagai escape hatch), kesiapan Plane, item yang belum dimigrasi. `align.md` format lama diberi bagian `## Keputusan terbuka` otomatis di awal sesi (D10).
- **Slug dan judul ringkas**: kata pengisi ("oke", "tolong", "disini aku ingin kamu", ...) dibuang, slug ≤ 40 karakter (`new` dan `quick`).

## 1.12.0
Menutup sisa tujuan T2 (tidak mondar-mandir) dan T3 (tabel, bukan narasi) dari `ROADMAP.md`. Aditif, di belakang flag.
- **Tabel keputusan dibuat kode** (F1): `harness.mjs decide [slug]`, ketikan `keputusan` / `apa yang harus aku jawab?`. Sumber: klaim `bertentangan`/`dugaan` di `align.md` + bagian baru `## Keputusan terbuka` (`| D1 | pertanyaan | opsi | jawaban |`, jawaban kosong = terbuka). Tiap baris berisi cara menjawab; baris terakhir = satu langkah berikutnya yang sah. `sisa` dan pesan tolak `align ok` memakai sumber yang sama.
- **Hook Stop menahan giliran** yang menyentuh item draft belum-aligned sampai tabel itu ditampilkan, sekali per isi tabel per sesi; `stop_hook_active` tidak ditahan lagi (`align.decision_table`).
- **Plan setelah aligned** (F2): `gate` menolak AC baru/berubah di `plan.md` sebelum `aligned` (`align.block_plan_before_aligned`); bagian plan lain tetap bisa diedit. Dikecualikan: quick, `analysis`/`onboard`, `align.required: false`.
- **Langkah berikutnya dari kode** (F3): `next` membedakan klaim bertentangan / dugaan atau D terbuka / siap `align ok`; perintah memakai slug pendek (tanpa awalan tanggal) bila unik. Rule baru `O-07`: langkah untuk user disalin dari `next`/`decide`.
- **`terima Cn` tersimpan segera** di `align.md` (dan audit) walau align belum bisa ditutup karena klaim lain.
- **`doctor`: versi plugin skill** (F4) dibandingkan dengan kernel lewat `claude plugin list`; beda = GAGAL dengan perintah perbaikan; tak terbaca = TIDAK DIPERIKSA.
- Skill `align`, `impact`, `plan`: pertanyaan sebagai baris D, balasan = keluaran `decide`/`next`; template `align.md` punya `## Keputusan terbuka`.

## 1.11.0
Lanjutan ATM dari Hermes Agent dan antislop (`ROADMAP.md`). Aditif; semua di belakang flag.
- **Profil user per orang** (`memory.user_enabled`, `user_max_chars` 1375): `~/.harness/USER.md`, di luar repo (root dipakai bersama tim). `ingat user: ...`, `lupakan U2`, agent `memory add --user`. Dimuat di awal sesi sebelum memori project; `memory list` menampilkan keduanya.
- **Playbook** (`playbooks.enabled`, `max_chars` 6000, `index_max` 20): `docs/memory/playbooks/<nama>.md` dengan frontmatter `name` + `description`, ditulis agent (padanan skill dari pengalaman Hermes). Progressive disclosure: awal sesi hanya nama + deskripsi. `harness.mjs playbook list|lint` (error: nama ≠ berkas, deskripsi kosong/terlalu panjang, terlalu besar, secret; saran: tanpa `## Langkah`/`## Verifikasi`, berbentuk log PR). Yang gagal lint tidak dimuat. `recall` ikut mencari playbook. Rule baru path-scoped `.claude/rules/playbook.md`.
- **ID aturan** (gaya R-01 antislop): tiap butir rule ber-ID (`O-`, `S-`, `W-`, `K-`, `M-`, `P-`). Reviewer dan `review.md` punya kolom `aturan`. `check-repo` menolak butir tanpa ID dan ID ganda.
- README: tabel sebelum/sesudah.

## 1.10.0
Fokus: **mudah dipakai, tidak mondar-mandir.** Semua aditif, perintah `/harness:*` lama tetap berlaku; tiap fitur punya flag di `harness.config.json`. Rencana lengkap dan riset (antislop, Hermes Agent): `ROADMAP.md`.
- **Intent tanpa slash** (`intent.enabled`): hook `UserPromptSubmit` memetakan kalimat pendek (≤ `intent.max_chars`, 120) ke perintah: `setuju <slug>`, `align ok <slug> [terima C2]`, `kirim <slug>`, `quick: ...`, `sisa`, `ingat: ...`, `ingat P1`, `lupakan M2`. Slug boleh potongan unik; slug tak dikenal atau kalimat lebih panjang diteruskan sebagai chat biasa. Modul baru `intent.mjs`.
- **Align tidak lagi buntu pada klaim "bertentangan"**: pesan penolakan berupa tabel klaim + dua opsi. `align ok <slug> terima C2,C3|semua` = manusia menerima risikonya; baris diubah ke `diterima (manusia)` dan dicatat di `## Debat`. Matikan: `align.accept_contradictions: false`.
- **Tabel "Belum selesai"** (`recap`): `harness.mjs open [--mine] [--json]` dan ketikan `sisa`. Isi: langkah per item, Open questions di `brief.md`, klaim dugaan/bertentangan, AC tanpa bukti, blocker review, usulan memori. Hook `Stop` menampilkannya ke user (`systemMessage`) untuk item yang disentuh sesi, hanya bila isinya berubah (`recap.on_stop`). Modul baru `recap.mjs`.
- **Memori project** (`memory`, diadaptasi dari Hermes): `docs/memory/MEMORY.md` dibatasi `max_chars` (2200), disuntik sebagai snapshot di awal sesi; penuh = ditolak (tidak dipadatkan diam-diam). Manusia: `ingat: <fakta>`, `ingat P1|semua`, `lupakan M2`. Agent: `harness.mjs memory add` masuk antrean `pending.md` (`write_approval`); `memory approve|rm|reject` diblokir untuk agent. MEMORY.md dilindungi dari Edit/Write. Modul baru `memory.mjs`.
- **Jejak dan rujukan pekerjaan lama**: saat `done`/`merged`, item dicatat di `docs/memory/INDEX.md` dan maks `learn_max` keputusan dari `## Decision log` diusulkan sebagai pelajaran (antrean). `harness.mjs recall <kata>` mencari di ringkasan/brief/align/sesi/memori (lokal, nol token). `ref:<slug>` di prompt menyuntik `summary.md` item itu.
- Rule `output.md`: diskusi = tabel keputusan (maks 4 baris), giliran yang mengubah item ditutup tabel Belum selesai. Skill `align`: balasan berupa tabel klaim yang menunggu keputusan.
- **"push PR + merge" = satu keputusan** (`ship.merge_on_request`, bawaan nyala; `ship.intent_ttl_min` 240): ketikan ship (bentuk pendek atau `/harness:ship`) saat PR belum ada atau check belum hijau ditulis hook sebagai izin merge tertunda (`.claude/state/merge-tickets/intent-<slug>.json`, dilindungi). Fase A langsung dijalankan agent (skill `ship` kini boleh dipanggil model, hanya atas konteks hook). `harness.mjs ship` tanpa tiket memakai izin itu untuk menerbitkan tiket sendiri dengan pemeriksaan penuh (gate, OPEN, bukan draft, check hijau, akses, SHA); belum hijau = tidak merge dan izin tetap. Setelah `merged`: `summary.md`, `docs/memory/INDEX.md`, skill summarize. Tanpa slug = satu-satunya item `done`. Ketikan ship pada item yang belum `done` kini ditolak dengan langkah berikutnya.
- **Memori gaya Hermes** (`memory.write_approval: false` bawaan): agent menulis dan merapikan memori sendiri (`memory add`, `memory forget`); pelajaran dari Decision log langsung masuk, dan masuk antrean bila memori penuh. `write_approval: true` = mode antrean + `memory approve|forget|reject` hanya manusia. Subperintah `memory rm` diganti `forget` (`rm` di baris perintah terbaca sebagai hapus berkas oleh guard).
- **Upgrade dari 1.9.x**: `docs/work`, `docs/knowledge`, `docs/sessions` tetap utuh dan config buatanmu menang (diuji: pasang 1.9.0 → `--update`). Sesi pertama setelah update mengindeks item `done`/`merged` lama ke `docs/memory/INDEX.md` (sekali, tanpa token); `recall` dan `ref:<slug>` langsung menjangkau ringkasan lama. Manual: `harness.mjs memory reindex`. `docs/memory` masuk daftar data yang dipertahankan installer. `MEMORY.md` mulai kosong (knowledge per service tetap di `docs/knowledge`).
- Ringkasan ditulis ke `docs/work/<slug>/summary.md` di root `main` (bukan push ke branch `staging`: root selalu `main`, dan `staging` branch dilindungi).

## 1.9.0
Fase 1 integrasi Plane: **sinkron status satu arah**, work item lokal → kartu Plane. Mati bawaan; root yang tidak menyalakannya tidak berubah perilaku.
- Baru: `.claude/hooks/plane.mjs` dan perintah `harness.mjs plane sync [slug] [--dry-run] [--include-merged]` / `plane check`. Kartu dibuat di state sesuai status (`external_id` = slug, `external_source` = `harness`), `plane_id` ditulis ke frontmatter `plan.md` (sudah diabaikan oleh pembekuan plan), tiap pemindahan kolom memberi komentar bertanda `[harness]`.
- Config `plane`: `enabled`, `base_url` (https; http hanya localhost), `workspace`, `project_id`, `token_env` (nama variabel lingkungan; token tidak pernah di berkas), `marker`, `states` (status harness → nama state Plane; contoh: `in-review` → `In Review`). Blok `plane` lama (`enabled:false, project_id:null`) tetap kompatibel; installer tidak lagi menandainya sebagai modul lama.
- Pemicu: `audit` untuk peristiwa `status`/`approve`/`quick`/`promote` dan awal sesi menjalankan sync di proses latar (`planeKick`); tidak menunda hook, gagal diam, satu proses sekaligus (kunci `.harness/plane.lock`). Yang gagal dikirim diulang pada sync berikutnya.
- Keamanan: tanpa redirect, timeout 10 dtk, galat disaring `redact`, pesan galat tanpa header; `doctor` GAGAL bila `enabled` tanpa konfigurasi/token lengkap.
- Belum: Plane Wiki, polling dari Plane (Todo memulai Build), isi task di Plane.

## 1.8.5
Ditemukan saat update root project di Windows: `gc --yes` mencetak "dihapus: 0 dari 1" tanpa alasan karena worktree-nya **terkunci** (Claude Code mengunci worktree buatannya selama sesi hidup: `claude session <nama> (pid N)`; git menolak menghapus yang terkunci).
- `gc`: worktree root yang terkunci tidak masuk rencana hapus. Laporan "DITAHAN" menyebut alasan kunci dan cara menanganinya: tutup sesinya, atau bila sesi sudah mati, `git worktree unlock <path>` (keputusan manusia). Alasan lain (kotor, belum digabung, folder hilang) tetap disebut bersamaan.
- `doctor`: baris "tidak ada worktree di root" menandai `[dikunci]` pada worktree yang terkunci.
- Baru: workflow `.github/workflows/release.yml`. Saat `VERSION` berubah di `main`, ia membuat tag `vX.Y.Z` dan GitHub Release dengan catatan dari bagian `## X.Y.Z` di CHANGELOG. Dilewati bila release-nya sudah ada; gagal (merah) bila `VERSION` bukan semver atau bagian CHANGELOG-nya tidak ada. Hanya memakai `GITHUB_TOKEN` (`contents: write`). Alur rilis jadi: bump, PR, merge; tag dan release menyusul otomatis.

## 1.8.4
Untuk root ber-layout multi-repo: sesi background Claude Code (`claude --bg`, agent view) tidak lagi dipindah ke worktree di `.claude/worktrees/`. Itu perilaku bawaan Claude Code dan bertentangan dengan kebijakan 1.8.3 (root selalu di `main`).
- Installer menulis `{"worktree": {"bgIsolation": "none"}}` ke `.claude/settings.json` root, hanya untuk layout multi-repo (kunci dan nilai resmi: halaman agent view Claude Code). Nilai `bgIsolation` yang sudah dipilih user tidak ditimpa; kunci `worktree` lain milik user dibawa.
- `doctor`: baris baru "sesi background tidak dipindah ke worktree" (GAGAL bila multi-repo dan tidak ada `bgIsolation: "none"` di `settings.json` atau `settings.local.json`).
- `update-all.mjs` dan README: alur `harness-update.mjs` (di `main`, tanpa branch tambahan) dijadikan jalur update project; `update-all.mjs` mencetak catatan bahwa alur lamanya membuat branch `harness-update`.
- Batas yang perlu diketahui: setelan ini mengatur sesi background. Sesi yang kamu pindahkan ke background dengan `←` atau `/background` memang tidak pernah dipindah, dan worktree yang dibuat manual (mis. dari opsi worktree di aplikasi desktop) tidak diatur olehnya; `guard-bash` hanya menolak `git worktree add` oleh agent.

## 1.8.3
Kebijakan untuk semua project ber-layout multi-repo: **root selalu di `main`, tanpa worktree atau branch untuk root.** Catatan kerja (`docs/`) ditulis langsung di root `main` (commit oleh manusia); worktree hanya di repo service.
- `AGENTS.md`: aturan ditambahkan di "Batas keras".
- `guard-bash`: agent tidak bisa `git worktree add` di root (boleh di repo service: `git -C source-code/<svc> worktree add ...`, atau `cd` ke service). Layout `single` tidak terkena.
- `doctor`: baris baru "tidak ada worktree di root" (GAGAL bila ada).
- `gc`: worktree root yang bersih dan sudah digabung masuk rencana; `gc --yes` (hanya manusia) menghapusnya lewat `git worktree remove` tanpa `--force` dan tanpa menghapus cabangnya. Yang kotor, belum digabung, atau foldernya hilang ditahan dan dilaporkan.
- Installer: `.claude/worktrees/` masuk `.gitignore` root. Catatan: bila folder itu sudah terlanjur ter-track sebagai gitlink, hapus dari indeks dengan `git rm --cached` (installer tidak melakukannya).

## 1.8.2
Perbaikan gerbang Stop, ditemukan saat uji di Claude Code 2.1.318:
- Gerbang hanya menahan sesi yang mengerjakan item itu. Sebelumnya penanda "baru disentuh" memakai mtime berkas, padahal `git clone/pull/switch/merge` menulis ulang mtime semua berkas, sehingga sesi yang hanya menjalankan `/harness:status` ikut ditolak berhenti karena item lama milik orang lain. Kini `post.mjs` mencatat item yang disentuh tiap sesi (tulis ke `docs/work/<slug>/...`, atau perintah shell yang menyebut slug) di `.harness/state/touched-<sesi>.json`, dan `stop.mjs` hanya memeriksa item itu.
- `stop_gate.recent_hours` tidak lagi dipakai (kunci dibiarkan di config demi kompatibilitas).
- `PILOT.md` 9.4: wizard `/agents` sudah dihapus di Claude Code 2.1.318; routing diperiksa lewat berkas agent dan `measure`.

## 1.8.1
Perbaikan installer `--update`, ditemukan saat uji di project nyata:
- `docs/knowledge/_init.md` (log `/harness:init` milik user) tidak lagi ditimpa templat. Yang diperbarui di folder data hanya berkas bawaan harness: `docs/work/_TEMPLATE/*`, `docs/work/README.md`, `docs/knowledge/README.md`.
- `services`, `layout`, dan rule `svc-*.md` tidak lagi dihapus bila foldernya tidak ada di `source-code/` pada mesin itu (klon sebagian, repo belum di-clone). Service tersebut dipertahankan dan dilaporkan sebagai peringatan; `doctor` tetap menandainya. Service baru di disk ditambahkan di belakang urutan lama.

## 1.8.0
Baru: `.harness/events.jsonl` (event bermakna, rotasi, redaksi), `harness.mjs watch` (TUI papan kerja, Node murni), `summary.md` otomatis saat `done`/`merged`, `harness.mjs gc` (rencana; `--yes` hanya manusia), `harness.mjs log` kini membaca event log. `progress.md` template punya bagian `## Decision log`. Tidak ada perubahan perilaku yang merusak dari 1.7.0.

Catatan: rencana awal menyebut TUI sebagai binary Go; diganti Node murni karena repo ini tanpa dependency dan tanpa langkah build/rilis binary per OS.

## 1.7.0
Perintah `/harness:*` tidak berpenanda versi. Nama skill lama tetap berlaku (`init impact plan approve build review ship status knowledge next quick summarize`); ditambah `align` dan `update`. Tag/branch cadangan lama (`harness-pre-v1-*`, `harness-v1`) tidak diubah demi kompatibilitas.

| nama lama / perilaku lama | sekarang |
|---|---|
| label produk "Harness v1" (plugin, judul, banner) | "Harness" |
| `impact → plan → approve` | `impact → align → plan → approve` (item standard butuh `aligned`; quick, `analysis`, `onboard` dikecualikan; matikan: `align.required: false`) |
| `brief.md` berisi tabel permintaan/tujuan | objective saja: Objective, Success criteria, Out of scope, Open questions |
| `explorer`/`reviewer`/`implementer` semua mewarisi model sesi | sesi utama Sonnet; `scout`, `runner` Haiku; `reviewer` Opus (`omitClaudeMd`) |
| test hanya dijalankan gate saat `done` | `run-checks` menulis `.harness/evidence/<slug>/tests.json`; hook `Stop` menolak berhenti tanpa bukti |
| tidak ada serah-terima antar sesi | `.harness/handoff.md` (PreCompact/SessionEnd) disuntik di SessionStart |
| update lewat branch `harness-update` + review | tetap tersedia; ditambah `harness update` (di `main`, `pull --ff-only`, commit `chore(harness): update to vX.Y.Z`, push hanya bila `update.autoPush`) |

Berubah yang perlu kamu tahu: `.claude/settings.json` kernel sekarang menetapkan `"model": "sonnet"` (menimpa pilihan model di settings project; ubah setelah update bila perlu). `.harness/` masuk `.gitignore`. Work item `draft` yang sedang berjalan butuh `align.md` sebelum di-approve (salin template dari `docs/work/_TEMPLATE/align.md`, atau set `align.required: false` sementara).

Cara update pertama ke 1.7.0 (root masih 1.6.x, belum punya perintah `update`): `git pull` di folder agent-harness, lalu `node <agent-harness>/scripts/harness-update.mjs <root>` (atau `--all` setelah root terdaftar). Skrip ini juga memperbarui plugin skill global (`--no-plugin` untuk melewati). Setelahnya `/harness:update` dan kalimat "tolong root nya di update ke main" tersedia di root itu.

Baru: WorkStore (`store.mjs`, backend lokal), `harness.mjs run-checks | log | measure | update`, config `store`, `align`, `stop_gate`, `handoff`, `update`.
