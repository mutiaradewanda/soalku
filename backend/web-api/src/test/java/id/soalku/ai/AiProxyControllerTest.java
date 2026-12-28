package id.soalku.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class AiProxyControllerTest {

    @Test
    void scannedPdfOcrValidatesAndReturnsOnlyTranscribedText() throws IOException {
        var proxy=org.mockito.Mockito.mock(AiProxyService.class);
        var controller=new AiProxyController(proxy);
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").subject("11").build();
        var buffer=new java.io.ByteArrayOutputStream();
        try(var pdf=new org.apache.pdfbox.pdmodel.PDDocument()){
            pdf.addPage(new org.apache.pdfbox.pdmodel.PDPage());pdf.save(buffer);
        }
        String encoded=java.util.Base64.getEncoder().encodeToString(buffer.toByteArray());
        var output=new com.fasterxml.jackson.databind.ObjectMapper().createObjectNode().put("teks","  Fotosintesis  ");
        org.mockito.Mockito.when(proxy.extractMaterial(org.mockito.ArgumentMatchers.eq(11L),org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.eq(encoded))).thenReturn(output);
        assertThat(controller.ocrPdf(jwt,new AiProxyController.OcrRequest(encoded)).getBody().get("teks")).isEqualTo("Fotosintesis");
        assertThatThrownBy(()->controller.ocrPdf(jwt,new AiProxyController.OcrRequest("bm90LXBkZg=="))).isInstanceOf(GenerationFailure.class);
    }

    @Test
    void returns503WhenGeminiNotConfigured() {
        var props = new GeminiProperties("", "gemini-2.5-flash",
                URI.create("http://127.0.0.1:8080/v1beta/"), Duration.ofSeconds(5), 5);
        var controller = new AiProxyController(new AiProxyService(props));
        var jwt = Jwt.withTokenValue("tok").header("alg", "none").subject("11").build();

        assertThatThrownBy(() -> controller.generateForMentor(jwt,
                new AiProxyController.MentorGenerateRequest("Materi sel", "Biologi", "SMA", "Sel", 5)))
                .isInstanceOf(GenerationFailure.class)
                .satisfies(ex -> assertThat(((GenerationFailure) ex).status).isEqualTo(503));
    }

    @Test
    void proxiesMentorGenerateAgainstLocalGeminiServer() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try {
            server.createContext("/v1beta/models/gemini-2.5-flash:generateContent", exchange -> {
                byte[] body = """
                        {
                          "candidates": [{
                            "content": {
                              "parts": [{
                                "text": "{\\"soal\\":[{\\"pertanyaan\\":\\"Fungsi mitokondria?\\",\\"tingkatKesulitan\\":\\"SEDANG\\",\\"opsi\\":[{\\"label\\":\\"A\\",\\"teks\\":\\"Respirasi sel\\",\\"isBenar\\":true}],\\"pembahasan\\":\\"Menghasilkan ATP\\",\\"tipsAdaptif\\":\\"Ingat power house\\"}]}"
                              }]
                            }
                          }]
                        }
                        """.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var out = exchange.getResponseBody()) {
                    out.write(body);
                }
            });
            server.start();

            var baseUri = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta/");
            var props = new GeminiProperties("test-key", "gemini-2.5-flash", baseUri, Duration.ofSeconds(5), 5);
            var controller = new AiProxyController(new AiProxyService(props));
            var jwt = Jwt.withTokenValue("tok").header("alg", "none").subject("11").build();

            var response = controller.generateForMentor(jwt,
                    new AiProxyController.MentorGenerateRequest("Mitokondria menghasilkan ATP.", "Biologi", "SMA", "Sel", 1));

            assertThat(response.getStatusCode().value()).isEqualTo(200);
            assertThat(response.getBody().path("soal").get(0).path("pertanyaan").asText())
                    .isEqualTo("Fungsi mitokondria?");
        } finally {
            server.stop(0);
        }
    }
}
