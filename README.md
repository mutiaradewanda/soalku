# SoalKu — Adaptive AI Learning Platform

<p align="center">
  <img src="frontend/public/mascot/dragon-head-logo.png" alt="Maskot SoalKu" width="110">
</p>

**Platform pembelajaran adaptif yang menghubungkan latihan siswa, pengelolaan materi guru, dan bantuan AI dalam satu aplikasi.**

[Website SoalKu](https://soalku26.vercel.app/) · [Repositori GitHub](https://github.com/mutiaradewanda/soalku) · [Video demo](SoalKu_Video_Demo.mp4) · [Instalasi](#6-getting-started) · [Akun demo](#8-demo-credentials)

SoalKu membantu siswa SD, SMP, dan SMA berlatih berdasarkan jenjang, mata pelajaran, serta topik yang perlu diperbaiki. Guru dapat mengelola soal, bimbingan, dan evaluasi siswa. Gemini AI membantu mengolah materi menjadi ringkasan dan soal, dengan kontrol guru terhadap kualitas materi serta soal yang digunakan.

Dikembangkan dengan tujuan mendukung proses pembelajaran yang berkelanjutan, terukur, dan mudah diakses melalui browser.

**Tim pengembang:** Golekono dewe — Politeknik Elektronika Negeri Surabaya (PENS).

- Raffi Azzaky Ramadhani — ketua tim
- Muhammad Rizqi Firdaus
- Mutiara Dewanda Prisvilla
- Mochammad Zacki Ibrahim

## 2. Key Features

| Pengguna | Fitur utama |
| --- | --- |
| Siswa | Registrasi berdasarkan jenjang, dashboard pembelajaran, latihan acak, CBT berwaktu, latihan fokus kelemahan, riwayat dan evaluasi hasil. |
| Guru | Pendaftaran dan login, kode undangan bimbingan, pengelolaan hubungan guru–siswa, catatan bimbingan, bank soal privat, penjadwalan ujian, pemantauan hasil, dan ekspor evaluasi. |
| Siswa dan guru | Pengolahan materi PDF/DOCX, pembuatan ringkasan dan soal menggunakan Gemini, peninjauan hasil AI, serta pengaturan profil dan foto profil. |
| Sistem | REST API, autentikasi JWT dan refresh session, penyimpanan data PostgreSQL, Storage untuk berkas materi, serta dukungan Progressive Web App (PWA). |

### Cara kerja pembelajaran

~~~mermaid
flowchart LR
    A["Materi / bank soal"] --> B["Ekstraksi dan bantuan AI"]
    B --> C["Peninjauan dan kurasi"]
    C --> D["Latihan / ujian CBT"]
    A --> D
    D --> E["Evaluasi hasil belajar"]
    E --> F["Latihan fokus kelemahan dan bimbingan"]
    F --> D
~~~

- Soal hasil AI tidak dianggap benar hanya karena berhasil dihasilkan. Kurasi akademis diperlukan sebelum soal dipublikasikan ke bank soal terverifikasi.
- Guru dapat mendaftar langsung melalui alur registrasi pada antarmuka web. Kode undangan guru–siswa berlaku tujuh hari dan hanya dapat digunakan satu siswa; kode ini berbeda dari pendaftaran akun guru.
- Ujian privat dikelola oleh guru pemiliknya. Siswa mendapat satu kesempatan per ujian, dengan kunci jawaban dirahasiakan sampai guru merilisnya.
- Sesi CBT, draf jawaban, tenggat, relasi bimbingan, dan hasil belajar disimpan melalui backend. Akses data mengikuti autentikasi dan aturan kepemilikan.

**Status pengembangan:** alur inti pembelajaran dan integrasi data telah diimplementasikan dalam kode. Kemampuan AI saat ini menggunakan pipeline pengolahan dan generasi berbantuan Gemini; pengembangan Agentic AI yang lebih otonom dan terukur merupakan arah pengembangan berikutnya, bukan klaim fitur yang sudah selesai. Aktivasi reset password email, validasi penuh dataset, dan sinkronisasi Drive terjadwal bergantung pada konfigurasi serta verifikasi terkait.

## 3. Tech Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 3, React Router, Lucide, Three.js, PWA |
| Backend | Java 21, Spring Boot 3.5.16, Maven multi-module, Spring Data JPA, REST API |
| Basis data | PostgreSQL 16 untuk pengembangan dan CI, Supabase PostgreSQL untuk production, migrasi Flyway |
| Penyimpanan | Supabase Storage untuk materi PDF/DOCX pada mode cloud, penyimpanan lokal untuk development |
| AI dan dokumen | Google Gemini API, Apache PDFBox, Apache POI, PDF.js, Mammoth |
| Otomasi dan hosting | GitHub Actions, Vercel (frontend dan gateway API), layanan backend Spring Boot pada Render |
| Layanan pendukung | Resend untuk pemulihan password melalui email (opsional), Google Drive API untuk sinkronisasi dataset (opsional) |

### Arsitektur sistem

~~~mermaid
flowchart TD
    Browser["Browser / PWA siswa dan guru"] --> Web["React + Vite / Vercel"]
    Web --> Gateway["Gateway API /api"]
    Gateway --> Backend["Spring Boot REST API / Render"]
    Backend --> DB["Supabase PostgreSQL"]
    Backend --> Storage["Supabase Storage privat"]
    Web -->|"URL upload bertanda tangan"| Storage
    Backend --> AI["Gemini API"]
    Backend --> Mail["Resend (opsional)"]
    Drive["Google Drive (opsional)"] --> Sync["Pipeline dataset / validasi"]
    Sync --> DB
~~~

Diagram menggambarkan arsitektur yang didukung kode dan layanan eksternal yang dirancang untuk proyek ini; tidak menyatakan semua layanan opsional sedang aktif.

### Struktur repositori

~~~text
soalku/
├── backend/
│   ├── core/           # Model domain dan logika pembelajaran
│   ├── extraction/     # Ekstraksi dokumen dan integrasi Gemini
│   ├── persistence/    # JPA, PostgreSQL, migrasi Flyway
│   ├── web-api/        # REST API, autentikasi, layanan aplikasi
│   └── scripts/        # Helper environment dan pengujian
├── frontend/           # Web React, PWA, dan gateway deployment Vercel
├── scripts/dataset/    # Impor, validasi, dan sinkronisasi bank soal
├── .github/workflows/  # CI dan otomasi dataset
├── docs/               # Dokumentasi proyek
├── run-dev.mjs         # Launcher development lintas OS
└── README.md
~~~

## 4. System Prerequisites

| Kebutuhan | Versi / catatan |
| --- | --- |
| Git | Untuk mengunduh source code. |
| Java | JDK 21 (disarankan distribusi Temurin, sama dengan CI). |
| Maven | 3.6.3 atau lebih baru. |
| Node.js dan npm | Node.js 22.13.0 hingga sebelum 23, sesuai `engines` frontend; npm yang kompatibel. |
| PostgreSQL | PostgreSQL 16 untuk mengikuti lingkungan integration test; dapat menggunakan Docker. |
| Browser | Chrome, Edge, Firefox, atau Safari versi modern. |
| Gemini API key | Opsional; diperlukan untuk mencoba fitur generasi AI secara langsung. |
| Python | Opsional, khusus pipeline dataset di `scripts/dataset/`. |

Pastikan perintah `java -version`, `mvn -version`, `node -v`, dan `npm -v` dapat dijalankan, serta PostgreSQL tersedia. Docker hanya diperlukan bila memilih database lokal berbasis container.

## 5. Environment Variables

Gunakan [backend/.env.example](backend/.env.example) sebagai template. Simpan nilai rahasia pada environment backend atau secret manager deployment; jangan masukkan password database, JWT secret, key Supabase, Gemini, atau Resend ke GitHub maupun variabel `VITE_*`.

### Backend

| Variabel | Fungsi | Default / contoh non-rahasia |
| --- | --- | --- |
| `DB_URL` | JDBC URL PostgreSQL | `jdbc:postgresql://localhost:5432/soalku` |
| `DB_USERNAME` | Pengguna database | `soalku` (lokal) |
| `DB_PASSWORD` | Password database | Wajib diisi |
| `JWT_SECRET` | Kunci tanda tangan JWT; Base64 minimal 32 byte acak | Wajib dibuat sendiri |
| `JWT_ISSUER` | Issuer JWT | `soalku` |
| `JWT_TTL` | Masa berlaku access token | `15m` |
| `PORT` | Port HTTP backend | `8080` |
| `MATERIAL_STORAGE_PROVIDER` | Mode penyimpanan materi | `LOCAL` / `SUPABASE` |
| `MATERIAL_STORAGE_ROOT` | Lokasi penyimpanan materi lokal | `./data/materials` |
| `SUPABASE_STORAGE_URL` | URL proyek Supabase | `https://<project-ref>.supabase.co` |
| `SUPABASE_STORAGE_BUCKET` | Bucket privat materi | `materi-private` |
| `SUPABASE_STORAGE_KEY` | Server-only secret untuk Storage | Wajib jika mode `SUPABASE` |
| `MATERIAL_STORAGE_MAX_OWNER_BYTES` | Kuota sumber materi tiap pemilik | `104857600` (100 MiB) |
| `MATERIAL_STORAGE_CLEANUP_DELAY_MS` | Interval pembersihan objek | `60000` |
| `GEMINI_API_KEY` | API key Gemini | Opsional untuk menjalankan aplikasi tanpa AI |
| `GEMINI_MODEL` | Model generasi | `gemini-3.1-flash-lite` |
| `GEMINI_TIMEOUT` | Timeout permintaan AI | `40s` |
| `GEMINI_QUESTIONS_PER_SECTION` | Target jumlah soal per bagian materi | `5` |
| `LATIHAN_SECONDS_PER_QUESTION` | Alokasi waktu per soal CBT | `60` |
| `PASSWORD_RESET_ENABLED` | Aktivasi reset email | `false` |
| `PASSWORD_RESET_RESEND_API_KEY` | API key Resend | Dibutuhkan jika reset email diaktifkan |
| `PASSWORD_RESET_FROM` | Pengirim dari domain terverifikasi | `SoalKu <reset@domain-terverifikasi.example>` |

Untuk Supabase PostgreSQL, contoh format JDBC session pooler:
`jdbc:postgresql://<pooler-host>:5432/postgres?sslmode=require`.

Spring Boot tidak memuat file `.env` secara otomatis; gunakan launcher atau ekspor environment sebelum menjalankan backend.

### Frontend dan workflow terpisah

| Variabel | Tempat konfigurasi | Keterangan |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Vercel | URL HTTPS backend, tanpa akhiran `/api`. |
| `SOALKU_DEV_API_URL` | Environment development | Target proxy API lokal jika memakai alamat backend non-default. |
| `VITE_DATASET_JSON_URL` | Frontend | URL snapshot dataset publik yang telah diseleksi, bila digunakan. Jangan gunakan untuk soal karantina atau bank privat. |
| `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` | Secret GitHub Actions | Kredensial service account Drive untuk sinkronisasi dataset opsional. |
| `SOALKU_DATASET_DB_URL` | Secret GitHub Actions | Koneksi database terbatas khusus pipeline dataset; bukan kredensial admin umum. |

Reset email tidak membutuhkan konfigurasi pada frontend selain backend yang sudah dapat diakses. Panduan spesifik tersedia di [Password Reset](backend/README-password-reset.md), [Material Storage](backend/README-material-storage.md), dan [Dataset Pipeline](scripts/dataset/README.md).

## 6. Getting Started

Langkah berikut menggunakan database **lokal dan data dummy**, bukan Supabase production.

### A. Unduh repositori dan siapkan database

~~~bash
git clone https://github.com/mutiaradewanda/soalku.git
cd soalku
~~~

Jika belum memiliki PostgreSQL lokal, buat container:

~~~bash
docker run -d --name soalku-postgres -e POSTGRES_DB=soalku -e POSTGRES_USER=soalku -e POSTGRES_PASSWORD=local_soalku_demo_only -p 127.0.0.1:5432:5432 -v soalku_pgdata:/var/lib/postgresql/data postgres:16-alpine
~~~

Password di atas hanya untuk database dummy lokal. Jika container sudah ada, gunakan `docker start soalku-postgres`. Jangan menjalankan container dengan nama atau port yang berbenturan dengan layanan yang sedang aktif.

### B. Siapkan environment

~~~bash
cp backend/.env.example backend/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
~~~

Pada Windows PowerShell, gunakan `Copy-Item backend/.env.example backend/.env` sebagai pengganti `cp`.

Isi konfigurasi inti dalam `backend/.env`:

~~~dotenv
DB_URL=jdbc:postgresql://localhost:5432/soalku
DB_USERNAME=soalku
DB_PASSWORD=local_soalku_demo_only
JWT_SECRET=replace-with-your-generated-base64-secret
MATERIAL_STORAGE_PROVIDER=LOCAL
GEMINI_API_KEY=
PASSWORD_RESET_ENABLED=false
~~~

Ganti nilai JWT dengan hasil generator di atas. Jika menggunakan database lokal yang berbeda, sesuaikan URL dan kredensial. Isi key Gemini secara privat hanya jika ingin mencoba fitur AI.

### C. Build dan jalankan aplikasi

Dari root repositori:

~~~bash
cd backend
mvn -B clean package -DskipTests
cd ../frontend
npm ci
cd ..
node run-dev.mjs
~~~

Launcher memuat environment, menjalankan backend dan menunggu healthcheck, kemudian membuka Vite dev server. Flyway menerapkan migrasi skema `soalku` pada database target saat backend dimulai (V1–V16 tersedia dalam repositori saat dokumentasi ini disusun). Jangan mengubah checksum atau isi migrasi yang telah diterapkan.

- **Aplikasi:** http://localhost:5173/
- **Backend healthcheck:** http://localhost:8080/actuator/health
- Hentikan server dengan `Ctrl+C`.

Untuk menjalankan secara manual, gunakan terminal terpisah. Di macOS/Linux pada folder `backend/`:

~~~bash
set -a
source .env
set +a
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
~~~

Di Windows PowerShell pada folder `backend/`:

~~~powershell
.\scripts\Import-SoalKuEnv.ps1
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
~~~

Pada terminal frontend, jalankan `npm run dev` dari folder `frontend/`.

### D. Pengujian

Workflow [SoalKu regression checks](.github/workflows/ci.yml) menjalankan pemeriksaan frontend dan backend menggunakan Node.js 22, Java 21, dan PostgreSQL 16.

Frontend (dari `frontend/`):

~~~bash
npm ci
node --experimental-strip-types --test tests/*.test.mjs
npm run build
~~~

Backend, dengan PostgreSQL testing terpisah sesuai konfigurasi CI (dari `backend/`):

~~~bash
mvn -B -Ppostgres-it clean verify
~~~

Siapkan `SOALKU_TEST_DATABASE_URL`, `SOALKU_TEST_DATABASE_USERNAME`, dan `SOALKU_TEST_DATABASE_PASSWORD` untuk database testing seperti di workflow. Kosongkan `GEMINI_API_KEY` untuk pengujian tanpa panggilan eksternal. Jangan arahkan integration test ke production.

Status eksekusi terbaru dapat diperiksa di [GitHub Actions](https://github.com/mutiaradewanda/soalku/actions).

### E. Deployment dan akses perangkat

- Frontend: build di Vercel dari folder `frontend/`, dengan `VITE_API_BASE_URL` mengarah ke backend HTTPS. Gateway meneruskan permintaan `/api/*` ke backend.
- Backend: deploy artefak Spring Boot dengan environment server, database PostgreSQL, migrasi Flyway, dan healthcheck aktif.
- Storage production: gunakan bucket privat dan ikuti [panduan konfigurasi Storage](backend/README-material-storage.md).
- PWA: buka website melalui HTTPS pada browser yang mendukung instalasi. Pada Android gunakan menu instalasi browser; pada iOS gunakan Safari → Tambahkan ke Layar Utama. Fitur login, sinkronisasi hasil, dan AI memerlukan koneksi backend.

Pastikan URL production dapat diakses sepanjang periode evaluasi produk dan setelah penyerahan, termasuk hingga 19 Januari 2027 sesuai guidebook. Ketersediaan online bergantung pada layanan hosting dan status backend.

## 7. Usage Example

Contoh: guru Matematika SMA ingin membuat ujian dan memantau perkembangan siswa kelas 10. Gunakan dua akun pada bagian [Demo Credentials](#8-demo-credentials) untuk mencoba alur ini tanpa registrasi ulang.

| Langkah | Aktor | Aktivitas |
| --- | --- | --- |
| 1 | Guru | Login melalui portal Guru. Buka dashboard dan lihat siswa demo yang sudah terhubung. |
| 2 | Guru | Buka Ujian Privat, buat soal pada bank privat. Contoh: jika f(x) = 2x² + 1, berapa f(3)? Pilihan A. 7, B. 13, C. 18, D. 19; kunci D. |
| 3 | Guru | Buat ujian baru, pilih siswa demo, lalu tentukan jadwal dan durasi. |
| 4 | Siswa | Login melalui portal Siswa SMA, buka Ujian Privat saat ujian tersedia, kerjakan dan kumpulkan jawaban. |
| 5 | Guru | Periksa hasil ujian siswa, lalu rilis kunci jawaban ketika evaluasi selesai. |
| 6 | Siswa | Lihat hasil dan pembahasan. Coba latihan acak, berwaktu atau fokus kelemahan melalui dashboard. |
| 7 | Guru | Buka Rapor Evaluasi dan pantau perkembangan siswa binaan. |

Untuk mencoba fitur undangan dari awal, guru dapat membuat kode baru dan siswa memasukkan kode tersebut. Akun demo sudah memiliki satu hubungan bimbingan aktif, sehingga pembuatan kode baru tidak diperlukan untuk mencoba ujian dan rapor.

Alternatif alur materi: unggah PDF/DOCX contoh yang tidak berisi informasi pribadi, ekstrak isi, gunakan AI untuk membantu ringkasan atau pembuatan soal apabila API key sudah tersedia, periksa hasil AI, lalu gunakan hasil yang telah ditinjau untuk belajar.

## 8. Demo Credentials

**Demo online:** [https://soalku26.vercel.app/auth](https://soalku26.vercel.app/auth).

Dua akun dummy berikut telah dibuat langsung pada aplikasi online dan telah diuji login ulang pada 31 Desember 2026. Keduanya telah terhubung melalui bimbingan wali kelas SMA kelas 10. Tidak perlu mendaftar akun terlebih dahulu.

| Data | Guru SMA | Siswa SMA |
| --- | --- | --- |
| Portal login | Guru | Siswa SMA |
| Nama | Guru Demo SoalKu SMA | Siswa Demo SoalKu SMA |
| Email | `guru.demo.sma@example.test` | `siswa.demo.sma@example.test` |
| Password demo | `SoalKuDemoGuru26!` | `SoalKuDemoSiswa26!` |
| Jenjang | SMA, wali kelas 10 dan guru Matematika | SMA, kelas 10 |

### Panduan smoke test dewan juri

1. Pilih portal **Guru** atau **Siswa SMA**, lalu masukkan email dan password sesuai tabel.
2. Pada akun guru, jelajahi dashboard, kode undangan, review bank soal, ujian privat, serta rapor siswa.
3. Pada akun siswa, jelajahi rangkuman materi, latihan CBT, ujian privat, dan evaluasi hasil belajar.
4. Ikuti [Usage Example](#7-usage-example) untuk mencoba alur guru–siswa end-to-end. Buat ujian privat baru untuk setiap pengujian agar aturan satu kesempatan per ujian tidak menghalangi penilai berikutnya.
5. Jika backend sedang memulai ulang setelah tidak aktif, tunggu hingga proses login selesai atau coba kembali beberapa saat kemudian.

Kedua akun merupakan akun demonstrasi bersama dengan akses normal sesuai role, pada database aplikasi yang sama; **bukan lingkungan terisolasi**. Perubahan data demo dapat terlihat oleh penilai berikutnya. Mohon gunakan data dan materi dummy, jangan mengubah password akun bersama, jangan mengubah data pengguna lain, serta jangan menerbitkan soal yang belum ditinjau. Alamat `example.test` adalah identitas dummy, bukan email penerima reset password.

### Demo development lokal (opsional)

Untuk tim pengembang yang membutuhkan lingkungan terpisah, tersedia [stack demo Docker lokal](scripts/demo/README.md). Kredensial lokal berbeda dari akun online; ikuti panduan tersebut. Tidak perlu menjalankan Docker untuk menggunakan demo online.

## 9. License & Acknowledgments

### License

Kode dan dokumentasi asli yang haknya dimiliki tim SoalKu dilisensikan di bawah [MIT License](LICENSE). Pemberitahuan hak cipta dan teks lisensi harus dipertahankan pada salinan kode. Lisensi ini tidak memberikan hak baru atas dataset, materi pembelajaran pihak ketiga, aset visual pihak ketiga, data pengguna, merek, maupun dependensi; masing-masing mengikuti izin dan lisensinya sendiri. [Lisensi pihak ketiga yang dibundel](.agents/skills/SUPERPOWERS-LICENSE) tetap berlaku pada komponen terkait.

### Acknowledgments dan sumber teknologi

SoalKu menggunakan komponen dan layanan pihak ketiga berikut. Lisensi masing-masing dependensi tetap berlaku.

- Frontend: [React](https://react.dev/), [React Router](https://reactrouter.com/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/), [Three.js](https://threejs.org/).
- Backend dan database: [Spring Boot](https://spring.io/projects/spring-boot), [Maven](https://maven.apache.org/), [PostgreSQL](https://www.postgresql.org/), [Flyway](https://documentation.red-gate.com/flyway).
- Pemrosesan dokumen: [Apache PDFBox](https://pdfbox.apache.org/), [Apache POI](https://poi.apache.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Mammoth](https://github.com/mwilliamson/mammoth.js).
- AI dan layanan cloud: [Gemini API](https://ai.google.dev/), [Supabase](https://supabase.com/), [Vercel](https://vercel.com/), [Render](https://render.com/), [Resend](https://resend.com/), [Google Drive API](https://developers.google.com/workspace/drive/api/guides/about-sdk), [GitHub Actions](https://github.com/features/actions).

Pengembangan proyek memanfaatkan bantuan AI untuk ide, dokumentasi, peninjauan kode, dan pemecahan masalah teknis. Tim tetap bertanggung jawab atas implementasi, pengujian, keamanan, serta verifikasi materi akademis. Sumber dataset harus memiliki izin penggunaan dan jejak sumber yang dapat ditelusuri. Soal yang belum terbukti benar tetap dikarantina, bukan dipublikasikan secara otomatis. Atribusi sumber soal, materi, dan aset visual pihak ketiga perlu dipastikan sesuai hak penggunaannya.

### Dokumentasi tambahan

- [Backend README](backend/README.md) — struktur modul dan konfigurasi backend, API, migrasi, serta pemulihan akun lama.
- [Frontend README](frontend/README.md) — dokumentasi komponen frontend, termasuk prototipe desktop JavaFX.
- [Material Storage](backend/README-material-storage.md) — penyimpanan privat berkas PDF/DOCX dan deployment.
- [Password Reset](backend/README-password-reset.md) — konfigurasi dan pengujian pemulihan password.
- [Dataset Pipeline](scripts/dataset/README.md) — pengolahan, validasi, dan sinkronisasi dataset.

---

SoalKu — dikembangkan untuk mendukung pembelajaran yang adaptif, terukur, dan berkelanjutan.
