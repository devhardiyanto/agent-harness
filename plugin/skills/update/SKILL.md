---
name: update
description: Memperbarui harness di root project ke versi terbaru dari main. Dipicu "/harness:update" atau permintaan update harness. Opsi all (semua project terdaftar) dan rollback (revert update terakhir).
argument-hint: "[all|rollback]"
disable-model-invocation: true
---
# /harness:update

1. Jalankan tepat satu perintah:
   - biasa: `node .claude/hooks/harness.mjs update`
   - semua project: `node .claude/hooks/harness.mjs update --all`
   - batalkan update terakhir: `node .claude/hooks/harness.mjs update --rollback`
2. Update memakai `root_branch`, menyinkronkan bila ada origin, memperbarui berkas harness, memverifikasi commit dan menjalankan `doctor` sebelum push yang diizinkan. Rollback hanya membatalkan update terakhir yang masih aktif secara lokal.
   Opsi CLI `--no-pull` melewati pull installer saja. Root tetap disinkronkan dengan origin saat update nyata.
3. Jangan commit, push, atau merge sendiri. Gagal → laporkan root, tahap, commit lokal bila ada dan saran pemulihan dari CLI. Jangan ulangi otomatis. Untuk `--all`, laporkan juga root yang berhasil.

Balasan: versi sebelum → sesudah · hasil doctor · di-push atau tidak.
