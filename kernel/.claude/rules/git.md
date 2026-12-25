# Git dan akun

- G-01. Akun per repo service: `node .claude/hooks/harness.mjs git-auth which <svc>`. Sumbernya `harness.config.json` → `git.services.<svc>`, lalu `git.default_account`. Root memakai akun gh aktif.
- G-02. `git push/fetch/pull` di repo service: remote SSH dengan alias per akun (`git@github-work:org/repo.git`) sudah memakai kunci akun yang benar; remote HTTPS memakai credential helper lokal (`harness.mjs git-auth --apply`). `git-auth` menyebut "belum terpasang" → minta user menjalankannya; jangan ubah config git sendiri.
- G-03. Perintah `gh` untuk repo service selalu dengan token akunnya dan repo eksplisit, tanpa switch: `GH_TOKEN="$(gh auth token --user <akun>)" gh pr create -R <owner/repo> ...`. `<owner/repo>` dari `harness.mjs git-auth repo <svc>` (gh tidak mengenali alias SSH). Jangan `gh auth switch`, jangan mencetak token (guard memblokir `gh auth token` di luar `$(...)`).
- G-04. Kerja di branch kerja (`feat/…`, `fix/…`) dari base yang disepakati di topik. Tidak commit/push ke branch dilindungi, tidak force push, tidak merge PR.
- G-05. Commit kecil dengan pesan yang menjelaskan "mengapa". Tidak meng-commit `.env`, kredensial, atau berkas besar hasil build.
- G-06. GitLab atau host lain: belum didukung `git-auth`; ikuti kredensial yang sudah ada di repo itu dan sebutkan ke user.
- G-07. Commit, PR, dan komentar di repo service ditulis atas nama user: tanpa penanda AI (`Co-Authored-By: Claude`, "Generated with Claude Code", link sesi, emoji 🤖, nama model). Pakai format body PR di G-08.
- G-08. Pakai struktur ini untuk body PR repo service. PR yang membawa migrasi menyebut urutan rilisnya: apa yang dijalankan dulu, dan PR mana yang harus menunggu.

  ```markdown
  ## Ringkasan
  <1–2 kalimat tentang masalah atau tujuan dan dampaknya>

  ## Titik perubahan
  - [`<path pendek>:<baris>`](<permalink>): <satu kalimat tentang logika yang berubah dan alasannya>

  ## Verifikasi
  - `<perintah>` → <hasil>

  ## Risiko
  - <yang tetap berlaku atau perlu dicek setelah deploy>
  ```

  Hapus bagian Risiko bila tidak relevan. Untuk titik perubahan:

  - Satu titik untuk satu perubahan perilaku. Jelaskan tujuan logikanya. Lewati ubah nama variabel atau konstanta, format, import, dan komentar, kecuali ada dampak perilaku. Contoh: key cache baru mencegah token lama terbawa.
  - Ambil baris sisi baru dari `git diff -U0 <base>...HEAD -- <path>`. Hunk `+a,b` menunjuk `a` sampai `a+b-1`. Tulis `:47` untuk satu baris dan `:102-115` untuk rentang. Untuk hunk yang hanya menghapus baris, rujuk logika terkait yang masih ada bila relevan. Untuk berkas baru, tulis `(baru)` tanpa nomor baris dan sebut apa yang dibuat atau diuji.
  - Gunakan permalink `https://github.com/<owner/repo>/blob/<sha commit terakhir>/<path>#L<a>-L<b>` atau `#L<a>` untuk satu baris. Ambil `<owner/repo>` dari `node .claude/hooks/harness.mjs git-auth repo <svc>`. Untuk host non-GitHub (G-06), tulis `path:baris` tanpa tautan.
  - Buang awalan path yang sama dari label semua titik agar mudah dipindai. Pertahankan path lengkap pada permalink.
  - Gunakan kalimat objektif dan jelas. Hindari "berhasil", "dengan baik", dan narasi proses. Maksimal 8 titik. Jika lebih, gabungkan perubahan terkait per berkas. Ikuti G-07 untuk atribusi.

  Contoh dengan data sintetis:

  ```markdown
  ## Ringkasan
  Check-in gagal di production karena tabel `user_motorcycle` punya trigger SQL Server. Query tulis perlu mengikuti cara pengembalian hasil yang didukung tabel bertrigger.

  ## Titik perubahan
  - [`mssql/user_motorcycle_kpb_repository.go:102-115`](https://github.com/contoh-organisasi/contoh-service/blob/0123456789abcdef0123456789abcdef01234567/services/booking_service/internal/repository/mssql/user_motorcycle_kpb_repository.go#L102-L115): UPDATE menghindari `OUTPUT` pada tabel bertrigger dan membaca `RowsAffected` untuk mendeteksi bila tak ada baris yang berubah.
  - [`mssql/user_motorcycle_kpb_repository.go:129-140`](https://github.com/contoh-organisasi/contoh-service/blob/0123456789abcdef0123456789abcdef01234567/services/booking_service/internal/repository/mssql/user_motorcycle_kpb_repository.go#L129-L140): INSERT menyimpan id lewat `OUTPUT INTO @ids`, lalu memakai `SET NOCOUNT ON` agar hasil pertama dari `SELECT` berisi id.
  - `mssql/user_motorcycle_trigger_safe_test.go` (baru): tes penerimaan INSERT dan UPDATE pada tabel bertrigger.

  ## Verifikasi
  - `go test ./internal/repository/mssql/...` → PASS
  ```
