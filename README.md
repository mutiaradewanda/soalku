<p align="center">
  <img src="frontend/public/mascot/dragon-head-logo.png" width="116" alt="Logo SoalKu">
</p>

<h1 align="center">SoalKu</h1>

<p align="center"><strong>Adaptive AI Learning Platform</strong></p>

<p align="center">
  Latihan adaptif, CBT, pengolahan materi berbantuan AI, dan evaluasi guru–siswa untuk SD, SMP, dan SMA.
</p>

<p align="center">
  <a href="https://soalku26.vercel.app/auth"><strong>Live Demo</strong></a> ·
  <a href="#8-demo-credentials"><strong>Akun Demo</strong></a> ·
  <a href="SoalKu_Video_Demo.mp4">Video Demo</a> ·
  <a href="#6-getting-started">Instalasi</a>
</p>

<p align="center">
  <a href="https://github.com/mutiaradewanda/soalku/actions/workflows/ci.yml"><img src="https://github.com/mutiaradewanda/soalku/actions/workflows/ci.yml/badge.svg" alt="Regression Checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green" alt="MIT License"></a>
</p>

> [!TIP]
> **Langsung coba SoalKu:** buka [Live Demo](https://soalku26.vercel.app/auth), pilih portal Guru atau Siswa SMA, lalu gunakan [akun demo yang sudah terhubung](#8-demo-credentials). Tidak perlu instalasi atau registrasi.

**Tim Golekono dewe** — Politeknik Elektronika Negeri Surabaya (PENS)

Raffi Azzaky Ramadhani (Ketua) · Muhammad Rizqi Firdaus · Mutiara Dewanda Prisvilla · Mochammad Zacki Ibrahim

---

## 2. Key Features

| Siswa | Guru |
| --- | --- |
| Latihan acak, berwaktu, dan fokus kelemahan | Bank soal privat dan review soal AI |
| Ringkasan serta soal dari dokumen PDF/DOCX | Pembuatan dan penjadwalan ujian privat |
| CBT dengan draf dan tenggat sesi | Kode undangan dan catatan bimbingan |
| Riwayat latihan dan rapor evaluasi | Pemantauan hasil siswa dan ekspor evaluasi |
| Ujian privat dan pembahasan setelah kunci dirilis | Pengaturan rilis kunci jawaban |

**Fitur bersama:** profil dan foto profil · autentikasi JWT · sinkronisasi data PostgreSQL · PWA.

```mermaid
flowchart LR
    A["Materi privat guru"] --> B["Agen: read / extract / generate / validate"]
    B --> R["Revisi jika ada temuan"]
    R --> B
    B --> C["Tinjauan guru: setuju / edit / tolak"]
    C --> D["Latihan / CBT"]
    A --> D
    D --> E["Evaluasi hasil"]
    E --> F["Fokus kelemahan"]
    F --> D
```

- Kode bimbingan: sekali pakai oleh satu siswa, berlaku tujuh hari.
- Ujian privat: satu kesempatan per siswa; kunci jawaban dirilis oleh guru.
- Soal hasil AI harus ditinjau sebelum dipublikasikan.

**Status implementasi lokal:** alur agen penilaian menggunakan native function calling Gemini dan keenam alat server: `read_source`, `extract_text`, `generate_draft`, `validate_draft`, `revise_draft`, `save_pending`. Model memilih langkah; server membatasi tindakan. Alat simpan hanya menghasilkan draf menunggu review, bukan soal yang otomatis terbit. Guru memeriksa sumber, versi dan hash sebelum menyetujui draf untuk ujian privat. Hasil ujian privat masuk remedial setelah guru merilis kunci.

**Batas dan privasi:** 1–10 soal, 1 run aktif per guru, 12 alat/2 revisi/2 retry per run (termasuk recovery worker), 5 menit eksekusi, antrean maksimal 15 menit. PDF diproses lokal terlebih dahulu; OCR PDF asli hanya dengan persetujuan tambahan, ukuran ≤3 MB dan ≤30 halaman. Materi privat dapat dihapus oleh guru setelah run aktif berhenti; bukti ekstraksi dan draf historis dipertahankan. Aktifkan agen hanya dengan konfigurasi `AGENT_ASSESSMENT_ENABLED=true` dan Gemini server key; jangan masukkan key ke frontend.

**Verifikasi rilis:** implementasi dan pengujian lokal tidak sama dengan demo production. Sebelum menyatakan siap lomba, jalankan E2E guru–agen–review–ujian–rilis–remedial memakai akun dummy dan verifikasi migrasi PostgreSQL, pengiriman email terverifikasi, serta backup/restore Storage pada lingkungan terisolasi. Video demo lama belum menjadi bukti alur agen ini.

## 3. Tech Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 3, PWA |
| Backend | Java 21, Spring Boot 3.5.16, Maven, Spring Data JPA |
| Database | PostgreSQL, Supabase, Flyway |
| Berkas | Supabase Storage, penyimpanan lokal (development) |
| AI & dokumen | Gemini API, PDFBox, Apache POI, PDF.js, Mammoth |
| Deployment & CI | Vercel, Render, GitHub Actions |
| Integrasi opsional | Resend, Google Drive API |

### Arsitektur

```mermaid
flowchart LR
    U["Siswa / Guru"] --> F["React PWA · Vercel"]
    F --> G["Gateway /api"]
    G --> B["Spring Boot · Render"]
    B --> D[("Supabase PostgreSQL")]
    B --> S["Supabase Storage"]
    F -->|"Signed URL"| S
    B --> A["Gemini API"]
    B -.-> R["Resend"]
    T["Google Drive"] -.-> P["Pipeline validasi"] -.-> D
```

Garis putus-putus: integrasi opsional yang memerlukan konfigurasi.

<details>
<summary><strong>Struktur repositori</strong></summary>

```text
soalku/
├── backend/
│   ├── core/          # Domain pembelajaran
│   ├── extraction/    # Ekstraksi dokumen dan AI
│   ├── persistence/   # Database dan migrasi Flyway
│   └── web-api/       # REST API dan autentikasi
├── frontend/           # Web, PWA, gateway Vercel
├── scripts/
│   ├── dataset/       # Impor, validasi, sinkronisasi
│   └── demo/          # Demo lokal dengan Docker
├── .github/workflows/  # CI dan otomasi dataset
├── docs/               # Dokumentasi
├── run-dev.mjs         # Launcher lokal
└── LICENSE
```

</details>

## 4. System Prerequisites

| Kebutuhan | Versi |
| --- | --- |
| Git | Versi stabil |
| Java | JDK 21 |
| Maven | 3.6.3+ |
| Node.js | 22.13.0 hingga sebelum 23 |
| npm | Kompatibel dengan Node.js 22 |
| PostgreSQL | 16 (lokal atau Docker) |
| Browser | Chrome, Edge, Firefox, atau Safari modern |

**Opsional:** Docker Compose untuk demo lokal, Gemini API key untuk fitur AI, Python untuk pipeline dataset.

## 5. Environment Variables

Salin template [backend/.env.example](backend/.env.example). Konfigurasi rahasia wajib disimpan di server, bukan di GitHub atau variabel `VITE_*`.

### Backend

| Variabel | Default / keterangan |
| --- | --- |
| `DB_URL` | `jdbc:postgresql://localhost:5432/soalku` |
| `DB_USERNAME` | `soalku` (lokal) |
| `DB_PASSWORD` | Password database, wajib diisi |
| `JWT_SECRET` | Base64 dari minimal 32 byte acak, wajib diisi |
| `JWT_ISSUER` / `JWT_TTL` | `soalku` / `15m` |
| `PORT` | `8080` |
| `MATERIAL_STORAGE_PROVIDER` | `LOCAL` / `SUPABASE` |
| `MATERIAL_STORAGE_ROOT` | `./data/materials` |
| `SUPABASE_STORAGE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_STORAGE_BUCKET` | `materi-private` |
| `SUPABASE_STORAGE_KEY` | Server-only secret jika menggunakan Supabase Storage |
| `MATERIAL_STORAGE_MAX_OWNER_BYTES` / `MATERIAL_STORAGE_CLEANUP_DELAY_MS` | `104857600` (100 MiB) / `60000` |
| `GEMINI_API_KEY` | Opsional; diperlukan untuk generasi AI |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` |
| `GEMINI_TIMEOUT` / `GEMINI_QUESTIONS_PER_SECTION` | `40s` / `5` |
| `LATIHAN_SECONDS_PER_QUESTION` | `60` |
| `PASSWORD_RESET_ENABLED` | `false` (aktifkan setelah Resend siap) |
| `PASSWORD_RESET_RESEND_API_KEY` / `PASSWORD_RESET_FROM` | Key Resend dan pengirim domain terverifikasi |

### Frontend dan GitHub Actions

| Variabel | Tempat / fungsi |
| --- | --- |
| `VITE_API_BASE_URL` | Vercel · URL HTTPS backend tanpa `/api` |
| `SOALKU_DEV_API_URL` | Development · target proxy API |
| `VITE_DATASET_JSON_URL` | Frontend · URL snapshot soal terverifikasi publik |
| `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` | GitHub Actions secret · sinkronisasi Drive |
| `SOALKU_DATASET_DB_URL` | GitHub Actions secret · koneksi khusus dataset |

**Panduan konfigurasi:** [Supabase Storage](backend/README-material-storage.md) · [Reset Password](backend/README-password-reset.md) · [Dataset](scripts/dataset/README.md).

## 6. Getting Started

> [!NOTE]
> Langkah lokal hanya menggunakan database development. Untuk langsung mencoba aplikasi online, gunakan [Live Demo](https://soalku26.vercel.app/auth).

### 1 · Clone repositori

```bash
git clone https://github.com/mutiaradewanda/soalku.git
cd soalku
```

### 2 · Siapkan PostgreSQL

Jika belum memiliki database PostgreSQL lokal, gunakan Docker:

```bash
docker run -d --name soalku-postgres -e POSTGRES_DB=soalku -e POSTGRES_USER=soalku -e POSTGRES_PASSWORD=local_soalku_demo_only -p 127.0.0.1:5432:5432 -v soalku_pgdata:/var/lib/postgresql/data postgres:16-alpine
```

Jika container sudah dibuat, jalankan `docker start soalku-postgres`.

### 3 · Konfigurasi environment

```bash
cp backend/.env.example backend/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Windows: gunakan `Copy-Item backend/.env.example backend/.env`.

Isi atau sesuaikan `backend/.env`:

```dotenv
DB_URL=jdbc:postgresql://localhost:5432/soalku
DB_USERNAME=soalku
DB_PASSWORD=local_soalku_demo_only
JWT_SECRET=replace-with-generated-secret
MATERIAL_STORAGE_PROVIDER=LOCAL
GEMINI_API_KEY=
PASSWORD_RESET_ENABLED=false
```

Ganti JWT secret dengan hasil generator. Password contoh hanya untuk database lokal.

### 4 · Build dan jalankan

```bash
cd backend
mvn -B clean package -DskipTests
cd ../frontend
npm ci
cd ..
node run-dev.mjs
```

| Layanan | Alamat |
| --- | --- |
| Frontend | [http://localhost:5173](http://localhost:5173/) |
| Backend health | [http://localhost:8080/actuator/health](http://localhost:8080/actuator/health) |

Launcher memuat `backend/.env` dan menjalankan kedua server. Flyway menerapkan migrasi saat backend dimulai. Hentikan dengan `Ctrl+C`.

<details>
<summary><strong>Alternatif: Docker Compose atau menjalankan server manual</strong></summary>

- Jalankan `bash scripts/demo/run-local.sh` dari root untuk demo lokal terisolasi. [Panduan lengkap](scripts/demo/README.md).
- Manual macOS/Linux, dari `backend/`:

```bash
set -a
source .env
set +a
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
```

- Manual Windows PowerShell, dari `backend/`:

```powershell
.\scripts\Import-SoalKuEnv.ps1
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
```

Jalankan `npm run dev` dari `frontend/` pada terminal terpisah.

</details>

<details>
<summary><strong>Testing dan deployment</strong></summary>

Frontend — dari `frontend/`:

```bash
npm ci
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```

Backend — dari `backend/`:

```bash
mvn -B -Ppostgres-it clean verify
```

Gunakan database testing terpisah dengan `SOALKU_TEST_DATABASE_URL`, `SOALKU_TEST_DATABASE_USERNAME`, `SOALKU_TEST_DATABASE_PASSWORD`; kosongkan `GEMINI_API_KEY`. Lihat [CI workflow](.github/workflows/ci.yml).

Deployment: Vercel root `frontend/`, `VITE_API_BASE_URL` mengarah ke backend HTTPS; backend Spring Boot dengan PostgreSQL, migrasi Flyway, dan healthcheck. Untuk PWA, buka aplikasi lewat HTTPS dan pilih instalasi dari browser.

</details>

## 7. Usage Example

**Skenario:** guru Matematika SMA membuat ujian dan mengevaluasi siswa kelas 10.

| Langkah | Role | Aksi |
| :---: | --- | --- |
| 1 | Guru | Login, buka dashboard, dan lihat siswa binaan demo. |
| 2 | Guru | Buat soal di bank ujian privat; misalnya f(x) = 2x² + 1, f(3) = 19. |
| 3 | Guru | Buat ujian baru, pilih siswa, jadwal, dan durasi. |
| 4 | Siswa | Login, buka Ujian Privat, kerjakan dan kumpulkan. |
| 5 | Guru | Lihat nilai dan rilis kunci jawaban. |
| 6 | Siswa | Lihat pembahasan dan lanjutkan latihan fokus kelemahan. |

**Alur AI:** siswa dapat mengunggah PDF/DOCX contoh → ringkasan dan soal AI → review → latihan.

## 8. Demo Credentials

**[Buka SoalKu](https://soalku26.vercel.app/auth)** — dua akun SMA siap pakai; sudah terhubung dalam bimbingan kelas 10 dan diuji login ulang pada 31 Desember 2026.

| | Guru SMA | Siswa SMA |
| --- | --- | --- |
| Portal | Guru | Siswa SMA |
| Email | `guru.demo.sma@example.test` | `siswa.demo.sma@example.test` |
| Password | `SoalKuDemoGuru26!` | `SoalKuDemoSiswa26!` |

- **Guru:** review bank soal, bimbingan, ujian privat, rapor.
- **Siswa:** latihan CBT, materi AI, ujian, evaluasi.
- Buat ujian baru untuk setiap pengujian; satu ujian hanya dapat dikerjakan sekali per akun siswa.
- Jika server sedang cold start, tunggu proses login atau coba kembali.

> [!IMPORTANT]
> Akun demo memakai akses normal dan database bersama, bukan lingkungan terisolasi; antrean review guru bersifat global. Gunakan data dummy, jangan mengubah password bersama atau data pengguna lain. Alamat `example.test` tidak menerima email reset password.

Untuk persiapan evaluasi, pastikan website tetap tersedia hingga 19 Januari 2027. Demo lokal terisolasi merupakan opsi development, bukan syarat untuk memakai demo online.

## 9. License & Acknowledgments

Kode dan dokumentasi asli tim SoalKu menggunakan [MIT License](LICENSE). Dataset, aset, dan dependensi pihak ketiga tetap mengikuti izin atau lisensinya masing-masing. [Lisensi komponen yang dibundel](.agents/skills/SUPERPOWERS-LICENSE).

**Acknowledgments**

- Frontend: [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [React Router](https://reactrouter.com/), [Lucide](https://lucide.dev/), [Three.js](https://threejs.org/).
- Backend: [Spring Boot](https://spring.io/projects/spring-boot), [Maven](https://maven.apache.org/), [PostgreSQL](https://www.postgresql.org/), [Flyway](https://documentation.red-gate.com/flyway).
- AI dan dokumen: [Gemini](https://ai.google.dev/), [PDFBox](https://pdfbox.apache.org/), [Apache POI](https://poi.apache.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Mammoth](https://github.com/mwilliamson/mammoth.js).
- Cloud: [Supabase](https://supabase.com/), [Vercel](https://vercel.com/), [Render](https://render.com/), [Resend](https://resend.com/), [Google Drive API](https://developers.google.com/workspace/drive/api/guides/about-sdk), [GitHub Actions](https://github.com/features/actions).

Bantuan AI digunakan untuk pengembangan, review kode, dan dokumentasi. Tim bertanggung jawab atas pengujian serta validasi akademis. Dataset dan aset pihak ketiga wajib memiliki izin dan atribusi; soal yang belum terverifikasi tetap dikarantina.

**Dokumentasi:** [Backend](backend/README.md) · [Frontend](frontend/README.md) · [Storage](backend/README-material-storage.md) · [Password Reset](backend/README-password-reset.md) · [Dataset](scripts/dataset/README.md)
