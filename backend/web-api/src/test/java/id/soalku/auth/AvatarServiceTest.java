package id.soalku.auth;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AvatarServiceTest {
    static String jpeg(int width, int height, Color color) throws Exception {
        var image = new BufferedImage(width,height,BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        try { g.setColor(color); g.fillRect(0,0,width,height); } finally { g.dispose(); }
        var bytes = new ByteArrayOutputStream();
        try (var output = new MemoryCacheImageOutputStream(bytes)) {
            assertTrue(ImageIO.write(image,"jpeg",output)); output.flush();
        }
        return AvatarService.PREFIX + Base64.getEncoder().encodeToString(bytes.toByteArray());
    }

    @Test void normalizedJpegCanBeDecodedAndRetainsDimensions() throws Exception {
        byte[] normalized=AvatarService.normalize(jpeg(160,60,Color.RED));
        assertTrue(normalized.length <= AvatarService.MAX_BYTES);
        var image=ImageIO.read(new ByteArrayInputStream(normalized));
        assertEquals(160,image.getWidth());assertEquals(60,image.getHeight());
    }

    @Test void malformedAndOversizedImagesAreRejected() throws Exception {
        for(String value : new String[]{null,"","data:image/svg+xml;base64,PHN2Zz4=",AvatarService.PREFIX+"bad!",
                AvatarService.PREFIX+"AA==",AvatarService.PREFIX+"/9j/2Q==",AvatarService.PREFIX+"A".repeat(90000),jpeg(161,10,Color.BLUE)}) {
            AuthFailure failure=assertThrows(AuthFailure.class,()->AvatarService.normalize(value));
            assertEquals("INVALID_AVATAR",failure.code());
        }
    }
}
