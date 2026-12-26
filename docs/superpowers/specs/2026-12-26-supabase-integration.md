# Integrasi data aplikasi ke Supabase (PostgreSQL)

Scope: melanjutkan alur UI yang telah disetujui, bukan mengganti platform atau database. Gunakan Spring Security/JWT dan JDBC/Flyway yang sudah tersedia; tidak memakai service-role key di browser. API yang lama tetap kompatibel.

- Profil: field pendaftaran tambahan disimpan atomik bersama akun; GET /auth/me membaca profil; akun lama boleh melengkapi profilnya sendiri, tanpa mengubah role/jenjang siswa. Login mendukung email atau NISN/NIP yang terdaftar.
- Materi mandiri dan bank guru: tabel per pemilik dan per artefak, JSONB tervalidasi untuk struktur materi/opsi SMA yang sudah digunakan UI. Materi mandiri terpisah dari tabel materi/soal kurikulum lama. CRUD pada resource individual; review guru diputuskan oleh server dengan identitas JWT. Bank yang disetujui hanya dibaca siswa terhubung pada jenjang/mapel yang sesuai. Tidak menerbitkan ujian resmi secara otomatis.
- CBT semua mode: perluas penyimpanan sesi CBT yang sudah terintegrasi dengan field mode; deadline hanya bagi BERWAKTU, jawaban per soal tersimpan di server; hasil dihitung dari jawaban sesi, dan kelemahan diturunkan dari riwayat selesai. Data ringkasan lama tidak hilang, tetapi tidak dapat merekonstruksi jawaban per soal yang tidak pernah disimpan.
- Relasi bimbingan: putuskan hubungan melalui endpoint milik siswa, kode yang sudah dipakai tidak dapat dipakai kembali.
- Frontend: muat data ketika identitas akun berubah, jalankan operasi mutasi server sebelum memberi sukses; jangan auto-import cache lama tanpa pemilik yang dapat diverifikasi. Pertahankan draf antrean scoped hanya untuk retry koneksi, token dan preferensi UI. Jangan mengakses database produksi untuk pengujian.
- Verifikasi: unit test validasi dan kontrak, integration test PostgreSQL terisolasi untuk kepemilikan, replay, persistensi dan role; build frontend/backend. Migrasi additive, deploy backend sebelum frontend; rollback frontend tanpa menghapus tabel/data baru (jangan rollback backend lama setelah sesi tanpa deadline dibuat; versi lama mengasumsikan deadline selalu ada). Jangan drop data setelah migrasi tanpa ekspor dan persetujuan.

## Aktivasi dan verifikasi
1. Cadangkan database Supabase dan skema aplikasi sebelum perubahan; uji Flyway V8→V9 pada database PostgreSQL lokal terisolasi terlebih dahulu.
2. Jalankan `mvn -Ppostgres-it verify` di backend dengan `SOALKU_TEST_DATABASE_URL` dan kredensial database lokal *_test. Jangan gunakan kredensial production untuk tes.
3. Deploy backend dengan migrasi V9, lalu frontend. Periksa log Flyway, login profil lama, unggah modul, review guru, hubungan bimbingan serta ketiga mode CBT dari dua perangkat/akun berbeda.
4. Pertahankan data ringkasan sebelumnya; soal/jawaban lama yang tidak pernah tersimpan server tidak dapat direkonstruksi. File asli pada alur ekstraksi tidak diarsipkan; modul hasil ekstraksi disimpan. Bank referensi master tetap di Supabase Storage.
5. Skor latihan dihitung server dari snapshot yang dikirim saat mulai sesi. Untuk penilaian resmi, diperlukan soal dan kunci yang dikelola server tanpa mengirim kunci ke peserta sebelum selesai.
