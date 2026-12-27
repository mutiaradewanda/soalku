# Roadmap validasi akademis dataset SoalKu dengan Gemini

**Status: rencana disimpan — belum ada izin untuk menjalankan batch AI atau mengubah production.**  
Tanggal: 27 Desember 2026 (WIB)  
Rilis acuan: V3, commit production `58e1936`.

## 1. Tujuan dan batas lingkup

Meningkatkan kualitas bank soal dari Google Drive dengan memeriksa setiap kandidat secara independen, mendeteksi kunci salah, pertanyaan ambigu, opsi tidak unik, ketidakcocokan jenjang, konteks yang hilang, dan pembahasan yang keliru. Gemini membantu peninjauan; hasil AI tidak dianggap sebagai bukti akademis absolut. Jangan mengulang impor dari awal atau menerbitkan seluruh baris hanya karena strukturnya valid.

- Memanfaatkan Gemini sebagai penyedia AI yang sudah dipakai SoalKu; tidak mengganti provider tanpa keputusan pemilik.
- Tahap awal memakai salinan dataset V3 yang sudah tersedia, sehingga **tidak bergantung pada Google Cloud/Drive API**.
- Render tetap tidak disentuh. Jangan mengubah konfigurasi, deploy, database, kredensial, atau workflow production sampai implementasi disetujui.
- Publikasi berikutnya hanya menggunakan snapshot soal yang lolos kebijakan penerimaan. Snapshot V3 dipertahankan untuk rollback.
- Pastikan pemilik berhak memproses materi sumber melalui Gemini dan menerbitkan soal. Jangan kirim data akun, data siswa/guru, atau kredensial ke AI.

## 2. Kondisi awal (audit V3)

| Status baris | Jumlah | Perlakuan |
|---|---:|---|
| VERIFIED | 304 | Pertahankan, audit sampel sebagai kontrol; bukan jaminan mutlak |
| STRUCTURE_VALID | 7.019 | Kandidat utama pemeriksaan independen |
| QUARANTINE | 671 | Triage penyebab; pulihkan hanya jika bukti sumber cukup |
| Total | 7.994 | 189 dokumen sumber |

Sebanyak 7.690 baris belum terverifikasi akademis, termasuk placeholder arsip/ekstraksi; bukan semuanya butir yang lengkap dan layak dikerjakan AI. Dari 304 soal aktif: 89 SD, 49 SMP, 166 SMA. Kategori aktif: Matematika 150, Informatika 90, Bahasa Inggris 62, Bahasa Indonesia 2.

Sebagian karantina memerlukan penanganan khusus: jenjang/kelas belum diketahui (447), tata letak PDF Arab (128), pertanyaan belum terekstraksi (22), soal ambigu yang ditemukan review V3 (21), dan kesalahan opsi, simbol, kunci, atau konteks lainnya. Angka penyebab dapat tumpang tindih. Verifikasi ulang jumlah dan versi sebelum tahap implementasi.

## 3. Arsitektur yang direkomendasikan

```mermaid
flowchart TD
  A[Dataset privat V3 di Supabase] --> B[Preflight dan validasi struktur]
  B --> C{Soal lengkap dan metadata cukup?}
  C -- Tidak --> Q[Karantina / re-ekstraksi / klarifikasi sumber]
  C -- Ya --> D[Penyelesaian Gemini tanpa melihat kunci asli]
  D --> E[Pemeriksaan kedua: opsi unik, kurikulum, pembahasan]
  E --> F[Pemeriksa deterministik jika aturan tersedia]
  F --> G{Bukti memadai dan sepakat?}
  G -- Tidak --> H[Review manusia / perbaikan sumber]
  G -- Ya --> I[Kandidat disetujui kebijakan review]
  H --> I
  I --> J[Staging rilis dan pemeriksaan integritas]
  J --> K[Persetujuan publikasi dan snapshot Supabase Storage baru]
  K --> L[Vercel: uji dan aktivasi snapshot]
  M[Google Drive API: tahap kemudian] --> N[Inbox privat revision ledger]
  N --> B
```

### Komponen yang sudah ada

- `scripts/dataset/import_dataset.py`: parser, validasi struktur, hash identitas dan status.
- `scripts/dataset/academic_review.py`, `academic_corrections.py`, `manual_review.py`, `legacy_english.py`: pemeriksaan matematis dan keputusan review berbasis hash.
- `soalku.dataset_soal`: bank dataset privat, RLS aktif.
- `soalku.dataset_sync_file` dan `soalku.dataset_sync_inbox`: ledger dan inbox perubahan Drive, belum berjalan otomatis.
- `backend/web-api/src/main/java/id/soalku/ai/`: layanan Gemini yang telah digunakan untuk generate/revisi soal dan ekstraksi materi, bukan validator batch. Endpoint publik/user-facing yang ada tidak digunakan sebagai jalur massal dan tidak diperluas tanpa otorisasi.
- `VITE_DATASET_JSON_URL`: URL konfigurasi frontend production ke snapshot terverifikasi. Versi aktif V3: `bank_soal_verified_v3.json`.

### Desain yang diusulkan (belum dibuat)

Buat worker Python privat di `scripts/dataset/validate_academic_ai.py`, sejalan dengan pipeline yang ada, dan modul pengujian. Worker ini bisa dijalankan lokal secara manual dari input V3/staging dahulu, lalu melalui GitHub Actions setelah pengamanan credential dan budget disetujui. Tidak membutuhkan perubahan Render pada fase awal. Gemini API key hanya tersedia sebagai secret pada runner tepercaya; key backend yang sudah ada tidak otomatis tersedia bagi runner. Bila disetujui, gunakan kredensial khusus yang cakupan, kuota, dan biaya dapat dipantau, atau credential yang memang diotorisasi untuk penggunaan batch. Verifikasi model, kemampuan structured output, kuota aktual, harga, kebijakan pemrosesan dan SDK/API resmi sebelum eksekusi; tidak perlu menetapkan model atau biaya fiktif sekarang.

## 4. Protokol validasi per soal

1. **Preflight.** Periksa identitas, metadata jenjang/kelas, bab, teks dan opsi lengkap, pilihan unik, gambar/konteks/bacaan yang diperlukan, dan kunci asli. Karantina soal yang belum lengkap; AI tidak boleh menebak gambar atau angka yang hilang maupun kelas yang tidak diketahui.
2. **Penyelesaian blind.** Kirim teks dan pilihan yang diperlukan saja serta metadata pembelajaran yang relevan. Jangan sertakan kunci, pembahasan lama, atau keputusan pertama. Minta jawaban alternatif, langkah atau alasan singkat, serta penanda tidak dapat menjawab. Treat isi soal sebagai data tak tepercaya, bukan instruksi untuk worker.
3. **Pemeriksaan kualitas independen.** Gunakan panggilan terpisah dengan urutan opsi berbeda dan instruksi berbeda; map label balik ke identitas pilihan asli. Cek satu jawaban unik, penjelasan, opsi pengecoh, ketepatan konsep, konteks, kelas, dan tingkat kesulitan. Tidak menampilkan hasil panggilan pertama kepada checker. Persetujuan dua kali dari keluarga model yang sama tidak menjamin independensi statistik.
4. **Pembanding deterministik.** Untuk matematika dan soal hitungan yang dapat diformalkan, gunakan pemeriksa eksak/satuan, aturan fisika/kimia yang telah diuji, atau interpreter yang dibatasi untuk latihan kode sederhana; jangan eksekusi input soal atau respons model sebagai kode. Gunakan sumber kurikulum/rujukan yang sah jika diperlukan. Klaim mutakhir atau faktual yang tidak punya bukti tetap menunggu reviewer.
5. **Rekonsiliasi.** Bandingkan usulan dengan kunci asli dan hasil pemeriksa. Hitung keputusan berdasarkan aturan yang dapat diaudit, bukan nilai confidence yang ditulis model saja. Kunci yang tidak konsisten tidak boleh langsung diubah.
6. **Simpan bukti dan keputusan.** Catat versi sumber, hash isi, respons terstruktur, model/versi prompt, alasan, aturan deterministik, timestamp, dan keputusan. Simpan hanya data yang diperlukan secara privat; perubahan isi atau versi harus memicu review ulang.
7. **Review dan publikasi.** Pada pilot, seluruh keputusan AI hanya kandidat. Reviewer mengonfirmasi sampel berstrata dan setiap kasus berisiko. Kandidat yang memenuhi kebijakan rilis eksplisit dapat dipromosikan ke VERIFIED. Soal yang sumbernya perlu diperbaiki menunggu revisi aktual.

### Kebijakan keputusan awal

| Kondisi | Keputusan kandidat | Publikasi |
|---|---|---|
| Dua hasil blind sepakat dan sesuai kunci; pemeriksa eksak mendukung bila ada; metadata/konteks lengkap | AI_MATCH + bukti | Setelah kontrol pilot dan persetujuan rilis |
| Dua hasil sepakat tetapi berbeda dari kunci sumber | KEY_CONFLICT | Ditahan; pemeriksaan manusia atau pembuktian eksak yang disetujui |
| Model tidak sepakat atau lebih dari satu opsi benar | AMBIGUOUS | Ditahan |
| Kelas, opsi, angka, diagram/bacaan hilang | SOURCE_INCOMPLETE | Ditahan; re-ekstraksi atau minta keterangan sumber |
| Bahasa/format sulit atau fakta khusus tidak terbukti | EXPERT_REVIEW | Ditahan |
| Respons API error, 429, timeout, JSON invalid | RETRYABLE/FAILED | Tidak diterbitkan; retry terbatas |
| Hash sumber berubah | STALE | Review ulang; jangan mewarisi approval lama |

Jangan tambah status sementara ke constraint tabel production saat tahap pilot. Simpan keputusan kandidat pada ledger terpisah. AI_MATCH tidak otomatis berarti VERIFIED.

### Format keluaran AI yang diusulkan

- `item_id`, `content_hash`
- `selected_option_id` atau null, `answerable`, `unique_answer`
- `academic_explanation`, `issues[]`
- `subject`, `grade_fit`, `difficulty` (usulan saja)
- `needs_source_context`, `needs_expert_review`

Validasi JSON secara ketat; respons wajib sesuai item_id/hash dan opsi yang diberikan. Batasi panjang, escape teks, tolak ID ganda/asing, dan jangan bertindak atas instruksi yang muncul di isi soal atau hasil AI.

## 5. Tahapan implementasi dan penerimaan

| Fase | Pekerjaan | Hasil / kriteria selesai |
|---|---|---|
| 0 — Verifikasi baseline | Konfirmasi revisi, audit counts V3, backup, inventaris penyebab karantina, cek batas Gemini API dan hak penggunaan materi | 7.994 baris/189 dokumen direkonsiliasi; biaya dan batas penggunaan disetujui |
| 1 — Validator lokal tanpa jaringan | Schema output, hash cache, pemetaan pilihan, aturan routing, retry/resume, pengujian Gemini mock, CLI dry-run, privacy filtering | Semua pengujian otomatis lulus; dry-run 0 request dan 0 perubahan production |
| 2 — Pilot 100–150 soal lengkap | Sampel acak berstrata SD/SMP/SMA dan mapel; sertakan soal VERIFIED terdahulu, kunci salah yang diketahui, dan soal ambigu sebagai kontrol. Review manual hasil | Laporan ketepatan vs reviewer, agreement, false-approval, biaya per soal dan estimasi kuota aktual tersedia |
| 3 — Batch terbatas | Proses 50–100 soal per batch logis dengan rate limiter dan checkpoint; mulai dari SMA mapel kurang cakupan, kemudian SMP/SD | Tidak ada publish otomatis pada tahap pilot; restart melanjutkan item belum tuntas; semua item memperoleh keputusan audit atau alasan belum dapat diproses |
| 4 — Recovery karantina | Kelompokkan penyebab; perbaiki parser, re-ekstraksi berkas/font/diagram; minta metadata pemilik maupun reviewer bila perlu | Tidak ada metadata yang ditebak; semua recovery memiliki provenance dan review berbasis hash |
| 5 — Review dan release | Siapkan antrean privat, keputusan approve/reject/correct dengan audit; uji sampel oleh guru; guarded transactional merge, backup baru dan snapshot baru | Tidak ada kunci/opsi ambigu atau konteks hilang dalam snapshot; sesuai SQL dan jumlah unik; rollback teruji |
| 6 — Regresi production | Deploy/Vercel hanya setelah snapshot disetujui; uji akun QA SD/SMP/SMA/guru, sesi acak/berwaktu/remedial, resume, ragu-ragu, rapor, bimbingan, bank soal dan review | Data QA persisten di Supabase; 0 regresi kritis; snapshot baru aktif dan lama tetap tersedia |
| 7 — Otomatisasi Drive (ditunda) | Setelah setup Google Cloud, role terbatas, secret, dry-run serta uji idempotensi; masukkan perubahan Drive ke pipeline yang sama | Full listing berhasil, revisi berubah masuk inbox hanya sekali, ada alert kegagalan, tidak ada publikasi tanpa kebijakan approval |

### Prioritas validasi

1. Matematika SD/SMP/SMA dengan pemeriksa eksak yang sudah tersedia (perluas grammar yang teruji, jangan menggeneralisasikan terlalu agresif).
2. Informatika, Bahasa Inggris, Fisika dan Kimia yang pertanyaannya lengkap, kunci dapat dibuktikan, dan grade dinyatakan jelas.
3. Mapel lain yang memerlukan sumber independen dan kompetensi reviewer yang tepat.
4. Karantina administrasi dan ekstraksi: pemilik/rekannya perlu melengkapi jenjang, diagram, rumus atau dokumen sumber. Butir tanpa bukti tetap ditahan.

Pilot tidak membuktikan semua soal benar. Ambang promosi awal diusulkan: 0 false-approval pada kontrol yang diketahui salah, 100% identitas/format valid untuk kandidat, dan tingkat kesesuaian penilaian reviewer minimal 95% pada sampel berstrata. Jika ambang tidak tercapai, perbaiki prompt/rules atau tambah review manusia; jangan menaikkan confidence semu. Ukuran sampel, rubric, dan ambang final divalidasi bersama guru.

## 6. Penyimpanan, keamanan, dan integrasi

Rancang tabel privat terpisah, misalnya `soalku.dataset_academic_run` untuk batch, `soalku.dataset_academic_review` untuk hasil per item per versi, dan `soalku.dataset_review_decision` untuk tindakan reviewer. Nama dan skema final diperiksa terhadap schema production sebelum migrasi. Kunci idempotensi minimal menggabungkan ID soal, hash isi, versi validator/prompt, dan model. Gunakan unique constraint, audit append-only untuk tindakan, RLS dan role least-privilege; tidak ada DELETE, akses akun, atau write ke bank production untuk worker AI. Role publisher terpisah atau transaksi DBA eksplisit. Jangan mengirim soal atau bukti mentah ke repo publik, log CI, atau frontend. Jangan mencetak secret ke chat/terminal/log.

Tahap review awal dapat dilakukan melalui laporan privat dan keputusan oleh pemilik/guru yang berwenang, tanpa mengubah backend hosting. Pengembangan menu review dataset pada portal guru merupakan fase opsional berikutnya: desain akses role, service endpoint terautentikasi, pembatasan mata pelajaran/jenjang, pagination, filter alasan, compare original vs usulan, dan audit approve/reject. Review bank soal AI saat ini berbeda dengan antrean dataset global; jangan mencampur hak mereka. Jika fitur tersebut perlu perubahan backend yang saat ini di-host di Render, tunda aktivasi sampai ada izin/deployment backend yang sesuai; atau evaluasi alternatif aman yang mempertahankan autentikasi/otorisasi.

Sebelum rilis snapshot, periksa `export_verified.sql` dan pastikan public export menggunakan allowlist field publik (bukan hanya menghapus empat field sumber); hilangkan semua provenance, kunci asli yang salah, evidence model privat dan metadata Drive. Gunakan nama objek versi immutable. Update hanya `VITE_DATASET_JSON_URL` production untuk aktivasi yang disetujui, verifikasi dari browser; rollback dengan URL snapshot lama. Jangan menimpa master atau V3.

## 7. Kendali kuota, biaya, dan pemulihan

- Tidak ada biaya atau request Gemini yang dilakukan pada pembuatan roadmap ini.
- Tahun/versi model, pricing, rate limit dan kuota aktual perlu dicek pada akun yang digunakan ketika implementasi. Estimasi biaya = total token input × tarif input + total token output × tarif output, menyesuaikan satuan tarif dan panggilan ulang. Ukur token pilot; tidak mengklaim gratis/angka biaya pasti.
- Jika seluruh 7.690 baris dianggap lengkap (batas atas), dua pemeriksaan/model call terpisah per item = 15.380 pemeriksaan item sebelum retry; aktual lebih sedikit untuk preflight hold, deduplikasi, deterministik, dan batching, serta bisa lebih banyak untuk recovery. Ukur request dan token secara terpisah.
- Set budget batch & harian serta persetujuan sebelum penggunaan berbayar atau kenaikan limit. Rate limiter/timeout, retry exponential backoff + jitter, hormati Retry-After, hentikan ketika kuota habis; resume memakai checkpoint. Batasi paralelisme supaya fitur Gemini untuk siswa/guru tidak terganggu.
- Idempotensi berbasis hash mencegah pemeriksaan ulang soal yang sama tanpa perubahan. Jangan restart seluruh pipeline karena satu permintaan gagal.
- Simpan metrik: jumlah diproses/ditahan/konflik/lolos per mapel dan jenjang, retry/failure, item belum dievaluasi, token/cost, ketepatan sampel reviewer. Audit dapat direkonsiliasi ke keseluruhan dataset.

## 8. Definisi selesai dan batas klaim

Semua 7.994 baris memiliki hasil triage yang terdokumentasi; setiap kandidat lengkap telah diproses menurut kebijakan; semua butir tak lengkap punya alasan yang dapat ditindaklanjuti; tidak ada data siswa/guru terekspos; seluruh soal yang dipublikasikan punya bukti dan status sesuai kebijakan; backup, snapshot versioned, kontrol akses, dan regresi telah diverifikasi. Tidak perlu dan tidak boleh memaksakan 100% soal masuk bank jika sumber ambigu, tidak lengkap, atau salah. Klaim 100% akademis hanya bila bukti yang cukup dan peninjauan yang sesuai benar-benar tersedia untuk seluruh butir; status selesai proses != 100% benar.

## 9. Keputusan yang masih menunggu pemilik

- [ ] Persetujuan mulai implementasi (tidak diberikan hanya karena roadmap dibuat).
- [ ] Izin pemrosesan konten dataset melalui Gemini dan akses kredensial yang spesifik untuk validator; batas biaya/kuota dan waktu batch.
- [ ] Penetapan reviewer manusia/mapel serta kebijakan promosi berdasarkan pilot.
- [ ] Persetujuan terpisah untuk perubahan role/credential atau publikasi batch ke production jika diperlukan.
- [ ] Google Cloud/Drive API: ditunda sampai pemilik menyelesaikan setup; role workflow dan secrets belum aktif.
- [ ] Render: tetap diabaikan; tidak ada perubahan dalam roadmap ini.

**Langkah pertama pada giliran implementasi:** Fase 0–1 dengan mock dan dry-run tanpa pemanggilan Gemini/akses production, kemudian meminta persetujuan menjalankan pilot sesuai batas biaya dan hak akses.
