# agent-harness

Kode harness mengikuti aturan yang ia pasang ke project lain. Berkas ini hanya untuk repo ini dan tidak ikut terpasang.

@kernel/.claude/rules/minimalis.md

- Test: `node --test` dan `node scripts/check-repo.mjs`. Bug diperbaiki bersama test yang gagal sebelum perbaikan.
- Guard memakai daftar yang boleh, bukan daftar yang dilarang, bila cakupannya bisa disebutkan.
- Sebelum commit, baca ulang diff: apa yang bisa dihapus, dan function baru mana yang belum punya satu kalimat tujuan?
- Rilis: `node scripts/bump.mjs X.Y.Z` dan bagian versi di `CHANGELOG.md`. PR di-merge dengan merge commit.
- Repo ini publik. Jangan menulis nama orang, project, atau alamat internal.
