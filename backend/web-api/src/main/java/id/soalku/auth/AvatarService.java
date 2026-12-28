package id.soalku.auth;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AvatarService {
    private static final Logger log = LoggerFactory.getLogger(AvatarService.class);
    static final String PREFIX = "data:image/jpeg;base64,";
    static final int MAX_BYTES = 65536;
    static final int MAX_DATA_URL = PREFIX.length() + 4 * ((MAX_BYTES + 2) / 3);
    private final JdbcTemplate jdbc;

    AvatarService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public record Avatar(String avatarDataUrl) {}
    public record Upload(String dataUrl, boolean legacyImport) {}

    public String get(long userId) {
        return jdbc.query("SELECT gambar FROM foto_profil WHERE pengguna_id=?", (row, n) -> row.getBytes(1), userId)
                .stream().findFirst().map(AvatarService::dataUrl).orElse(null);
    }

    @Transactional(timeout=10)
    public Avatar save(long userId, String input, boolean legacyImport) {
        byte[] jpeg = normalize(input);
        if (legacyImport) {
            int inserted = jdbc.update("INSERT INTO foto_profil(pengguna_id,gambar) VALUES (?,?) ON CONFLICT(pengguna_id) DO NOTHING",userId,jpeg);
            if (inserted == 0) throw new AuthFailure(HttpStatus.CONFLICT,"AVATAR_ALREADY_EXISTS","Foto akun sudah tersedia di server. Muat ulang profil sebelum menggantinya.");
        } else {
            jdbc.update("""
                    INSERT INTO foto_profil(pengguna_id,gambar) VALUES (?,?)
                    ON CONFLICT(pengguna_id) DO UPDATE SET gambar=EXCLUDED.gambar,updated_at=CURRENT_TIMESTAMP
                    """, userId, jpeg);
        }
        log.atInfo().addKeyValue("event","profile.avatar.saved").addKeyValue("user_id",userId).log("Profile avatar saved");
        return new Avatar(dataUrl(jpeg));
    }

    @Transactional(timeout=10)
    public void remove(long userId) {
        jdbc.update("DELETE FROM foto_profil WHERE pengguna_id=?", userId);
        log.atInfo().addKeyValue("event","profile.avatar.removed").addKeyValue("user_id",userId).log("Profile avatar removed");
    }

    private static String dataUrl(byte[] jpeg) { return PREFIX + Base64.getEncoder().encodeToString(jpeg); }

    static byte[] normalize(String input) {
        if (input == null || input.length() > MAX_DATA_URL || !input.startsWith(PREFIX)) throw invalid();
        try {
            byte[] bytes = Base64.getDecoder().decode(input.substring(PREFIX.length()));
            if (bytes.length < 4 || bytes.length > MAX_BYTES || (bytes[0]&255)!=255 || (bytes[1]&255)!=216
                    || (bytes[bytes.length-2]&255)!=255 || (bytes[bytes.length-1]&255)!=217) throw invalid();
            try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers = ImageIO.getImageReaders(stream);
                if (!readers.hasNext()) throw invalid();
                var reader = readers.next();
                try {
                    if (!"JPEG".equalsIgnoreCase(reader.getFormatName())) throw invalid();
                    reader.setInput(stream, true, true);
                    int width=reader.getWidth(0), height=reader.getHeight(0);
                    if (width < 1 || height < 1 || width > 160 || height > 160) throw invalid();
                    boolean[] warning = {false};
                    reader.addIIOReadWarningListener((source, message) -> warning[0]=true);
                    BufferedImage image = reader.read(0);
                    if (image == null || warning[0]) throw invalid();
                    // A new RGB raster and JPEG encode discard original EXIF, comments and embedded data.
                    var rgb = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
                    var graphics = rgb.createGraphics();
                    try { graphics.setColor(Color.WHITE); graphics.fillRect(0,0,width,height); graphics.drawImage(image,0,0,null); }
                    finally { graphics.dispose(); }
                    var buffer = new ByteArrayOutputStream();
                    try (var output = new MemoryCacheImageOutputStream(buffer)) {
                        if (!ImageIO.write(rgb, "jpeg", output)) throw invalid();
                        output.flush();
                    }
                    byte[] normalized = buffer.toByteArray();
                    if (normalized.length == 0 || normalized.length > MAX_BYTES) throw invalid();
                    return normalized;
                } finally { reader.dispose(); }
            }
        } catch (IOException | IllegalArgumentException failure) {
            throw invalid();
        }
    }

    private static AuthFailure invalid() {
        return new AuthFailure(HttpStatus.BAD_REQUEST, "INVALID_AVATAR", "Foto harus berupa JPEG valid, maksimal 160 × 160 piksel dan 64 KB.");
    }
}
