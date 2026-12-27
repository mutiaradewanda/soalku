# Sesi autentikasi V13 — CBT berkelanjutan

Ruang lingkup: mempertahankan autentikasi ketika access token kedaluwarsa selama CBT, tanpa memperpanjang jadwal ujian, mengubah kebijakan kunci jawaban, atau menambah kesempatan ujian. Perubahan anti-cheat dan fitur lainnya di luar lingkup.

## Kontrak

- Login menghasilkan access JWT seperti sebelumnya, dengan tambahan `sid` unik per login. Refresh secret acak disimpan sebagai cookie `soalku_refresh` dengan `Secure`, `HttpOnly`, `SameSite=Strict`, dan `Path=/api/auth`; PostgreSQL hanya menyimpan digest SHA-256.
- `POST /api/auth/refresh` memperbarui JWT dengan identitas sesi yang sama. `POST /api/auth/logout` mencabut sesi dan menghapus cookie. Keduanya memerlukan `X-Requested-With: SoalKu` dan `X-SoalKu-Session` yang sesuai dengan cookie; cookie tetap merupakan kredensial sebenarnya. Respons autentikasi tidak di-cache.
- Sesi mempunyai masa idle 12 jam dan batas absolut 24 jam. Secret diganti secara atomik, dengan toleransi retry 90 detik untuk respons yang hilang dan permintaan konkuren. Selama jendela itu, klien memperoleh successor yang sama; secret lama ditolak setelahnya. Token lama tidak dipakai untuk menerbitkan sesi baru. Logout dan perubahan versi akun menghentikan akses.
- Browser menggunakan gateway same-origin Vercel (Vite proxy di development), bukan URL backend lintas origin. Refresh dimulai sebelum JWT habis atau setelah 401, dengan paling banyak satu retry permintaan. Gangguan jaringan sementara tidak menghapus draf. Web Locks mengurutkan pergantian cookie antar tab pada browser yang mendukungnya; fallback hanya mengurutkan permintaan per tab.
- Identitas sinkronisasi mengikuti `sid`, bukan string JWT. Sesi CBT, deadline server, jawaban, dan aturan ujian privat tetap mengikuti server. JWT lama tanpa `sid` masih berlaku hingga TTL sebelumnya; pengguna harus login ulang satu kali untuk memperoleh sesi V13.

## Verifikasi dan rilis

1. Jalankan unit test Java dan frontend serta build frontend. Test DB terisolasi: `SessionMigrationIT`, `AuthIT`, `TimedCbtIT` melalui profil `postgres-it` dengan URL PostgreSQL lokal berakhiran `_test`. Uji CBT 120 menit menggunakan clock/expiry simulasi, bukan mengubah durasi ujian produksi.
2. Verifikasi migrasi V12→V13, rotasi, logout, versi akun, draf, deadline tetap, kunci rahasia, dan satu percobaan ujian. V13 hanya menambah tabel sesi; tidak memigrasi data jawaban atau pengguna. Rollback U13 menolak penghapusan saat sesi aktif masih ada.
3. Setelah pengujian database lulus dan pengguna meng-commit sendiri, jalankan migrasi Flyway V13 di Supabase pada schema SoalKu yang benar sesuai prosedur proyek. Backend V13 harus tersedia dan mengakses tabel baru sebelum frontend V13 dipublikasikan di Vercel. Jangan mengaktifkan frontend baru dengan kontrak backend lama.
4. Verifikasi production melalui akun testing: login siswa/guru, refresh, logout, pergantian akun, pemulihan jawaban, dan CBT panjang. Jangan klaim selesai end-to-end sebelum pengujian database dan production berhasil. Jika rollback diperlukan, hentikan lalu lintas terlebih dahulu dan selesaikan sesi aktif secara eksplisit; migrasi U13 mempertahankan tabel pengguna dan CBT.

Tidak ada commit, push, migrasi Supabase production, atau deploy yang dilakukan otomatis dalam pekerjaan lokal ini.
