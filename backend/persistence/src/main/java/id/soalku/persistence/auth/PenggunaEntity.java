package id.soalku.persistence.auth;

import java.time.Instant;
import id.soalku.core.JenjangSiswa;
import id.soalku.core.Role;
import jakarta.persistence.*;

@Entity
@Table(name = "pengguna")
public class PenggunaEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 150)
    private String nama;
    @Column(nullable = false, length = 254)
    private String email;
    @Column(name = "password_hash", nullable = false, length = 255)
    private String passwordHash;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Role role;
    @Enumerated(EnumType.STRING)
    @Column(name = "jenjang_siswa", length = 3)
    private JenjangSiswa jenjangSiswa;
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "token_version", nullable = false)
    private long tokenVersion;
    @Column(name="guru_verifikasi", nullable=false, length=10, updatable=false)
    private String guruVerifikasi="PENDING";

    protected PenggunaEntity() { }

    public PenggunaEntity(String nama, String email, String passwordHash, Role role) {
        this(nama, email, passwordHash, role, null);
    }

    public PenggunaEntity(String nama, String email, String passwordHash, Role role, JenjangSiswa jenjangSiswa) {
        this.nama = nama;
        this.email = email;
        this.passwordHash = passwordHash;
        this.role = role;
        this.jenjangSiswa = jenjangSiswa;
    }

    public String getGuruVerifikasi() { return guruVerifikasi; }
    public long getTokenVersion() { return tokenVersion; }
    public Long getId() { return id; }
    public String getNama() { return nama; }
    public String getEmail() { return email; }
    public String getPasswordHash() { return passwordHash; }
    public Role getRole() { return role; }
    public JenjangSiswa getJenjangSiswa() { return jenjangSiswa; }
}
