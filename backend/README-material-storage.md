# V15 — Penyimpanan materi PDF/DOCX di Supabase Storage

## Arsitektur
- UI siswa SD/SMP/SMA memproses teks dengan alur AI sebelumnya. PDF/DOCX asli diunggah langsung ke bucket privat melalui URL PUT bertanda tangan (tidak melewati batas payload gateway Vercel). File TXT dan materi manual tetap tanpa sumber berkas.
- Backend membuat reservasi yang terikat pada pemilik dan ID modul, memverifikasi ukuran, SHA-256, serta format dokumen sebelum mengaitkannya dengan modul PostgreSQL. Pengguna hanya mendapatkan URL untuk objek yang dimilikinya. URL unduhan berlaku 60 detik; URL unggah berlaku 2 jam, tidak mengizinkan overwrite.
- Penghapusan modul segera mencabut akses API (URL unduhan yang telah diterbitkan masih berlaku hingga 60 detik). Pembersihan objek fisik dilakukan oleh job backend setelah masa URL unggah habis (2 jam + 10 menit dari reservasi, lalu jadwal satu menit). Reservasi yang tidak diselesaikan juga dibersihkan; kegagalan penghapusan akan dicoba lagi.
- API lama `/api/materi/upload` turut menyimpan dokumen dan PNG hasil ekstraksi ke Storage bila provider SUPABASE; lokasi dicatat di `materi.storage_provider`. AI membaca gambar melalui provider yang tercatat. Rekaman lama tetap LOCAL. Unggah ulang sumber yang sama hanya bisa mempromosikan materi lama apabila seluruh aset lokal masih ada dan identik. Objek cloud yatim dari transaksi API lama yang gagal dipertahankan untuk pemulihan deterministik; audit sebelum membersihkannya.

## Aktivasi production (operator backend)
1. Siapkan bucket **materi-private**, **Private**, tanpa policy akses publik/anon/authenticated, ukuran maksimum 25 MB, MIME: `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `image/png`. Jangan memakai bucket publik `Soalku-project`.
2. Terapkan V15 dengan Flyway setelah review/commit pengguna. Periksa `flyway_schema_history`; jangan mengubah checksum/migrasi lama.
3. Di environment **server backend** (bukan frontend/VITE, Git, atau chat), set:
   ```
   MATERIAL_STORAGE_PROVIDER=SUPABASE
   SUPABASE_STORAGE_URL=https://mapnncqfmcoqlgngwrhw.supabase.co
   SUPABASE_STORAGE_BUCKET=materi-private
   SUPABASE_STORAGE_KEY=<Supabase secret server-only atau legacy service_role JWT>
   MATERIAL_STORAGE_MAX_OWNER_BYTES=104857600
   ```
   Kuota sumber modul default 100 MiB per siswa dan maksimal 5 reservasi pending; operator dapat mengubah kuota melalui env. Bucket juga memuat PNG ekstraksi, sehingga ukuran objek maksimal 25 MB, sementara file asli diverifikasi maksimal 10 MiB saat dikaitkan.
   Simpan secret hanya di secret manager runtime. Secret ini memiliki akses proyek luas; batasi akses operator, dan rotasi jika bocor. Jangan menyalin ke aplikasi browser. Mode SUPABASE tidak memiliki fallback diam-diam ke disk jika Storage tidak tersedia.
4. Deploy backend lebih dulu, periksa health, kemudian deploy frontend. Uji PDF dan DOCX pada akun siswa SMA, termasuk berkas >4.5 MB, reload/cross-device, unduh checksum, isolasi akun, kegagalan API, dan penghapusan (verifikasi objek fisik setelah TTL).
5. Materi lama yang hanya menyimpan ringkasan/soal tidak dapat dikembalikan menjadi PDF/DOCX asli. Pemilik perlu mengunggah ulang sumbernya. Jangan merekonstruksi dokumen dari hasil AI dan mengklaim sebagai sumber asli.

## Rollback
U15 menolak rollback apabila ada catatan sumber cloud atau materi SUPABASE. Jangan menghapus bucket atau ledger untuk memaksa rollback; pertahankan data dan rencanakan pemindahan secara terverifikasi.

## Complete private backup (DB + Storage)

The original `scripts/backup-supabase-private.sh` is DB-only. For a complete backup use `scripts/backup-supabase-complete.sh` with the existing `soalku_backup` PostgreSQL service, private destination and public age recipient; set `SOALKU_BACKUP_STORAGE_URL`, `SOALKU_BACKUP_STORAGE_BUCKET`, and a server-only `SOALKU_BACKUP_STORAGE_KEY` through a secure environment. Use the dedicated private material bucket (not a dataset bucket). Pause all app writers, upload sessions and workers, then explicitly set `SOALKU_BACKUP_WRITERS_PAUSED=yes`. DB and Storage cannot be atomically snapshotted across services. Both archives must succeed before the completed directory is published; there are no plaintext dump/object files.

Verify ciphertext checksums with `shasum -a 256 -c SHA256SUMS` from that directory. Use your locally protected age identity to pipe decrypted Storage into `python3 scripts/storage-backup.py --verify`; this verifies each size/hash against the encrypted manifest without extracting. Validate the DB archive with `age -d -i /path/to/private-identity database.dump.age | pg_restore --list`. Keep backups offline/private and retain according to the owner's policy. Restore drill: restore into a separate test DB/schema and separate private bucket, verify all DB storage references against restored object keys/hash, test read/download and the approval flow, then destroy the test environment according to policy. Do not restore over production or claim production recovery has been tested from checksums alone.
