---
paths:
  - "docs/knowledge/**"
  - "docs/_map.md"
---
# Menulis pengetahuan

- K-01. Sumber = baseline dari `harness.mjs knowledge <svc>`, bukan branch fitur yang sedang di-checkout. Frontmatter: `service`, `source_commit`, `updated`.
- K-02. Fakta dari kode ditulis dengan `path:baris`. Dugaan diberi `?`. Yang tidak ditemukan: `UNKNOWN`. Tidak mengarang.
- K-03. `summary.md` ≤ 80 baris: tujuan, stack, entry point, perintah build/test/lint, env var (nama saja), tabel data, endpoint, ketergantungan antar-service.
- K-04. `patterns.md` ≤ 150 baris: pola yang dipakai ulang + 1–2 contoh nyata (path), bukan salinan kode.
- K-05. `summary.md` menyebut jenis dan versi database production, beserta sumbernya (`path:baris` atau keterangan user). Belum terbukti → `UNKNOWN`.
- K-06. `qa.md` ≤ 60 baris, opsional: cara menyalakan service di lokal, tanda siap, peran akun uji (tanpa kata sandi), data awal, database lokal yang dipakai, dan jebakan. Diisi dari pengujian yang benar-benar dijalankan, bukan dari membaca kode.
