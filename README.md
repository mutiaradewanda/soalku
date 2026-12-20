# SoalKu — Adaptive AI Learning Platform

SoalKu adalah platform pembelajaran adaptif berbasis AI yang membantu siswa berlatih soal secara interaktif (mode CBT, acak, berwaktu, dan fokus kelemahan) serta membantu guru/mentor mengelola materi, ekstraksi dokumen (PDF/DOCX), dan kurasi bank soal berbasis Gemini AI.

---

## Arsitektur & Struktur Project

```text
soalku/
├── backend/                # Backend Java 21 + Spring Boot 3.5.16 (Maven multi-module)
│   ├── core/               # Logika domain inti
│   ├── extraction/         # Ekstraksi teks dokumen (PDF/DOCX) & integrasi Gemini AI
│   ├── persistence/        # Spring Data JPA, PostgreSQL, & migrasi Flyway (schema: soalku)
│   ├── web-api/            # REST API, autentikasi JWT, & Spring Boot executable JAR
│   └── scripts/            # Helper script (PowerShell env loader & smoke test)
├── frontend/               # Frontend Web & PWA (Vite + React 18 + TypeScript + TailwindCSS)
├── docs/                   # Dokumen spesifikasi & desain
└── run-dev.sh              # Script quick-start (PostgreSQL Docker + Backend + Frontend)
```

---

## Prasyarat

- **Java**: JDK 21 atau lebih baru
- **Maven**: 3.6.3+ (untuk build backend)
- **Node.js & npm**: Node 18+ / 20+ (untuk frontend)
- **PostgreSQL 16+**: Bisa menggunakan Docker (`postgres:16-alpine`) atau PostgreSQL lokal/cloud (mis. Supabase)

---

## Cara Menjalankan (Quick Start)

### 1. Menggunakan Script Otomatis (macOS / Linux)

Pastikan Docker sudah terpasang dan `backend/.env` sudah dikonfigurasi, lalu jalankan dari root project:

```bash
./run-dev.sh
```

Script ini akan otomatis:
1. Menjalankan container PostgreSQL `soalku-postgres` (jika belum berjalan).
2. Memuat variabel environment dari `backend/.env`.
3. Menjalankan backend di `http://localhost:8080` dan menunggu `/actuator/health` berstatus `UP`.
4. Menjalankan frontend Vite dev server di `http://localhost:5173` (dengan proxy `/api` ke backend).

Tekan `Ctrl+C` untuk menghentikan frontend dan backend.

---

### 2. Menjalankan Secara Manual

#### A. Setup Database & Environment Backend

1. Salin template environment:
   ```bash
   cp backend/.env.example backend/.env
   ```
2. Isi variabel di `backend/.env`:
   - `DB_URL` — contoh: `jdbc:postgresql://localhost:5432/soalku`
   - `DB_USERNAME` & `DB_PASSWORD` — kredensial PostgreSQL
   - `JWT_SECRET` — string Base64 minimal 32 byte acak (mis. hasil `openssl rand -base64 32`)
   - `GEMINI_API_KEY` *(opsional)* — API key Google Gemini untuk fitur generate soal & ringkasan AI

Jika menggunakan Docker untuk PostgreSQL lokal:
```bash
docker run -d \
  --name soalku-postgres \
  --restart unless-stopped \
  -e POSTGRES_DB=soalku \
  -e POSTGRES_USER=soalku \
  -e POSTGRES_PASSWORD=password-anda \
  -p 5432:5432 \
  -v soalku_pgdata:/var/lib/postgresql/data \
  postgres:16-alpine
```

#### B. Build & Jalankan Backend

**macOS / Linux:**
```bash
cd backend
mvn clean install -DskipTests
set -a && source .env && set +a
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
```

**Windows (PowerShell):**
```powershell
cd backend
mvn clean install -DskipTests
.\scripts\Import-SoalKuEnv.ps1
java -jar web-api/target/web-api-0.0.1-SNAPSHOT.jar
```

Flyway akan otomatis membuat schema `soalku` dan menjalankan seluruh migrasi (`V1`–`V5`) saat backend pertama kali menyala.

Verifikasi healthcheck backend:
```bash
curl http://localhost:8080/actuator/health
```

#### C. Jalankan Frontend

```bash
cd frontend
npm install
npm run dev
```

Akses aplikasi di browser melalui: `http://localhost:5173/`

---

## Sinkronisasi bimbingan dan hasil CBT

Undangan kelas, hubungan guru dan siswa, dan ringkasan hasil CBT disimpan di PostgreSQL. Guru menerbitkan kode kelas dari dashboard. Siswa memakai kode tersebut sebelum mengerjakan CBT agar hasil berikutnya tampil di dashboard guru. Tiket berlaku tujuh hari dan dapat dipakai satu siswa.

Untuk frontend di Vercel, atur `VITE_API_BASE_URL` di environment Production ke URL HTTPS backend tanpa akhiran `/api`. Saat auto redeploy, `frontend/vercel.mjs` meneruskan permintaan `/api/*` ke URL tersebut. Jika alamat belum tersedia, API mengembalikan JSON 503. Backend perlu menjalankan migrasi V5 agar sinkronisasi bimbingan dan CBT berfungsi.

Gunakan akun backend. Pendaftaran akun guru memakai kode pendaftaran mentor yang dikelola sekolah. Guru menerbitkan kode kelas baru untuk menggantikan kode yang sebelumnya dibuat di browser.

---

## Variabel Environment Backend (`backend/.env`)

| Variabel | Keterangan | Default / Contoh |
| --- | --- | --- |
| `DB_URL` | JDBC URL PostgreSQL | `jdbc:postgresql://localhost:5432/soalku` |
| `DB_USERNAME` | Username database | `soalku` |
| `DB_PASSWORD` | Password database | - |
| `JWT_SECRET` | Secret key JWT (Base64 min. 32 byte) | - |
| `JWT_ISSUER` | Issuer token JWT | `soalku` |
| `JWT_TTL` | Masa berlaku access token | `15m` |
| `MATERIAL_STORAGE_ROOT` | Direktori penyimpanan file materi | `./data/materials` |
| `GEMINI_API_KEY` | API key Gemini AI *(opsional)* | - |
| `GEMINI_MODEL` | Model Gemini yang digunakan | `gemini-3.8-flash` |
| `GEMINI_TIMEOUT` | Timeout request ke Gemini | `20s` |
| `GEMINI_QUESTIONS_PER_SECTION` | Jumlah soal per bagian materi | `5` |
| `LATIHAN_SECONDS_PER_QUESTION` | Budget waktu per soal (detik) | `60` |

---

## Script Penting

- **Root**: `./run-dev.sh` — Menjalankan PostgreSQL Docker, backend, dan frontend sekaligus.
- **Frontend (`frontend/`)**:
  - `npm run dev` — Menjalankan Vite dev server (`http://localhost:5173`).
  - `npm run build` — Type-check TypeScript (`tsc`) dan build produksi (`vite build`).
  - `npm run preview` — Preview hasil build produksi.
- **Backend (`backend/`)**:
  - `mvn clean install` — Build seluruh modul dan menjalankan test.
  - `mvn clean install -DskipTests` — Build cepat tanpa menjalankan test.

---

## Dokumentasi Tambahan

- [Backend README](backend/README.md) — Detail modul Maven, migrasi Flyway, dan aturan API backend.
- [Frontend README](frontend/README.md) — Detail antarmuka web, PWA, dan deployment Vercel.
- [Backend AGENTS.md](backend/AGENTS.md) — Panduan & standar engineering backend.
