package id.soalku.auth;

import id.soalku.core.Role;
import id.soalku.persistence.auth.PenggunaEntity;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ProfileService {
    public record Profile(@Size(max=100) String identitas, @Size(max=5) String jenjang, @Size(max=80) String kelas,
            @Size(max=150) String namaOrtu, @Size(max=254) String kontak, @Size(max=150) String mapel,
            Boolean waliKelas, @Size(max=80) String kelasWali, Boolean guruMapel, @Size(max=150) String mapelAjar) {}
    private final JdbcTemplate jdbc;
    ProfileService(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public Profile get(long id) {
        return jdbc.query("SELECT * FROM profil_pengguna WHERE pengguna_id=?", (r,n) -> new Profile(r.getString("identitas"),r.getString("jenjang"),r.getString("kelas"),r.getString("nama_ortu"),r.getString("kontak"),r.getString("mapel"),r.getBoolean("wali_kelas"),r.getString("kelas_wali"),r.getBoolean("guru_mapel"),r.getString("mapel_ajar")),id).stream().findFirst().orElse(null);
    }
    public Long findIdentity(String identity, Role role) {
        return jdbc.query("SELECT pengguna_id FROM profil_pengguna WHERE jenis=? AND lower(identitas)=lower(?)",(r,n)->r.getLong(1),role.name(),identity).stream().findFirst().orElse(null);
    }
    public Profile save(PenggunaEntity user, Profile p) {
        boolean mentor = user.getRole()==Role.MENTOR;
        if(mentor) {
            // Serialize profile edits with the review operator transaction.
            String status=jdbc.queryForObject("SELECT guru_verifikasi FROM pengguna WHERE id=? FOR UPDATE",String.class,user.getId());
            if("VERIFIED".equals(status)) {
                Profile previous=get(user.getId());
                if(previous==null||!java.util.Objects.equals(clean(previous.identitas()),clean(p.identitas())))
                    throw new AuthFailure(HttpStatus.CONFLICT,"VERIFIED_IDENTITY_LOCKED","Hubungi pengelola untuk mengubah identitas guru terverifikasi.");
            }
        }
        String level = mentor ? p.jenjang() : user.getJenjangSiswa().name();
        if(level==null || !level.matches(mentor?"SD|SMP|SMA|SEMUA":"SD|SMP|SMA") || (!mentor && p.jenjang()!=null && !level.equals(p.jenjang())))
            throw new AuthFailure(HttpStatus.BAD_REQUEST,"INVALID_PROFILE","Jenjang profil tidak sesuai akun.");
        String grade = clean(mentor?p.kelasWali():p.kelas());
        if(grade!=null && !level.equals("SEMUA")) {
            var match=java.util.regex.Pattern.compile("\\b(1[0-2]|[1-9])\\b").matcher(grade);
            if(!match.find()) throw new AuthFailure(HttpStatus.BAD_REQUEST,"INVALID_PROFILE","Kelas profil tidak valid.");
            int n=Integer.parseInt(match.group(1));
            if((level.equals("SD") && n>6)||(level.equals("SMP")&&(n<7||n>9))||(level.equals("SMA")&&n<10))
                throw new AuthFailure(HttpStatus.BAD_REQUEST,"INVALID_PROFILE","Kelas tidak sesuai jenjang.");
        }
        try {
            jdbc.update("""
                INSERT INTO profil_pengguna(pengguna_id,jenis,identitas,jenjang,kelas,nama_ortu,kontak,mapel,wali_kelas,kelas_wali,guru_mapel,mapel_ajar)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(pengguna_id) DO UPDATE SET
                identitas=EXCLUDED.identitas,jenjang=EXCLUDED.jenjang,kelas=EXCLUDED.kelas,nama_ortu=EXCLUDED.nama_ortu,kontak=EXCLUDED.kontak,mapel=EXCLUDED.mapel,wali_kelas=EXCLUDED.wali_kelas,kelas_wali=EXCLUDED.kelas_wali,guru_mapel=EXCLUDED.guru_mapel,mapel_ajar=EXCLUDED.mapel_ajar,updated_at=CURRENT_TIMESTAMP
                """, user.getId(),user.getRole().name(),clean(p.identitas()),level,mentor?null:grade,mentor?null:clean(p.namaOrtu()),mentor?null:clean(p.kontak()),mentor?clean(p.mapel()):null,mentor&&Boolean.TRUE.equals(p.waliKelas()),mentor?grade:null,mentor&&Boolean.TRUE.equals(p.guruMapel()),mentor?clean(p.mapelAjar()):null);
        } catch(DataIntegrityViolationException e) { throw new AuthFailure(HttpStatus.CONFLICT,"IDENTITY_REGISTERED","Identitas sudah terdaftar atau profil tidak valid."); }
        return get(user.getId());
    }
    private static String clean(String s) {return s==null||s.isBlank()?null:s.strip();}
}
