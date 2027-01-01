package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.ai.GeminiProperties;
import id.soalku.extraction.DocumentExtractor;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.font.*;
import org.junit.jupiter.api.Test;
import static id.soalku.ai.agent.AgentDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class AgentDocumentToolsTest {
    private static final ObjectMapper JSON=new ObjectMapper();
    private static final Duration TIME=Duration.ofSeconds(3);
    private static byte[] pdf(int pages,boolean text) throws Exception {
        try(var doc=new PDDocument(); var output=new ByteArrayOutputStream()) {
            for(int i=0;i<pages;i++) {
                var page=new PDPage();doc.addPage(page);
                if(text) try(var stream=new PDPageContentStream(doc,page)) {
                    stream.beginText();stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),12);
                    stream.newLineAtOffset(50,700);stream.showText("Klorofil menyerap cahaya.");stream.endText();
                }
            }
            doc.save(output);return output.toByteArray();
        }
    }
    private static String sha256(byte[] b) throws Exception { return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(b)); }
    private static AgentDocumentTools.SourceStore store(Source source,byte[] contents) {
        return new AgentDocumentTools.SourceStore() {
            public Source metadata(long owner,String id,Duration remaining) { assertEquals(7,owner); assertEquals("source-1",id); return source; }
            public byte[] read(long owner,String id,int maximum,Duration remaining) { assertEquals(7,owner);assertEquals("source-1",id);assertTrue(maximum>=contents.length);return contents; }
        };
    }
    private static AgentGeminiClient client(AgentGeminiClient.Transport transport) {
        return new AgentGeminiClient(new GeminiProperties("fake-key","gemini-3.1-flash-lite",URI.create("https://generativelanguage.googleapis.com/v1beta/"),TIME,1),transport);
    }
    @Test void extractsActualPdfAndGeneratesBoundedDraftFromExtractedText() throws Exception {
        byte[] file=pdf(1,true);
        Source source=new Source("source-1",7,"material.pdf",file.length,1,sha256(file));
        var ctx=AgentOrchestratorTest.context();
        var client=client((u,k,b,t)->{
            try {
                var request=JSON.readTree(b);
                assertTrue(request.at("/contents/0/parts/0/text").asText().contains("Klorofil menyerap cahaya."));
                var output=JSON.writeValueAsString(Map.of("questions",List.of(Map.of(
                        "text","Apa fungsi klorofil?","options",List.of("Menyerap cahaya","Suara","Garam","Batu","Pasir"),"answerIndex",0,
                        "explanation","Klorofil menyerap cahaya.","sectionId","section-1","sourceQuote","Klorofil menyerap cahaya",
                        "level","SMA","subject","Biologi","topic","Fotosintesis"))));
                var response=JSON.writeValueAsBytes(Map.of("candidates",List.of(Map.of("finishReason","STOP","content",Map.of("role","model","parts",List.of(Map.of("text",output)))))));
                return new AgentGeminiClient.Reply(200,response);
            }catch(Exception e){throw new AssertionError(e);}
        });
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,file),client,(c,d,s,r)->fail("Must not save automatically"));
        var sections=tools.extractLocal(ctx,tools.readSource(ctx,TIME),TIME);
        assertEquals("section-1",sections.getFirst().id());assertTrue(sections.getFirst().text().contains("Klorofil menyerap cahaya."));
        var questions=tools.generate(ctx,sections,TIME);
        assertEquals("Apa fungsi klorofil?",questions.getFirst().text());
        assertTrue(AgentToolRegistry.validate(ctx.target(),sections,questions).isEmpty());
    }
    @Test void realLargeTextPdfUsesLocalEvenForFirstOcrRequest() throws Exception {
        byte[] file;
        try(var doc=org.apache.pdfbox.Loader.loadPDF(pdf(1,true)); var output=new ByteArrayOutputStream()) {
            // Embed an inert, uncompressed stream to exceed the OCR byte cap without removing the text.
            var padding=new org.apache.pdfbox.pdmodel.common.PDStream(doc);
            try(var stream=padding.createOutputStream()) { stream.write(new byte[4*1024*1024]); }
            doc.getDocumentCatalog().getCOSObject().setItem(org.apache.pdfbox.cos.COSName.getPDFName("QAStream"),padding);
            doc.save(output);file=output.toByteArray();
        }
        assertTrue(file.length>3*1024*1024 && file.length<10*1024*1024);
        var source=new Source("source-1",7,"large-text.pdf",file.length,1,sha256(file));
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,file),
                client((u,k,b,t)->{throw new AssertionError("Readable PDF must not be sent to Gemini OCR");}),(c,d,s,r)->{});
        var session=new AgentToolRegistry(tools).open(AgentOrchestratorTest.context(),2);
        session.execute(AgentOrchestratorTest.call("read_source",Map.of("sourceId","source-1")),TIME);
        var result=session.execute(AgentOrchestratorTest.call("extract_text",Map.of("sourceId","source-1","mode","OCR")),TIME);
        assertEquals("LOCAL",result.path("mode").asText());
        assertEquals("TEXT_AVAILABLE",result.path("quality").asText());
    }

    @Test void ocrCannotSendPdfOverPageLimitEvenIfMetadataIsFalse() throws Exception {
        byte[] file=pdf(31,false); Source source=new Source("source-1",7,"material.pdf",file.length,1,sha256(file));
        AtomicInteger calls=new AtomicInteger();
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,file),client((u,k,b,t)->{calls.incrementAndGet();throw new AssertionError();}),(c,d,s,r)->{});
        var error=assertThrows(AgentFailure.class,()->tools.extractOcr(AgentOrchestratorTest.context(),source,TIME));
        assertEquals("OCR_LIMIT",error.code()); assertEquals(0,calls.get());
    }
    @Test void localEmptyPdfThenOcrReturnsVerifiedPageReferences() throws Exception {
        byte[] file;
        try(var doc=new PDDocument();var output=new ByteArrayOutputStream()) {
            var page=new PDPage();doc.addPage(page);
            var image=new java.awt.image.BufferedImage(3300,3500,java.awt.image.BufferedImage.TYPE_BYTE_GRAY);
            var g=image.createGraphics();
            try {g.setColor(java.awt.Color.WHITE);g.fillRect(0,0,3300,3500);g.setColor(java.awt.Color.BLACK);g.drawString("Klorofil menyerap cahaya.",100,100);}
            finally {g.dispose();}
            var jpeg=org.apache.pdfbox.pdmodel.graphics.image.JPEGFactory.createFromImage(doc,image);
            try(var stream=new PDPageContentStream(doc,page)){stream.drawImage(jpeg,0,0,600,790);}
            doc.save(output);file=output.toByteArray();
        }
        assertTrue(file.length<3*1024*1024);
        Source source=new Source("source-1",7,"material.pdf",file.length,1,sha256(file));
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,file),client((u,k,b,t)->{
            try {
                var request=JSON.readTree(b);
                assertArrayEquals(file,Base64.getDecoder().decode(request.at("/contents/0/parts/0/inlineData/data").asText()));
                var response=JSON.writeValueAsBytes(Map.of("candidates",List.of(Map.of("finishReason","STOP","content",Map.of("role","model","parts",List.of(Map.of("text","{\"pages\":[{\"page\":1,\"text\":\"Klorofil menyerap cahaya.\"}]}")))))));
                return new AgentGeminiClient.Reply(200,response);
            } catch(Exception e){throw new AssertionError(e);}
        }),(c,d,s,r)->{});
        var ctx=AgentOrchestratorTest.context();
        assertTrue(tools.extractLocal(ctx,source,TIME).isEmpty());
        var noConsent=new RunContext(ctx.runId(),ctx.ownerId(),ctx.sourceId(),ctx.target(),false);
        assertEquals("OCR_CONSENT_REQUIRED",assertThrows(AgentFailure.class,()->tools.extractOcr(noConsent,source,TIME)).code());
        var extracted=tools.extractOcr(ctx,source,TIME);
        assertEquals("page-1",extracted.getFirst().id()); assertEquals("Klorofil menyerap cahaya.",extracted.getFirst().text());
    }

    @Test void rejectsByteReplacementEvenIfSizeAndMetadataMatch() throws Exception {
        byte[] original=pdf(1,true);
        byte[] modified=original.clone(); modified[modified.length-1]^=1;
        Source source=new Source("source-1",7,"material.pdf",original.length,1,sha256(original));
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,modified),
                client((u,k,b,t)->{throw new AssertionError("Model must not receive changed source");}),(c,d,s,r)->{});
        assertEquals("SOURCE_CHANGED",assertThrows(AgentFailure.class,()->tools.extractLocal(AgentOrchestratorTest.context(),source,TIME)).code());
    }

    @Test void ownedPlainTextCanBeUsedAsLocalSourceWithoutSendingItToOcr() throws Exception {
        byte[] file="Klorofil menyerap cahaya.".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        Source source=new Source("source-1",7,"notes.txt",file.length,0,sha256(file));
        var tools=new AgentDocumentTools(new DocumentExtractor(),store(source,file),
                client((u,k,b,t)->{throw new AssertionError("Local text should not call Gemini");}),(c,d,s,r)->{});
        var context=AgentOrchestratorTest.context();
        var session=new AgentToolRegistry(tools).open(context,2);
        var meta=session.execute(AgentOrchestratorTest.call("read_source",Map.of("sourceId","source-1")),TIME);
        assertEquals("TEXT",meta.path("format").asText());
        var extracted=session.execute(AgentOrchestratorTest.call("extract_text",Map.of("sourceId","source-1","mode","LOCAL")),TIME);
        assertEquals("TEXT_AVAILABLE",extracted.path("quality").asText());
        assertEquals("Klorofil menyerap cahaya.",tools.extractLocal(context,source,TIME).getFirst().text());
        assertEquals("OCR_LIMIT",assertThrows(AgentFailure.class,()->tools.extractOcr(context,source,TIME)).code());
    }
}
