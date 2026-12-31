# Lingkungan demo SoalKu yang terisolasi

## Tujuan dan batasan
Akun penilai tidak boleh dibuat pada backend production: peran guru dapat membaca antrean review global dan dapat mengubah soal yang ditinjau. Demo memakai instance Spring Boot, database, signing key/issuer JWT, penyimpanan materi, dan deployment frontend tersendiri. Tidak ada salinan data siswa, guru, hasil CBT, bank privat, ataupun dataset production.

Snapshot dummy orisinal berada pada `frontend/public/demo-questions.json`. AI berbayar dan reset email dinonaktifkan pada lingkungan demo sampai ada kredensial khusus dan batas kuota yang aman. Jangan memakai service-role key, JWT secret, database password, atau token dari production. Demo adalah data sandbox; jangan memasukkan informasi pribadi. Akun bersama dapat mengubah data sandbox, sehingga jangan memakai akun bersama untuk data nyata.

## Rehearsal lokal
Dari root repo, pastikan Docker Desktop/Compose aktif dan Node tersedia, kemudian jalankan:

```bash
bash scripts/demo/run-local.sh
```

Skrip membuat key acak lokal pada `scripts/demo/.env.local` (diabaikan Git), membangun stack `soalku-demo-local`, dan menjalankan seed serta smoke test via jaringan internal container. Database dan backend tidak memiliki port publik; hanya UI `http://127.0.0.1:15173/` yang terekspos ke host. Database tidak berbagi volume dengan aplikasi lain dan backend tidak diberi akses jaringan eksternal. Akun lokal: Guru SMP `guru.demo@example.test` / `SoalKuDemoGuruLocal26!`; Siswa SMP `siswa.demo@example.test` / `SoalKuDemoSiswaLocal26!`. Akun ini hanya untuk instalasi lokal dan berbeda dengan akun demo online SMA pada README utama. Seed dibuat untuk database kosong: jika demo sudah berubah, tes antrean kosong atau login dapat gagal tanpa menimpa akun/data.

Untuk menghentikan stack **tanpa menghapus data**:

```bash
docker compose --project-name soalku-demo-local --env-file scripts/demo/.env.local -f scripts/demo/compose.yaml stop
```

Jangan menjalankan perintah penghapusan volume produksi. Jika secret lokal hilang, jangan buat ulang secret DB dengan asumsi volume lama masih bisa dipakai; pulihkan konfigurasi lokal yang sesuai atau buat instance demo baru setelah menyetujui kehilangan data dummy.

## Opsi aktivasi online terisolasi (pengembangan lanjutan)
1. Buat proyek PostgreSQL/Supabase baru yang khusus demo, tanpa menyalin database production. Pastikan kuota/biaya disetujui. Gunakan database kosong agar Flyway menerapkan V1–V16. Jika memakai Supabase Storage, buat bucket dan key khusus demo; jangan gunakan bucket production. Untuk rehearsal lokal gunakan Storage lokal.
2. Deploy backend **terpisah** dari backend produksi dari source yang sudah ditinjau dan di-push oleh pengguna. Set DB_URL/DB_USERNAME/DB_PASSWORD khusus demo, JWT_SECRET unik (minimal 32 byte acak) dan JWT_ISSUER=soalku-demo-online, serta konfigurasi storage yang hanya merujuk lingkungan demo. Nonaktifkan password reset email dan Gemini sampai key khusus demo siap.
3. Buat deployment Vercel yang terpisah (nama dan domain berbeda). Atur VITE_API_BASE_URL ke backend demo (bukan production) dan VITE_DATASET_JSON_URL=/demo-questions.json. Pastikan gateway tidak mengarah ke backend production. Jangan menduplikasi production environment variables atau menggunakan workflow sinkronisasi dataset production untuk demo.
4. Setelah backend sehat, verifikasi secara independen konfigurasi koneksi database, storage, issuer dan signing key di dashboard masing-masing, lalu buat dua akun dummy di URL demo. Tidak ada registrasi demo ke URL production.
5. Uji login guru dan siswa, JWT issuer demo, role siswa tidak dapat mengakses endpoint review guru, antrean review kosong sebelum seed, bank privat kosong, kode bimbingan/ujian dummy, serta snapshot asli demo. Pastikan token demo tidak diterima di production (uji read-only menggunakan token dummy), dan token production tidak disalin ke demo. Periksa bahwa frontend tidak mengambil URL production dalam network request. Jangan menguji dengan data asli.
6. Sebelum mempublikasikan akun demo, uji dari sesi browser tanpa login hosting. Pastikan akses HTTPS publik, alur login, jadwal CBT, rilis kunci dan akses data yang benar. Gunakan akun evaluator yang dibuat dalam sandbox atau akun bersama dummy yang dapat dipulihkan oleh operator. Akun bersama berisiko diubah pengunjung; verifikasi ketersediaan berkala, cadangan akun dummy dan reset terkontrol bila diperlukan.
7. Setelah verifikasi berhasil, perbarui URL demo dan kredensial **khusus demo** pada README utama, bukan kredensial asli. Pengguna sendiri yang commit dan push README.

## Status
Stack ini adalah opsi rehearsal terisolasi untuk development, bukan deployment demo online yang digunakan dewan juri. Demo online saat ini menggunakan akun SMA pada aplikasi utama, sebagaimana dijelaskan pada README utama.
