package id.soalku.bimbingan;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static id.soalku.bimbingan.BimbinganDtos.*;

@Service
class BimbinganService {
    private static final int PAGE_SIZE = 50;
    private static final String TICKETS = """
            SELECT t.*, p.nama, p.email, r.siswa_id,
                   t.expired_at <= CURRENT_TIMESTAMP AS kedaluwarsa
              FROM tiket_bimbingan t
              JOIN pengguna p ON p.id = t.guru_id
              LEFT JOIN relasi_bimbingan r ON r.tiket_id = t.id
            """;

    private final JdbcTemplate jdbc;

    BimbinganService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public Tiket buat(long guru, Buat request) {
        String mapel = optional(request.mapelTiket());
        if (request.tipeTiket() == Tipe.GURU_MAPEL && mapel == null) {
            throw bad("Isi mata pelajaran untuk tiket guru mata pelajaran.");
        }
        UUID requestId = request.requestId() == null ? UUID.randomUUID() : request.requestId();
        String prefix = request.tipeTiket() == Tipe.WALI_KELAS ? "WALI" : "MAPEL";
        String kode = prefix + "-" + request.targetTingkat() + "-"
                + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase(Locale.ROOT);
        jdbc.update("""
                INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel,kelas,bab)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (id) DO NOTHING
                """, requestId, kode, guru, request.targetTingkat().name(), request.tipeTiket().name(),
                mapel, optional(request.kelasTiket()), optional(request.targetBab()));
        return jdbc.query(TICKETS + " WHERE t.id=? AND t.guru_id=?", this::tiket, requestId, guru)
                .stream().findFirst().orElseThrow(BimbinganService::notFound);
    }

    public List<Tiket> undangan(long guru, int page) {
        return jdbc.query(TICKETS + """
                 WHERE t.guru_id=? AND NOT t.dicabut
                 ORDER BY t.created_at DESC, t.id LIMIT ? OFFSET ?
                """, this::tiket, guru, PAGE_SIZE, offset(page));
    }

    public void cabut(long guru, UUID id) {
        if (jdbc.update("UPDATE tiket_bimbingan SET dicabut=TRUE WHERE id=? AND guru_id=?", id, guru) == 0) {
            throw notFound();
        }
    }

    public List<Tiket> guru(long siswa, int page) {
        return jdbc.query(TICKETS + """
                 WHERE r.siswa_id=? AND NOT t.dicabut ORDER BY r.created_at DESC, t.id LIMIT ? OFFSET ?
                """, this::tiket, siswa, PAGE_SIZE, offset(page));
    }

    @Transactional
    public Tiket hubungkan(long siswa, Hubungkan request) {
        checkTingkat(request.tingkat());
        checkStudentLevel(siswa, request.tingkat());
        String profilKelas = jdbc.query("SELECT kelas FROM profil_pengguna WHERE pengguna_id=? AND kelas IS NOT NULL",(r,n)->r.getString(1),siswa).stream().findFirst().orElse(null);
        if(profilKelas != null && !kelas(profilKelas).equals(kelas(request.kelas()))) throw bad("Kelas tidak sesuai profil siswa.");
        var locked = jdbc.query("SELECT id FROM tiket_bimbingan WHERE kode=? FOR UPDATE",
                (rs, row) -> rs.getObject("id", UUID.class), request.kode().strip().toUpperCase(Locale.ROOT));
        if (locked.isEmpty()) throw notFound();
        UUID id = locked.getFirst();
        Tiket tiket = jdbc.queryForObject(TICKETS + " WHERE t.id=?", this::tiket, id);
        Long pemakai = jdbc.query("SELECT siswa_id FROM relasi_bimbingan WHERE tiket_id=?",
                (rs, row) -> rs.getLong(1), id).stream().findFirst().orElse(null);
        if ("DICABUT".equals(tiket.status())) throw new ResponseStatusException(HttpStatus.CONFLICT,"Kode undangan telah dicabut.");
        if (pemakai != null && pemakai == siswa) return tiket;
        if (!"AKTIF".equals(tiket.status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Kode undangan sudah dipakai, dicabut, atau kedaluwarsa.");
        }
        if (!"SEMUA".equals(tiket.targetTingkat()) && !request.tingkat().name().equals(tiket.targetTingkat())) {
            throw bad("Kode undangan tidak sesuai dengan jenjang siswa.");
        }
        if (tiket.kelasTiket() != null && !kelas(tiket.kelasTiket()).equals(kelas(request.kelas()))) {
            throw bad("Kode undangan tidak sesuai dengan kelas siswa.");
        }
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,?,?)",
                id, siswa, request.tingkat().name(), request.kelas().strip());
        return jdbc.queryForObject(TICKETS + " WHERE t.id=?", this::tiket, id);
    }

    @Transactional
    public void putuskan(long siswa,String kode) {
        jdbc.update("UPDATE tiket_bimbingan t SET dicabut=TRUE WHERE t.kode=? AND EXISTS(SELECT 1 FROM relasi_bimbingan r WHERE r.tiket_id=t.id AND r.siswa_id=?)",kode.strip().toUpperCase(Locale.ROOT),siswa);
    }

    private void checkStudentLevel(long siswa, Tingkat tingkat) {
        var level = jdbc.query("SELECT jenjang_siswa FROM pengguna WHERE id=? AND role='SISWA' AND jenjang_siswa IS NOT NULL", (r,n)->r.getString(1), siswa).stream().findFirst().orElse(null);
        if(level==null || !level.equals(tingkat.name())) throw bad("Jenjang tidak sesuai akun siswa.");
    }

    @Transactional
    public void hasil(long siswa, String sesi, SimpanHasil request) {
        checkTingkat(request.tingkat());
        checkStudentLevel(siswa, request.tingkat());
        if (!sesi.matches("[a-zA-Z0-9_-]{1,90}") || request.totalBenar() > request.totalSoal()) {
            throw bad("Ringkasan hasil latihan tidak valid.");
        }
        // The legacy queue may retry a server-managed ID: never overwrite server results.
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM sesi_cbt_berwaktu WHERE siswa_id=? AND CAST(id AS text)=?)",Boolean.class,siswa,sesi))) return;
        jdbc.update("""
                INSERT INTO hasil_cbt_browser(siswa_id,id_sesi,tingkat,mode,mapel,topik,total_soal,total_benar)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (siswa_id,id_sesi) DO NOTHING
                """, siswa, sesi, request.tingkat().name(), request.mode().name(),
                request.mapel().strip(), request.topik().strip(), request.totalSoal(), request.totalBenar());
    }

    void hasilServer(long siswa, String sesi, SimpanHasil request) {
        jdbc.update("""
                INSERT INTO hasil_cbt_browser(siswa_id,id_sesi,tingkat,mode,mapel,topik,total_soal,total_benar)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (siswa_id,id_sesi) DO UPDATE SET tingkat=EXCLUDED.tingkat,mode=EXCLUDED.mode,mapel=EXCLUDED.mapel,topik=EXCLUDED.topik,total_soal=EXCLUDED.total_soal,total_benar=EXCLUDED.total_benar
                """, siswa, sesi, request.tingkat().name(), request.mode().name(), request.mapel(), request.topik(), request.totalSoal(), request.totalBenar());
    }

    public List<Hasil> riwayat(long siswa, int page) {
        return jdbc.query("""
                SELECT id_sesi, created_at, tingkat AS tingkat_hasil, mapel, topik, mode, total_soal, total_benar
                FROM hasil_cbt_browser WHERE siswa_id=?
                ORDER BY created_at DESC, id_sesi LIMIT ? OFFSET ?
                """, (rs, row) -> hasilRow(rs), siswa, PAGE_SIZE, offset(page));
    }

    @Transactional
    public void simpanCatatan(long guru, long siswa, String catatan) {
        int updated = jdbc.update("""
                INSERT INTO catatan_bimbingan(guru_id,siswa_id,catatan)
                SELECT ?,?,? WHERE EXISTS (
                    SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
                    WHERE t.guru_id=? AND r.siswa_id=? AND NOT t.dicabut
                ) ON CONFLICT (guru_id,siswa_id) DO UPDATE
                  SET catatan=EXCLUDED.catatan, diperbarui_at=CURRENT_TIMESTAMP
                """, guru, siswa, catatan.strip(), guru, siswa);
        if (updated == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Siswa tidak terhubung dengan guru ini.");
    }

    public List<Catatan> catatan(long siswa, int page) {
        return jdbc.query("""
                SELECT c.guru_id, p.nama, c.catatan, c.diperbarui_at
                  FROM catatan_bimbingan c JOIN pengguna p ON p.id=c.guru_id
                 WHERE c.siswa_id=? AND c.catatan<>'' AND EXISTS (
                   SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
                   WHERE r.siswa_id=c.siswa_id AND t.guru_id=c.guru_id AND NOT t.dicabut
                 ) ORDER BY c.diperbarui_at DESC, c.guru_id LIMIT ? OFFSET ?
                """, (rs, row) -> new Catatan(rs.getString("guru_id"), rs.getString("nama"),
                rs.getString("catatan"), rs.getTimestamp("diperbarui_at").toInstant()), siswa, PAGE_SIZE, offset(page));
    }

    private Hasil hasilRow(ResultSet rs) throws SQLException {
        int total = rs.getInt("total_soal");
        int benar = rs.getInt("total_benar");
        return new Hasil(rs.getString("id_sesi"), rs.getTimestamp("created_at").toInstant(),
                rs.getString("tingkat_hasil"), rs.getString("mapel"), rs.getString("topik"), rs.getString("mode"),
                total, benar, (int) Math.round(100.0 * benar / total));
    }

    public List<Siswa> siswa(long guru, int page) {
        return jdbc.query("""
                WITH relasi AS (
                    SELECT r.* , t.tipe, t.mapel
                    FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
                    WHERE t.guru_id=? AND NOT t.dicabut
                ), daftar AS (
                    SELECT DISTINCT ON (siswa_id) siswa_id, tingkat, kelas
                    FROM relasi ORDER BY siswa_id, created_at DESC, tiket_id LIMIT ? OFFSET ?
                )
                SELECT d.siswa_id, p.nama, d.tingkat, d.kelas, h.id_sesi, h.created_at,
                       h.tingkat AS tingkat_hasil, h.mapel, h.topik, h.mode, h.total_soal, h.total_benar, COALESCE(c.catatan, '') AS catatan
                FROM daftar d JOIN pengguna p ON p.id=d.siswa_id
                LEFT JOIN catatan_bimbingan c ON c.siswa_id=d.siswa_id AND c.guru_id=?
                LEFT JOIN LATERAL (
                    SELECT h.* FROM hasil_cbt_browser h
                    WHERE h.siswa_id=d.siswa_id AND EXISTS (
                        SELECT 1 FROM relasi r WHERE r.siswa_id=h.siswa_id AND r.tingkat=h.tingkat
                        AND r.created_at<=h.created_at AND (r.tipe='WALI_KELAS' OR lower(r.mapel)=lower(h.mapel))
                    )
                    ORDER BY h.created_at DESC, h.id_sesi
                ) h ON TRUE ORDER BY d.siswa_id, h.created_at DESC, h.id_sesi
                """, rs -> {
            var daftar = new LinkedHashMap<String, Siswa>();
            while (rs.next()) {
                String id = rs.getString("siswa_id");
                Siswa siswa = daftar.get(id);
                if (siswa == null) {
                    siswa = new Siswa(id, rs.getString("nama"), rs.getString("tingkat"),
                            rs.getString("kelas"), rs.getString("catatan"), new ArrayList<>());
                    daftar.put(id, siswa);
                }
                String sesi = rs.getString("id_sesi");
                if (sesi != null) {
                    siswa.riwayatPengerjaan().add(hasilRow(rs));
                }
            }
            return List.copyOf(daftar.values());
        }, guru, PAGE_SIZE, offset(page), guru);
    }

    private Tiket tiket(ResultSet rs, int row) throws SQLException {
        boolean dipakai = rs.getObject("siswa_id") != null;
        String status = rs.getBoolean("dicabut") ? "DICABUT"
                : dipakai ? "DIGUNAKAN" : rs.getBoolean("kedaluwarsa") ? "KEDALUWARSA" : "AKTIF";
        return new Tiket(rs.getObject("id", UUID.class), rs.getString("kode"), status,
                rs.getTimestamp("expired_at").toInstant(), rs.getString("nama"), rs.getString("email"),
                rs.getString("guru_id"), rs.getString("tingkat"), rs.getString("tipe"), rs.getString("mapel"),
                rs.getString("kelas"), rs.getString("bab"), dipakai ? 1 : 0);
    }

    private static void checkTingkat(Tingkat tingkat) {
        if (tingkat == Tingkat.SEMUA) throw bad("Pilih jenjang siswa SD, SMP, atau SMA.");
    }

    private static String kelas(String value) {
        return value.strip().toUpperCase(Locale.ROOT).replaceFirst(" (SD|SMP|SMA)$", "");
    }

    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static long offset(int page) {
        if (page < 0) throw bad("Halaman tidak valid.");
        return (long) page * PAGE_SIZE;
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Kode undangan tidak ditemukan.");
    }

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
