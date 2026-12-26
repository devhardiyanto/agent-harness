# Agent QA

`soren-qa` menjalankan hasil kerja spesialis sebelum `lucia-rv` menilai kodenya. Aturannya T-14 di `.claude/rules/orkestrator.md`.

```text
nikola-be ─→ kode + docs/api/<svc>/ (Bruno) ──┐
hana-fe ───→ kode + panduan QA + acuan-ui/ ───┴─→ soren-qa ─→ lucia-rv ─→ push/PR
    ↑                                               │
    └──────────── FAIL (sebab tak jelas → iris-au) ─┘
```

Orkestrator menjalankan alur ini tanpa diminta, dalam satu sesi. FAIL diperbaiki dan diuji ulang, maksimal dua putaran. Ia berhenti dan bertanya untuk celah keamanan, keputusan desain, dan production.

## Menguji URL apa pun

Tulis alamatnya di chat. Tidak perlu mengubah config.

```text
Minta soren-qa cek https://contoh.com, desktop dan ponsel.
```

| | lokal | URL yang kamu sebut |
|---|---|---|
| buka halaman, scroll, ukuran ponsel, screenshot | ya | ya |
| galat console, permintaan gagal, tautan rusak | ya | ya |
| permintaan API baca (GET) | ya | ya |
| isi dan kirim form di browser | bila `write: true` | tidak |
| permintaan API yang mengubah (POST, PUT, PATCH, DELETE) | bila `write: true` | tidak |

Untuk mengizinkan uji tulis di alamat luar, misalnya staging, daftarkan alamat itu di `qa.services` dengan `write: true`.

- Hanya pesan yang kamu ketik sendiri yang membuka alamat, termasuk `www`-nya. Subdomain lain harus disebut. URL di dalam tempelan lebih dari 300 karakter, laporan agent, atau isi halaman tidak dihitung.
- Izin berlaku selama sesi itu.
- Guard tidak tahu apakah sebuah tombol mengubah data. Klik dibatasi lewat instruksi agent. Untuk production, pakai profil Chrome yang tidak login sebagai admin.
- Uji hanya situs milikmu atau yang pemiliknya mengizinkan.

## Uji berlogin dengan token

Simpan token tiap user uji di `~/.secrets/`, satu berkas satu baris, lalu daftarkan **nama berkasnya**. Cara login service itu tidak berpengaruh: email, nomor telepon, atau OTP.

```json
{
  "qa": {
    "services": {
      "api": {
        "url": "https://staging.contoh.com",
        "tokens": { "user-a": "contoh_stg_user_a", "user-b": "contoh/user_b" }
      }
    }
  }
}
```

```text
Minta soren-qa menguji <endpoint> di api sebagai user-a dan user-b, dan tanpa login.
```

- Isi berkas: token saja, `Bearer <token>`, atau `nama=nilai` untuk cookie sesi. Baris header utuh (`Authorization: ...`) ditolak. Tanpa spasi, yang dikenali hanya nama yang lazim untuk credential, jadi token berawalan `key:` atau `session:` ikut ditolak.
- Hanya token di daftar ini yang dikirim ke service itu. Service tanpa `tokens` masih menerima `{{rahasia:<nama berkas>}}` apa pun, jadi isi daftarnya supaya token tidak salah alamat.
- `harness.mjs qa` menampilkan nama user dan berkasnya, dan memberi tahu bila berkasnya belum ada. Isinya tidak pernah ditampilkan.
- Cookie sesi dipisah per alamat (termasuk port) dan per user. Sesi yang dipakai bersama dua service harus dikirim lewat header `Cookie`. Login lewat isi permintaan (`json`, `form`, `teks`) tidak dikenali sebagai user, jadi login dua user perlu berkas permintaan terpisah. Permintaan dengan header `Cookie` sendiri, termasuk yang kosong, tidak mengubah sesi tersimpan.
- Token hanya untuk uji API. Untuk UI, login sendiri di browser, lalu agent memakai sesi itu.

## Persiapan service lokal

Tambahkan alamat lokal tiap service yang ingin diuji di `harness.config.json`. Untuk layout `single`, pakai nama `root`.

```json
{
  "qa": {
    "services": {
      "api": { "url": "http://localhost:8000", "write": true, "start": "npm --prefix source-code/api run dev" },
      "web": {
        "url": "http://localhost:5173",
        "write": true,
        "start": "npm --prefix source-code/web run dev",
        "accounts": ["e2e-staff@contoh.test"],
        "login_ref": "docs/qa-akun-uji.txt"
      }
    }
  }
}
```

`write` mengizinkan POST, PUT, PATCH dan DELETE. Isi `true` hanya setelah memastikan **database yang dipakai server itu lokal**. API di localhost bisa tersambung ke database staging atau production. Tanpa `write`, hanya permintaan baca yang diuji. Untuk form di browser, isi `write` pada alamat halamannya, dan pastikan database di belakang API-nya juga lokal.

Tiga isian berikut opsional dan hanya diterima untuk alamat lokal.

| isian | guna |
|---|---|
| `start` | perintah menyalakan service, dijalankan dari root project |
| `accounts` | hanya untuk menguji form login: akun uji sintetis yang boleh dipakai. Jangan isi akun asli |
| `login_ref` | berkas yang memuat kata sandi akun uji. Untuk uji API, isinya tepat satu baris. `.env` dan `.secrets` ditolak |

`start` dijalankan apa adanya di komputermu. Periksa isinya sebelum memakai config dari orang lain.

```sh
node .claude/hooks/harness.mjs qa
node .claude/hooks/harness.mjs qa start
node .claude/hooks/harness.mjs qa stop
```

Bila dua sesi bekerja di root yang sama, server yang dinyalakan satu sesi tidak bisa dimatikan sesi lain. Untuk Chrome, sesi menandainya dengan `qa pakai chrome "<keperluan>"` dan melepasnya dengan `qa lepas chrome`. Tanda Chrome habis setelah dua jam, tanda server berlaku selama servernya hidup. Bila sesi pemiliknya sudah kamu tutup, minta agent menjalankan `qa lepas <nama> --paksa`. Tanda ini hanya berlaku antar sesi Claude: terminalmu tidak dihalangi, dan server yang kamu nyalakan dari terminal lewat `qa start` tidak ditandai.

`qa stop` hanya mematikan server yang dinyalakan `qa start`. Server yang kamu nyalakan sendiri dibiarkan. Log ada di `.claude/state/qa-<svc>.log`.

Untuk UI, pasang ekstensi [Claude in Chrome](https://code.claude.com/docs/en/chrome) dan buka sesi dengan `claude --chrome`. Tanpa akun uji, login ke aplikasi lokal sekali di browser itu. Simpan gambar atau mockup yang disepakati di `docs/topics/<topik>/acuan-ui/`.

Cara menguji yang terbukti disimpan di `docs/knowledge/<svc>/qa.md`, sehingga pengujian berikutnya tidak mulai dari nol.

## Batas

- Guard menolak permintaan API dan halaman yang menuju alamat selain lokal, terdaftar, atau disebut user. Guard bukan sandbox. Klik tautan ke situs lain dibatasi lewat instruksi agent.
- Shell `soren-qa` hanya menerima `harness.mjs qa` dan `harness.mjs qa kirim <berkas>`. Guard memeriksa tiap alamat di berkas itu sebelum dikirim, lalu memberi izin sekali pakai untuk isi berkas tersebut.
- Permintaan serentak dihitung sebagai uji tulis.
- Skrip halaman hanya punya dua bentuk tetap untuk mengukur: fakta halaman dan daftar elemen (`qa-script.mjs`). Isi input tidak bisa dibaca lewat skrip. Klik, form, dan permintaan punya tool sendiri.
- Rahasia di bukti disamarkan dari nilai yang dipakai dan nama field. Token baru di jawaban yang bukan JSON tidak dikenali.
- Permintaan baca ke path yang sama lebih dari 5 kali dihitung sebagai uji tulis.
- Menyebut sebuah host membuka semua port dan protokolnya, juga dalam kalimat larangan.
- Domain dengan huruf non-ASCII harus disebut dalam bentuk punycode (`xn--...`).
- Tab yang pernah membuka alamat luar tetap hanya-lihat. Untuk uji lokal, agent membuka tab baru.
- Token dibaca dari `~/.secrets` (S-07). Kata sandi hanya diketik untuk akun uji di alamat lokal.
- `soren-qa` tidak menyalakan service dan tidak mengubah kode. Orkestrator yang menjalankan `qa start`.
- Koleksi Bruno menjadi bahan permintaan `soren-qa`. Bruno dapat membuka folder yang sama untuk uji manual.

## Uji lapangan yang masih perlu dijalankan

1. Backend: pilih satu endpoint yang berubah di service dengan database lokal. Pastikan koleksi dibuat, ada kasus gagal, dan tabel hasil cocok dengan pemanggilan manual.
2. Tanamkan satu bug di branch uji. `soren-qa` harus menemukannya tanpa diberi tahu.
3. Matikan service. Hasilnya harus `BELUM DIUJI` dan `VERDICT: incomplete`.
4. UI: buka sesi dengan `claude --chrome`. Pastikan agent latar bisa memakai browser, mengubah ukuran jendela, dan menyimpan screenshot.
5. Sebut satu URL luar di chat dan minta agent mengeceknya. Halaman harus terbuka, pengisian form harus ditolak, dan alamat yang tidak disebut harus ditolak.
6. Jalankan `qa start`, lalu `qa stop`. Pastikan proses server benar-benar berhenti, terutama di Windows.
7. Catat waktu, token, dan jumlah temuan yang benar di Growth (`review soren`).
