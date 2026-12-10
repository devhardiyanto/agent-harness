# Roadmap

Sisa pekerjaan harness 2.x. Yang sudah rilis tercatat di `CHANGELOG.md`; rencana 1.x (work item, Plane, pilot) dibuang di 2.0.0 dan bisa dibaca di riwayat git.

## Berikutnya

| # | hal | rilis |
|---|---|---|
| 3 | Ukuran orkestrator di `growth`: porsi edit kode oleh spesialis yang benar (target ≥ 90%) dan ketikan user per topik (target ≤ 3), dari audit | belum dijadwalkan |

## Perlu uji di mesin nyata

| # | hal |
|---|---|
| U4 | `memori --pecah` di root nyata (astra, event, yhpa), lalu `ingat` dan `belajar` menulis simpul selama beberapa topik |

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

## Evaluasi harness

Bandingkan Claude Code standar dengan Claude Code + harness pada fixture dan commit yang sama. Mulai dari tiga tugas dengan kriteria penerimaan tertulis: regresi satu repo, perubahan kontrak dua service, dan melanjutkan pekerjaan lintas sesi yang bergantung pada satu fakta proyek.

1. Kunci versi Claude Code, model, effort, waktu, izin tool, dan pengarahan awal. Untuk tiap kondisi gunakan checkout dan sesi baru; tukar urutan kondisi antar percobaan.
2. Simpan versi harness, commit fixture, ID tugas, kondisi, hasil pemeriksaan penerimaan, waktu, koreksi pengguna, dan token input/output jika tercatat. Untuk tugas lintas sesi, catat apakah fakta yang ditentukan ditemukan dan dipakai dengan tepat.
3. Jalankan pemeriksaan penerimaan yang sama di kedua kondisi. Laporkan hasil per pasangan dan jumlah percobaan, termasuk hasil gagal dan data token yang tidak tersedia.

Hasil benchmark belum tersedia. Target operasional `growth` di atas tetap dicatat terpisah.

## Terbuka untuk diskusi

| # | hal |
|---|---|
| D1 | format dan cakupan bootstrap knowledge (`docs/knowledge/<svc>/`) |
| D2 | dukungan GitLab untuk `git-auth` |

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

