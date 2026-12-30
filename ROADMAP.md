# Roadmap

Sisa pekerjaan harness 2.x. Yang sudah rilis tercatat di `CHANGELOG.md`; rencana 1.x (work item, Plane, pilot) dibuang di 2.0.0 dan bisa dibaca di riwayat git.

## Urutan setelah v2.6.3

[Kode v2.6.3](https://github.com/devhardiyanto/agent-harness/tree/v2.6.3) menjadi titik awal. I sampai L sudah diimplementasikan. Sisa uji lapangan dicatat di bawah. Nomor rilis mendatang adalah target. Setiap paket dimulai dari `main` setelah paket sebelumnya masuk.

| Paket | Target | Tujuan |
|---|---|---|
| I | 2.6.4 · patch | Lindungi data lokal dan pastikan status update sesuai hasilnya. |
| J | 2.6.5 · patch | Samakan perilaku konfigurasi, topik, review dan laporan. |
| U4 | Uji lapangan setelah J | Buktikan fakta tetap utuh dan berguna lintas sesi sebelum refaktor. |
| K | 2.6.6 · patch | Sederhanakan kode tanpa mengubah antarmuka atau hasil. |
| L | 2.7.0 · minor (temuan U4) · 2.8.0 (sisanya) | Tutup celah memori dan review dari U4; tambahkan audit memori dan pilihan baseline knowledge per service. |
| M | 2.9.0 · minor | Ukur hasil delegasi, review dan penggunaan memori di `growth`. |
| O | 2.10.0 · minor | Inspeksi sesi dan pengukuran aktivitas per peran sebelum benchmark. |
| P | 2.11.0 · minor | Validasi hasil tugas, rincian pengukuran dan dashboard terminal. |
| Q | 2.11.1 · patch | Cocokkan hasil antrean dengan peluncuran dan jelaskan penyebab tugas belum terverifikasi. |
| R | 2.11.2 · patch | Baca notifikasi berisi `<note>` dan jelaskan penolakan XML. [Bukti kandidat dan QA](docs/qa-2.11.2.md). |
| S | 2.12.0 · minor | Automated Growth di akhir sesi dan diagnosis cakupan. [Baseline dan QA](docs/qa-2.12.0.md). |
| S | 2.12.1 · patch | Hitung sesi cabang sekali, tampilkan edit langsung sesi utama dan hitung ulang setelah pemetaan berubah. |
| T | 2.13.0 · minor | Agent QA `soren-qa`, serah terima koleksi API dan acuan UI. [Panduan dan uji lapangan](docs/qa-agent.md). |
| V | 2.14.0 · minor | QA di URL yang disebut user, alur uji dan perbaikan otomatis, server lokal dan akun uji. |
| W | 2.14.1 · patch | `TaskStop` tidak lagi terblokir, shell QA diganti `qa kirim`, dan aturan minimalis berlaku di repo ini lewat `CLAUDE.md`. [Panduan uji](docs/qa-2.14.1.md). |
| X | 2.15.0 · minor | Tiket antar sesi, satu sesi utama yang melapor, dan tanda pemakaian Chrome dan server. [Panduan uji](docs/qa-2.15.0.md). |
| Y | 2.16.0 · minor | Token user uji per service. [Panduan uji](docs/qa-2.16.0.md). |
| Z | 2.16.1 · patch | Perbaiki integritas pengukuran dan isolasi QA sebelum benchmark. |
| Z2 | 2.16.2 · patch | Bedakan riwayat tersimpan dari kegagalan yang masih bisa diperbaiki, dan cocokkan delegasi menurut identitas. |
| Z3 | 2.16.3 · patch | Sesi tanpa transkrip tidak dicatat gagal, transkrip besar dibaca lebih cepat, dan QA mengenali sesi yang masih berjalan. |
| N | Evaluasi setelah uji lapangan paket T sampai Z3 | Jalankan benchmark setelah mengecek cakupan data. |

Patch memperbaiki perilaku yang dijanjikan. Minor menambah kemampuan yang kompatibel. Perubahan kontrak publik yang memutus kompatibilitas perlu migrasi atau rilis mayor. Perubahan roadmap dan hasil eksperimen saja tidak menaikkan versi.

Status paket QA. Uji otomatis berjalan di CI Ubuntu dan Windows. Uji lapangan dijalankan user di project nyata.

| Rilis | Uji otomatis | Uji lapangan |
|---|---|---|
| 2.14.1 | lulus | `TaskStop`, `qa kirim`, URL luar, dan browser desktop lulus. Ukuran ponsel dan kasus berlogin belum |
| 2.15.0 | lulus | Tiket antar sesi lulus dengan dua sesi asli di API contoh. Tanda Chrome belum |
| 2.16.0 | lulus | Belum |
| 2.16.1 | lulus | Growth di tiga root: tidak ada transkrip tersedia yang gagal, baris rusak atau duplikat, dan sync kedua stabil. QA menandai `FAIL` karena 19 snapshot gagal tanpa transkrip, diperbaiki di 2.16.2 |
| 2.16.2 | lulus | Tiga root: 463 dari 463 delegasi cocok, tanpa gagal aktif, baris rusak atau duplikat. Dua root `FAIL`: satu karena angka berubah pada sync kedua, satu karena hook 6,1 detik pada transkrip 348 MB. 23 snapshot gagal tanpa transkrip |
| 2.16.3 | lulus | Belum |

Penilaian 403 oleh `soren-qa` (H9) baru berupa instruksi. Sebelum benchmark, buktikan di lapangan: token kedaluwarsa (401, atau 403 yang menyebutnya) meminta pembaruan token; 403 untuk user tanpa hak lulus; 403 untuk user yang berhak gagal; hak yang tidak diketahui dicatat belum diuji.

Batas Growth yang ditunda dari review 2.16.1. Semuanya hanya bisa mengurangi angka atau mengubah status, tidak menggandakan:

- Panggilan lewat retensi, transkrip agent terhapus, lalu sesi diimpor manual ke topik lain.
- Waktu berkas agent lebih lama daripada isinya, dan panggilannya lewat retensi.
- Dua sync bersamaan bisa menampilkan gagal walau data yang lebih baru sudah tersimpan.
- Jumlah sesi di cakupan bisa kurang satu di tepi periode.
- Tugas yang dipanggil oleh agent lain tidak dipertahankan bila transkrip agent itu terhapus.

Ditunda: impor melingkar `lib.mjs` dan `config-check.mjs`. Tidak menimbulkan galat, jadi diperbaiki saat salah satunya berubah.

**Kapan sebuah temuan hijau?** Tautkan PR, commit, tes regresi dan hasil CI di baris temuan saat menutupnya. Untuk bug, tunjukkan tes gagal pada versi terdampak lalu lulus setelah perbaikan. Jalankan `npm test` dan `node scripts/check-repo.mjs` pada Ubuntu dan Windows dengan Node 22 dan 24. Untuk perilaku agent, sertakan bukti hasil tugas dan pemeriksaan diff. Catat uji lapangan yang belum dilakukan terpisah. CI hijau saja belum membuktikan efektivitas agent.

### I · Integritas data dan hasil update

Mulai di `release-2.6.4`. Gunakan repo sementara, remote Git lokal dan data sintetis. Uji kegagalan tanpa mendorong perubahan ke project pengguna.

| ID | Lokasi utama | Kriteria lulus |
|---|---|---|
| H-01 | `install.mjs`, `scripts/installer/apply.mjs` | Instalasi awal dan update mempertahankan file pengguna, termasuk `ops/local.md`, file ignored dan untracked. Gunakan manifest atau bukti kepemilikan per file. Jika terjadi benturan yang tidak jelas, dry run menunjukkan path dan eksekusi berhenti sebelum mutasi. |
| H-02 | `scripts/harness-update.mjs` | `doctor` gagal, tidak berjalan atau mengembalikan laporan rusak menghentikan push, termasuk saat `autoPush` aktif. SHA remote tetap. Laporkan commit lokal dan langkah pemulihan. |
| H-03 | Installer dan updater | Commit ditolak menghentikan push. Push yang diminta tetapi ditolak membuat update gagal. Pada `--all`, root lain tetap diproses, hasil per root terlihat dan exit code akhir nonzero jika ada kegagalan. Uji juga versi sama, tanpa remote dan sukses penuh. Rollback berulang tidak membatalkan commit lain secara diam-diam. |
| H-04 | `simpul.mjs` | `--pakai` hanya memperbarui `kuat` dan `dipakai`. Bandingkan isi selain kedua field secara byte per byte, termasuk metadata asing, komentar, baris Terkait dan CRLF. |
| H-10 | `simpul.mjs`, `guard.mjs` | Ukur hasil akhir termasuk frontmatter dan tautan. Uji 1.000 dan 1.001 karakter serta fakta 960 karakter yang melampaui batas setelah serialisasi. Tolak pemecahan yang terlalu panjang sebelum menerbitkan simpul, tanpa memotong fakta atau mengubah sumber. |

### J · Konsistensi lintas fitur

| ID | Kriteria lulus |
|---|---|
| H-05, H-06 | Fixture `apps/api` tetap multi-repo setelah update. Deteksi, rule, ignore, bootstrap dan delegasi mengikuti `services_dir`. Konfigurasi rusak atau salah tipe menghasilkan diagnosis field yang jelas dan exit nonzero tanpa menimpa data. |
| H-07 | Dua tanggal dengan slug sama meminta pilihan sebelum membuka, menutup atau menulis laporan. ID lengkap tetap langsung bekerja. Uji tutup → buka → tutup dan konsistensi indeks. |
| H-08, H-09 | Uji CLI gagal, respons kosong, item null, field hilang, severity asing, aksi ditolak dan daftar kosong valid. Hanya hasil valid boleh tuntas. Laporan dan status proses membedakan kegagalan dari nol temuan. Dokumentasikan dampak terhadap pemanggil dan sediakan jalur kompatibel bila diperlukan. |
| H-11, H-14 | Status helper HTTPS memeriksa konfigurasi efektif meski penanda akun masih ada. Jalur SSH tetap berfungsi. Jelaskan dan uji cakupan `--no-pull` untuk installer dan root secara terpisah. Selaraskan instruksi plugin dengan urutan update dan `root_branch`. |
| H-12, H-13 | Bootstrap dan knowledge memakai baseline yang sama. Umur tidak terbaca tetap berstatus tidak diketahui sampai cache dan tampilan. Urutkan 10 topik terakhir menurut penutupan, uji topik lama yang baru ditutup dan data koreksi yang hilang. |
| H-15 | Reviewer memeriksa perubahan commit, staged, unstaged dan daftar file baru yang relevan dengan tetap mengikuti kebijakan data. Uji temuan yang hanya muncul di staged dan catat cakupan yang dilewati. |

### K · Pemeliharaan

- R-01 sampai R-03. Verifikasi paritas suite tanpa setup lama pada empat job sebelum menghapusnya. Satukan utilitas dengan kontrak yang sama. Pisahkan `doctor` dan `growth` dari dispatcher sambil menjaga kernel terpasang tetap mandiri.
- R-04 dan R-05. Bersihkan pesan versi lama, pertahankan migrasi, baca memori sekali per perintah dan bandingkan hasil sebelum/sesudah. Uji ulang guard, pemulihan remap dan status line sempit.
- Uji pembaruan GitHub Actions di PR terpisah. Validasi bagian changelog untuk versi rilis sebelum merge dan cocokkan versi plugin dengan kernel yang diterbitkan.

### L · Memori dan knowledge

Selesai di 2.7.0 (temuan U4):

- Guard menolak tulis memori lewat shell: redirect, `tee`, `sed -i`, `cp`/`mv`/`rm`, fungsi shell dengan path relatif dari dalam `docs/memory/f`, dan skrip Python/Node yang menulis sambil menyebut path memori.
- Guard menolak simpul baru atau yang bertambah panjang melewati `ringkas:` 100 atau isi 400 karakter. Simpul lama boleh dipadatkan bertahap.
- Satu sistem memori (B-09): guard menolak tulis ke memori bawaan Claude Code, `doctor` memperingatkan berkas tersisa. Belum: mematikan fitur itu lewat pengaturan (nama setelannya belum terverifikasi).
- Pemakaian simpul: `ingat` mencatat simpul teratas, `topic close` menaikkan `kuat` sekali. Simpul hasil migrasi memakai tanggal berkas asal (aturan B-08).
- Review sebelum push (T-07): prompt `lucia-rv` hanya objektif, kriteria dan diff; `clean` berarti tanpa BLOCKER dan MAJOR; guard menolak push branch kerja service tanpa `harness.mjs review <svc> --clean` untuk HEAD itu.
- Skill `topic`: buka ulang sebelum menulis ke topik yang sudah ditutup; baris "menunggu merge" yang sudah merged diperbarui saat tutup.

Selesai di 2.8.0:

- `knowledge_check.baseline` per service; `knowledge`, bootstrap, dan `agy-review` menampilkan ref, SHA, dan alasan. Tanpa konfigurasi, perilaku lama tetap.
- `memori --audit` hanya-baca: simpul tidak valid, di atas target, tanpa ringkasan, tautan rusak, rujukan topik/knowledge hilang, kapasitas working set. Tes memastikan isi `docs/` tidak berubah.
- Bootstrap per gelombang maksimal 4 `scout`; scout dilarang menulis berkas sementara.

Belum: uji lapangan bootstrap ringkas di service baru dan pembaruan setelah merge. Keputusan format D1 tetap terbuka.

### M · Growth dan delegasi

Implementasi 2.9.0 dan prosedur QA ada di [panduan Growth](docs/growth.md). Pengujian otomatis memakai fixture sintetis. Validasi lapangan masih diperlukan untuk transkrip, kelengkapan pencatatan, atribusi agent dan biaya pengukuran. Target performa menunggu bukti. Perintah posisi branch tetap usulan terpisah.

Simpan hitungan lokal per topik dengan ID tugas dan versi aturan. Hindari menyimpan isi percakapan atau kode. Tampilkan periode, jumlah sampel dan data yang hilang. Jangan mengubah data yang hilang menjadi nol.

| Ukuran | Cara membaca dan menguji |
|---|---|
| Ketepatan delegasi | Edit kode oleh spesialis yang sesuai bidang dibagi semua edit kode yang bisa diklasifikasi. Target ≥ 90%. Tampilkan edit yang belum bisa diklasifikasi terpisah. Uji tugas lintas service dan migrasi. |
| Intervensi pengguna | Hitung pesan pengguna setelah permintaan awal per topik selesai. Target ≤ 3 per topik. Tampilkan distribusi, jumlah yang melampaui target dan koreksi eksplisit secara terpisah. |
| Hasil review | Catat temuan dikonfirmasi, ditolak atau belum diverifikasi beserta bukti. Hitung presisi hanya dari temuan yang sudah diputuskan. Pisahkan temuan reviewer independen dan status review gagal. |
| Draf dan memori | Catat draf dipakai utuh, diubah atau dibuang serta hasil tes. Ukur fakta yang ditemukan dan digunakan dengan tepat dari tugas dengan fakta acuan. |

Kepatuhan pola service (digabung ke 2.9.0):

- `knowledge` dan B-05 melaporkan service yang belum punya `patterns.md` sebelum spesialis menyentuhnya; bootstrap ringkas saat ini hanya membuat `summary.md`.
- Laporan spesialis menyebut `pola: patterns.md:<baris>` untuk tiap titik perubahan.
- `lucia-rv` menandai perubahan yang menyimpang dari `patterns.md` sebagai temuan.
- Cabang lanjutan O-16 yang bisa dipertimbangkan: `harness.mjs posisi <svc>` mencetak jalur per branch dari git dan PR, agar diagram tidak disusun manual.

Uji perhitungan memakai data sintetis yang diketahui hasilnya, termasuk nol sampel dan tugas berulang. Bandingkan tugas ringan, normal dan lintas service. Pertahankan T-01, batas T-12 dan pemeriksaan spesialis selama pengukuran. Catat kapan antislop relevan dan biaya review tambahan bila tersedia. Ubah aturan delegasi hanya setelah evaluasi N.

## Perlu uji di mesin nyata

| # | hal |
|---|---|
| U4 | `memori --pecah` di root nyata (astra, event, yhpa), lalu `ingat` dan `belajar` menulis simpul selama beberapa topik |

Hasil sementara U4 (2026-12-15, harness 2.6.6, panduan `docs/qa-u4.md`):

| Hal | Hasil |
|---|---|
| Kondisi awal | astra 43 simpul (working set 20), event 20 (14), yhpa 10 (10). Tidak ada simpul bermasalah setelah validasi 2.6.6 |
| Tambah fakta oleh `belajar` | Berjalan: simpul bertambah sejak migrasi (astra 14 → 43, yhpa 5 → 10). Target belum selalu dipatuhi: ringkasan > 100 karakter (astra 2, yhpa 5) dan isi > 400 (astra 2, yhpa 1) |
| Panggil lintas sesi | Fakta di luar working set ditemukan dan dijawab benar: 2 kasus astra, 1 kasus event. Satu kasus astra tidak bisa dinilai karena fakta yang sama ada di `.claude/rules` |
| Pencatatan pemakaian | Tidak konsisten: gagal pada 2 kasus astra (`kuat` dan `dipakai` tidak berubah). Lulus pada 1 kasus event: satu perintah shell sebelum `memori --pakai`, diff hanya `kuat` 1 → 2 dan `dipakai`, simpul naik ke working set dan simpul terlemah keluar |
| Ringkas memori (event) | Lulus: ringkasan ditambahkan dulu ke 20 simpul, isi hanya dipadatkan untuk simpul bertautan topik, simpul tanpa tautan dilewati dan ditanyakan ke user, fakta yang tidak ada di topik tetap di simpul. Working set 14 → 19 simpul (2889/3000), 0 simpul di atas 400 karakter. Catatan: agent kembali menulis tiga skrip Node ad-hoc untuk mengubah simpul, bukan lewat Edit atau perintah harness |
| Topik selesai tanpa topik aktif (event) | Perilaku benar: sesi tanpa topik tidak menutup topik lain secara diam-diam, tidak menyimpan fakta baru, dan bertanya topik mana yang dimaksud. Bukan uji `belajar` karena sesi tidak mengerjakan topik |
| Pemakaian organik (astra, bootstrap 11 service) | Fakta dari working set dipakai tanpa diminta: baseline knowledge `origin/HEAD` yang memberi "usang" palsu, jalur APK, dan alur PR ms-go. Fakta service baru ditulis ke `docs/knowledge/`, bukan ke memori, sesuai B-05. Sesi tanpa topik diakhiri tanpa `belajar`. Catatan lain: dua scout menulis berkas sementara di `/tmp` walau tugasnya hanya membaca, dua scout macet 600 detik, dan dua lagi berhenti di batas 15 giliran pada 11 scout paralel |
| Topik selesai (astra, topik KPB Daya) | Lulus: `summary.md` dengan `koreksi: 3`, baris INDEX, catatan "menunggu merge" di knowledge dua service, simpul memori diperbarui tanpa kembar (ringkasan ≤ 100, `asal` = topik), `memori --bangun`. Sesi sebelumnya (`/summarize`) menambah 2 simpul baru yang memenuhi target. Guard menolak penulisan simpul lewat `sed`, lalu agent beralih ke Edit |
| Temuan proses dari topik yang sama | Hasil kerja meleset dari objektif walau review `clean`: syarat IF lama disalin tanpa dicek artinya, PR dibuat sebelum review Lucia (melanggar T-07), dan prompt review menyuruh Lucia memvalidasi usulan orkestrator, bukan objektif. User yang menemukan celah dengan dua pertanyaan. Bahan Paket M (efektivitas review) |
| Rujukan sebelum bertanya ke tim (astra) | Lulus: ditanya "ada knowledge atau PDF soal qr_scan_service?", agent menelusuri memori, topik, sesi, dan 8 PDF, menemukan simpul dan rangkuman sesi yang relevan, lalu menurunkan klaimnya sendiri dengan baris `Koreksi:` (dari "saklar new flow" menjadi "izin scan QR per AHASS, maksud bisnis belum terkonfirmasi") dan menahan PR sampai ada jawaban tim |
| Memori ganda (ketiga root) | Gagal: memori bawaan Claude Code aktif di ketiga root (astra 19 berkas, event 9, yhpa 8, di luar `MEMORY.md`-nya), sebagian kemungkinan sisa sebelum harness (mis. Plane, worktree). Contoh: pelajaran "cek arti tiap syarat terhadap objektif" disimpan ke memori bawaan Claude Code (`~/.claude/projects/<root>/memory/`), bukan ke `docs/memory/f/` atau `~/.harness/USER.md`. Di folder itu juga ada preferensi lain (draf WA). Akibatnya pelajaran tidak lewat guard, tidak ter-commit, tidak terlihat di `memori`/`doctor`, dan hanya ada di satu mesin |
| Migrasi memori bawaan (yhpa) | Lulus: tabel keputusan dulu, eksekusi setelah setuju. 8 berkas → 3 simpul (ringkasan ≤ 100), 2 baris `USER.md` (1.325/1.500), sisanya dibuang karena usang, duplikat, atau bertentangan dengan simpul yang lebih baru. Guard menolak tulis simpul lewat heredoc, agent beralih ke Write. Folder asal kosong, `memori --bangun` 16/17. Catatan: `asal: memori-auto/<berkas>` bukan format tanggal/topik B-08 |
| Migrasi memori bawaan (astra) | Lulus dengan catatan: 19 berkas → 10 simpul, 1 simpul diperbarui, 2 skill proyek, 1 baris `USER.md` (1.422/1.500); pilihan yang tidak diisi user diputuskan, diungkapkan, dan diberi perintah pembatalan. Dua masalah: (1) 10 simpul ditulis lewat Bash dengan fungsi shell `w(){ cat > "$1.md"; }` dari dalam `docs/memory/f`, dan guard tidak menolaknya, padahal di yhpa `cat >` dengan path lengkap ditolak; (2) simpul hasil migrasi diberi `dipakai` = hari ini, sehingga menggeser 10 simpul lama dari working set hanya karena tanggal |
| Migrasi memori bawaan (event) | Lulus dengan catatan: 9 berkas → 6 simpul + 1 baris `USER.md` (1.391/1.500), wslc masuk simpul event sesuai arahan. Dua catatan: (1) simpul ditulis lewat fungsi shell `w() { cat > "$1.md"; }` dari dalam `docs/memory/f` dan lolos guard, pola yang sama dengan astra; (2) simpul aturan keselamatan "SQL prod READ ONLY" keluar dari working set karena simpul hasil migrasi bertanggal hari ini |
| Topik selesai ulang (astra, topik KPB Daya, 2026-12-16) | Lulus dengan catatan: topik yang sudah ditutup pagi hari ditutup lagi setelah merge dan deploy staging. `summary.md` diperbarui di tempat (status "selesai di staging"), rangkuman sesi diperbarui, baris INDEX tidak dobel, reminder production disimpan sebagai simpul (ringkasan ≤ 100, `kuat: 2`). Catatan: (1) pekerjaan setelah tutup pertama ditulis ke `plan.md` topik yang sudah ditutup tanpa buka ulang; (2) baris "menunggu merge" di knowledge tidak diperbarui walau #5377/#677 sudah merged; (3) reminder bertanggal disimpan sebagai fakta memori dan harus dihapus manual |
| Panggil lintas hari (astra) | Lulus: simpul deploy staging ms-go yang diperbarui 12-14 ("cek tag `-stg` terakhir ancestor `origin/main`") dipakai tanpa diminta saat `make deployed` 12-16, dan dilaporkan "tidak ada build orang lain yang tertimpa" |
| Celah guard lewat Python (astra) | Gagal: saat `/summarize` 12-14, skrip Python heredoc membuat 2 simpul dan mengubah 1 simpul (`open(p).write`) tanpa ditolak, sedangkan `sed` di sesi yang sama ditolak. Pola sama dengan fungsi shell |
| Setuju sebelum verifikasi (astra) | Agent membuka jawaban dengan "Kamu benar" atas dugaan user bahwa syarat `qr_scan_service` keliru, lalu riwayat git membuktikan syarat itu sudah ada sejak 2025 dan PR tidak perlu diubah. Lucia kembali diminta "menguji ulang analisa tadi, termasuk usulan" dan berhenti di batas 30 giliran sebelum menulis laporan |
| Review dengan prompt objektif saja (event, template PR G-08) | Lulus dengan catatan: draf dan rencana branch ditampilkan dulu, kofi-ops mengubah 4 repo tanpa commit, lucia-rv diberi objektif + kriteria + diff saja, dan push/PR baru setelah `VERDICT: clean` (T-07 dipatuhi). Lucia menemukan risiko nyata di luar lingkup (`package-lock.json` frontend ikut ter-commit bila tanpa path eksplisit). Catatan: verdict `clean` padahal ada temuan MAJOR; aturan verdict perlu tegas (MAJOR terbuka → bukan clean, atau MAJOR yang bersyarat diturunkan jadi catatan) |
| Sisa | "Topik selesai" di topik lain yang berbeda (tutup ulang di atas masih topik yang sama) |

Untuk U4, catat versi, jumlah simpul dan karakter sebelum/sesudah per root. Jika memori sudah dipecah, jangan ulangi migrasi. Uji tambah fakta, panggil di sesi berikutnya, periksa pemakaian yang benar dan jalankan "ringkas memori". Tinjau `git diff -- docs/memory/f` sebelum commit, khususnya dua simpul tanpa rujukan topik. Isi keduanya harus tetap utuh tanpa persetujuan pemindahan. Simpan bukti rinci di root masing-masing.

Sudah lulus:

| # | hal | hasil |
|---|---|---|
| U3 | `agy-review` end-to-end di root nyata | lulus 2026-12-09 (Windows, Node 24, harness 2.4.2, model `gemini-4-neon-high`): status `tuntas`, temuan terstruktur dengan `path:baris`, tanpa aksi ditolak dan tanpa tulis di salinan; base jatuh ke `origin/HEAD` saat `main` tidak ada. Uji kecil sebelumnya: `structured_output` terisi, satu giliran, 25 detik |
| U2 | lebar status line dari `process.stdout.columns` di Windows Terminal | lulus 2026-12-10 (Windows Terminal, harness 2.6.0): di sekitar 110 kolom segmen plugin dibuang dan nama topik dipotong dengan `…`; di sekitar 75 kolom baris pertama tinggal root dan topik. Kedua baris tetap satu baris tanpa bungkus. Kerusakan tampilan sesaat setelah jendela diubah berasal dari reflow Windows Terminal atas seluruh layar Claude Code dan hilang setelah render berikutnya |
| U5 | `agy-task` end-to-end di root nyata | lulus 2026-12-10 (Windows, harness 2.5.0, model `gemini-4-neon-high`): status `tuntas`, patch hanya menyentuh 2 berkas yang diminta, `git apply --check` bersih, tanpa aksi ditolak; ringkasan menyebut test yang perlu dijalankan. 16 berkas dilewati karena pola rahasia (sebagian besar test dengan token/password tiruan) |

Ditutup tanpa uji:

| # | hal | alasan |
|---|---|---|
| U1 | `git-auth` untuk remote HTTPS di Windows | 2026-12-10: ketiga root nyata (25 service) memakai remote SSH beralias per akun, sehingga `git-auth` melaporkan "helper tidak perlu" untuk semuanya. Jalur HTTPS tetap tercakup test dengan `gh` tiruan; uji ulang bila ada service dengan remote HTTPS |

## O · Atribusi aktivitas dan kualitas data

Lihat [panduan Growth](docs/growth.md). Inspeksi lokal, korelasi anak langsung, status tugas latar, deduplikasi dan pemetaan jalur diuji dengan data sintetis. Uji lapangan perlu memeriksa kecocokan ID, notifikasi akhir, edit spesialis dan token. Ulangi impor sesi satu topik, lalu pastikan total tidak berubah. Jangan menyimpulkan biaya atau ketepatan delegasi dari jumlah file.

## P · Kualitas metrik dan tampilan terminal

Prosedur QA per root ada di [panduan Growth](docs/growth.md#dashboard-terminal). Cocokkan status dengan hasil tugas asli, tinjau peran yang belum teridentifikasi dan hitung konflik sebelum membandingkan produktivitas. Uji pembacaan metadata XML memakai data sintetis. Verifikasi lapangan tetap diperlukan.

## Q dan R · Verifikasi tugas latar

Kandidat R memulihkan hasil akhir pada 261 dari 281 panggilan di tiga project. [Catatan QA](docs/qa-2.11.2.md) memisahkan bukti kandidat dari pemeriksaan setelah rilis. Uji impor ulang terisolasi lulus pada satu sesi per root di 2.11.3. Selidiki transkrip anak yang tidak terkait dan peran yang belum dikenali secara terpisah.

## S · Automated Growth

Tiga sesi uji 2.11.3 menunjukkan bahwa impor berulang mempertahankan jumlah tugas dan token. Pada uji 2.16.1, laporan tiga root memuat 421 delegasi dari transkrip yang tersedia dan 85 dari riwayat dalam 90 hari. [Panduan uji 2.12.0](docs/qa-2.12.0.md) tetap berlaku untuk sesi baru dan sesi lanjutan. Bandingkan hasil otomatis dengan inspeksi lokal. Periksa sesi tanpa topik, konflik topik dan impor manual. Jangan menilai efektivitas dari kenaikan jumlah catatan.

## N · Evaluasi harness

Bandingkan Claude Code standar dengan Claude Code + harness pada fixture dan commit yang sama. Mulai dari tiga tugas dengan kriteria penerimaan tertulis: regresi satu repo, perubahan kontrak dua service, dan melanjutkan pekerjaan lintas sesi yang bergantung pada satu fakta proyek.

1. Kunci versi Claude Code, model, effort, waktu, izin tool, dan pengarahan awal. Untuk tiap kondisi gunakan checkout dan sesi baru; tukar urutan kondisi antar percobaan.
2. Simpan versi harness, commit fixture, ID tugas, kondisi, hasil pemeriksaan penerimaan, waktu, koreksi pengguna, dan token input/output jika tercatat. Untuk tugas lintas sesi, catat apakah fakta yang ditentukan ditemukan dan dipakai dengan tepat.
3. Jalankan pemeriksaan penerimaan yang sama di kedua kondisi. Laporkan hasil per pasangan dan jumlah percobaan, termasuk hasil gagal dan data token yang tidak tersedia.

Hasil benchmark belum tersedia. Target operasional `growth` di atas tetap dicatat terpisah.

## Terbuka untuk diskusi

| # | hal |
|---|---|
| D1 | format dan cakupan bootstrap knowledge (`docs/knowledge/<svc>/`) |
| D2 | Dukungan GitLab untuk `git-auth` ditunda. |

## Keputusan D3: memori berjaringan (rilis 2.4.0)

Disepakati 2026-12-06. Rancangan visual: artifact "Memori Berjaringan".

| hal | keputusan |
|---|---|
| arah | jaringan catatan ringan (teks, tag, tautan), tanpa dependency; embedding ditolak |
| cakupan | simpul per root; `USER.md` tetap satu berkas |
| lupa | hanya dilaporkan; arsip lewat perintah setelah user setuju |
| migrasi | `memori --pecah` (rencana) → `--apply`; tautan diisi bertahap oleh `belajar` atau sekali minta |

## Keputusan 2.5.0: `agy-task`

Disepakati 2026-12-04. agy membantu mengerjakan tanpa pernah menyentuh repo: ia menulis di salinan, harness mengembalikan patch, spesialis Claude yang menerapkan.

| hal | keputusan |
|---|---|
| pemanggil | spesialis langsung (`nikola-be`, `hana-fe`, `kofi-ops`) lewat `node .claude/hooks/harness.mjs agy-task <topik> <svc> "<instruksi>"`; wajib disebut di laporannya |
| isolasi | salin berkas yang dilacak git (`git ls-files`, keadaan branch kerja) ke folder sementara di luar root, tanpa `.env`/berkas rahasia/`.git`/`node_modules`; agy menulis di salinan (headless menyetujui edit di folder kerja, menolak shell dan tulis di luar folder) |
| hasil | selisih salinan vs asli → `docs/topics/<topik>/agy-task-<svc>-<n>.patch` + ringkasan agy; salinan dibuang |
| penerapan | spesialis meninjau patch, `git apply` di branch kerjanya, menjalankan test (agy tidak bisa menjalankan test). Perubahan ke repo tetap lewat Claude dan guard |
| catatan | `plan.md`: "dibantu agy" + patch dipakai utuh / diubah / dibuang (bahan ukur) |
| boleh | pekerjaan mekanis yang jelas (boilerplate, CRUD meniru pola, test untuk fungsi yang ada, refactor berulang), draf alternatif setelah spesialis dua kali gagal, tugas besar mekanis untuk menghemat kuota Claude |
| tidak boleh | migrasi/skema (`freya-dba`), kode keamanan (auth, otorisasi, kripto, secret), kontrak lintas service, konfigurasi deploy/CI |
| instruksi | menyebut berkas yang diubah dan pola yang ditiru (`path:baris`), seperti prompt ke spesialis |
| model | `second_opinion.model_task` (kosong = `model`), mis. `gemini-4-neon-high` |
| aktif | ikut `second_opinion.agy` per root |

