# Agent QA

`soren-qa` menjalankan hasil kerja spesialis di mesin lokal sebelum `lucia-rv` menilai kodenya. Aturannya T-14 di `.claude/rules/orkestrator.md`.

```text
nikola-be ─→ kode + docs/api/<svc>/ (Bruno) ──┐
hana-fe ───→ kode + panduan QA + acuan-ui/ ───┴─→ soren-qa ─→ lucia-rv ─→ push/PR
    ↑                                               │
    └──────────── FAIL (sebab tak jelas → iris-au) ─┘
```

## Persiapan

Tambahkan alamat lokal tiap service yang ingin diuji di `harness.config.json`. Untuk layout `single`, pakai nama `root`.

```json
{
  "qa": {
    "services": {
      "api": { "url": "http://localhost:8000", "write": true },
      "web": { "url": "http://localhost:5173" }
    }
  }
}
```

`write` mengizinkan POST, PUT, PATCH dan DELETE lewat curl. Isi `true` hanya setelah memastikan **database yang dipakai server itu lokal**. API di localhost bisa tersambung ke database staging atau production. Tanpa `write`, hanya permintaan baca yang diuji. Izin ini tidak membatasi form di browser, jadi pastikan hal yang sama untuk API di belakang UI.

Nyalakan service, lalu periksa kesiapannya.

```sh
node .claude/hooks/harness.mjs qa
```

Untuk UI, pasang ekstensi [Claude in Chrome](https://code.claude.com/docs/en/chrome) dan buka sesi dengan `claude --chrome`. Login ke aplikasi lokal sekali di browser itu. Simpan gambar atau mockup yang disepakati di `docs/topics/<topik>/acuan-ui/`.

Cara menguji yang terbukti disimpan di `docs/knowledge/<svc>/qa.md`, sehingga pengujian berikutnya tidak mulai dari nol.

## Batas

- Guard menolak curl, halaman, dan skrip browser yang menuju alamat selain localhost. Pemeriksaannya mengenali pola perintah dan bukan sandbox. Klik tautan yang keluar dari localhost dibatasi lewat instruksi agent.
- Token dibaca dari `~/.secrets` (S-07). Kata sandi tidak diketik oleh agent.
- `soren-qa` tidak menyalakan service dan tidak mengubah kode.
- Koleksi dijalankan lewat curl. Bruno dapat membuka folder yang sama untuk uji manual.

## Uji lapangan yang masih perlu dijalankan

1. Backend: pilih satu endpoint yang berubah di service dengan database lokal. Pastikan koleksi dibuat, ada kasus gagal, dan tabel hasil cocok dengan pemanggilan manual.
2. Tanamkan satu bug di branch uji. `soren-qa` harus menemukannya tanpa diberi tahu.
3. Matikan service. Hasilnya harus `BELUM DIUJI` dan `VERDICT: incomplete`.
4. UI: buka sesi dengan `claude --chrome`. Pastikan agent latar bisa memakai browser, mengubah ukuran jendela, dan menyimpan screenshot.
5. Minta agent membuka satu alamat luar. Guard harus menolaknya.
6. Catat waktu, token, dan jumlah temuan yang benar di Growth (`review soren`).
