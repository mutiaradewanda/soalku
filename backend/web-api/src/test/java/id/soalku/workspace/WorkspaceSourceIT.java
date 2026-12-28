package id.soalku.workspace;

import com.fasterxml.jackson.databind.*;
import id.soalku.auth.JwtService;
import id.soalku.core.*;
import id.soalku.material.MaterialStorage;
import id.soalku.persistence.auth.*;
import java.io.*;
import java.security.MessageDigest;
import java.sql.DriverManager;
import java.util.*;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.font.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.MediaType;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest @AutoConfigureMockMvc @ActiveProfiles("test")
class WorkspaceSourceIT {
    private static final String SCHEMA="soalku_it_source_"+UUID.randomUUID().toString().replace("-","");
    private static final String SECRET;
    static {var key=new byte[32];new java.security.SecureRandom().nextBytes(key);SECRET=Base64.getEncoder().encodeToString(key);}
    @Autowired MockMvc http; @Autowired ObjectMapper json; @Autowired JdbcTemplate jdbc;
    @Autowired PenggunaRepository users; @Autowired JwtService jwt; @Autowired WorkspaceSourceService sources;
    @MockitoBean MaterialStorage storage;
    String token,other,mentor;
    @DynamicPropertySource static void config(DynamicPropertyRegistry p) {
        p.add("spring.datasource.url",WorkspaceSourceIT::url);p.add("spring.datasource.username",WorkspaceSourceIT::user);p.add("spring.datasource.password",WorkspaceSourceIT::password);
        p.add("spring.datasource.hikari.schema",()->SCHEMA);p.add("spring.flyway.default-schema",()->SCHEMA);p.add("spring.jpa.properties.hibernate.default_schema",()->SCHEMA);
        p.add("soalku.jwt.secret",()->SECRET);
    }
    static String url(){String value=System.getenv("SOALKU_TEST_DATABASE_URL");if(value==null||!value.matches("jdbc:postgresql://(127\\.0\\.0\\.1|localhost):[0-9]+/[a-z0-9_]+_test"))throw new IllegalStateException("Only local test database");return value;}
    static String user(){return System.getenv().getOrDefault("SOALKU_TEST_DATABASE_USERNAME","soalku_test");}
    static String password(){return System.getenv().getOrDefault("SOALKU_TEST_DATABASE_PASSWORD","");}
    @AfterAll static void cleanup() throws Exception {try(var c=DriverManager.getConnection(url(),user(),password());var s=c.createStatement()){s.execute("DROP SCHEMA "+SCHEMA+" CASCADE");}}
    String account(Role role){var u=users.saveAndFlush(new PenggunaEntity("Fixture","source-"+UUID.randomUUID()+"@example.test","hash",role,role==Role.SISWA?JenjangSiswa.SMA:null));return jwt.issue(u.getId(),role).accessToken();}
    @BeforeEach void setup() throws Exception {
        token=account(Role.SISWA);other=account(Role.SISWA);mentor=account(Role.MENTOR);
        when(storage.provider()).thenReturn("SUPABASE");
        when(storage.signedUpload(anyString())).thenAnswer(i->"https://fixture.supabase.co/storage/v1/object/upload/sign/materi-private/"+i.getArgument(0)+"?token=upload");
        when(storage.signedDownload(anyString())).thenAnswer(i->"https://fixture.supabase.co/storage/v1/object/sign/materi-private/"+i.getArgument(0)+"?token=download");
    }
    String meta(String name,byte[] bytes) throws Exception {
        return json.createObjectNode().put("name",name).put("size",bytes.length)
                .put("sha256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))).toString();
    }
    String root(long id){return "/api/siswa/modul/"+id;}
    JsonNode reserve(long module,String name,byte[] bytes) throws Exception {
        return json.readTree(http.perform(post(root(module)+"/source/upload-url").header("Authorization","Bearer "+token)
                .contentType(MediaType.APPLICATION_JSON).content(meta(name,bytes))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }
    String module(long id,String source){
        var value=json.createObjectNode().put("id",id).put("judul","Materi").put("tingkat","SMA").put("mataPelajaran","Matematika");
        value.putArray("bagianMateri");if(source!=null)value.putObject("sourceFile").put("id",source).put("name","forged.docx").put("size",1);
        return value.toString();
    }
    @Test void pdfAndDocxPersistForSmaWithVerifiedMetadataOwnerOnlyDownloadAndCleanup() throws Exception {
        for(var entry:Map.of("lesson.pdf",pdf(),"lesson.docx",docx()).entrySet()){
            long id=entry.getKey().endsWith(".pdf")?11:12;byte[] bytes=entry.getValue();
            JsonNode reservation=reserve(id,entry.getKey(),bytes);String source=reservation.path("id").asText();
            String key=jdbc.queryForObject("SELECT object_key FROM modul_berkas_sumber WHERE id=?::uuid",String.class,source);
            when(storage.read("SUPABASE",key,bytes.length)).thenReturn(bytes);
            http.perform(put(root(id)).header("Authorization","Bearer "+other).contentType(MediaType.APPLICATION_JSON).content(module(id,source))).andExpect(status().isNotFound());
            var saved=http.perform(put(root(id)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(module(id,source)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sourceFile.name").value(entry.getKey())).andExpect(jsonPath("$.sourceFile.size").value(bytes.length)).andReturn();
            assertFalse(saved.getResponse().getContentAsString().contains("object_key"));
            http.perform(put(root(id)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(module(id,null)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sourceFile.id").value(source));
            http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+token)).andExpect(status().isOk()).andExpect(jsonPath("$[0].sourceFile.id").value(source));
            http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+other)).andExpect(status().isNotFound());
            http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+mentor)).andExpect(status().isForbidden());
            http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+token)).andExpect(status().isOk()).andExpect(jsonPath("$.url").isString());
            http.perform(delete(root(id)).header("Authorization","Bearer "+token)).andExpect(status().isNoContent());
            http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+token)).andExpect(status().isNotFound());
            assertEquals("DELETE_PENDING",jdbc.queryForObject("SELECT status FROM modul_berkas_sumber WHERE id=?::uuid",String.class,source));
            jdbc.update("UPDATE modul_berkas_sumber SET expires_at=now()-interval '1 minute' WHERE id=?::uuid",source);
            sources.cleanExpired();verify(storage).deleteCloudObject(key);
            assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM modul_berkas_sumber WHERE id=?::uuid",Integer.class,source));
        }
    }
    @Test void largePdfDraftSurvivesAiFailureAndCannotBeResurrectedAfterDelete() throws Exception {
        long id=41;byte[] bytes=largePdf();
        assertTrue(bytes.length>4_500_000&&bytes.length<=10*1024*1024,"fixture must exceed the Vercel body limit");
        String source=reserve(id,"large.pdf",bytes).path("id").asText();
        String key=jdbc.queryForObject("SELECT object_key FROM modul_berkas_sumber WHERE id=?::uuid",String.class,source);
        when(storage.read("SUPABASE",key,bytes.length)).thenReturn(bytes);
        var draft=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(module(id,source));
        draft.put("status","DIEKSTRAK").put("bahasaPengantar","INDONESIA");
        http.perform(put(root(id)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(draft.toString()))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DIEKSTRAK"))
            .andExpect(jsonPath("$.sourceFile.size").value(bytes.length));
        // No AI success is necessary to list or retrieve the persisted PDF.
        http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+token))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("DIEKSTRAK"));
        http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+other))
            .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+token)).andExpect(status().isOk());
        http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+other)).andExpect(status().isNotFound());
        http.perform(get(root(id)+"/source/download-url").header("Authorization","Bearer "+mentor)).andExpect(status().isForbidden());
        var completed=draft.deepCopy().put("status","DIGENERATE");
        var section=completed.withArray("bagianMateri").addObject().put("id",42).put("materiId",id).put("judulBagian","Persamaan");
        var question=section.putArray("generatedSoal").addObject().put("id",4201).put("bagianMateriId",42)
            .put("pertanyaan","Berapa hasil 2 + 2?").put("tingkatKesulitan","MUDAH");
        var options=question.putArray("opsi");
        for(int i=0;i<5;i++)options.addObject().put("label",String.valueOf((char)('A'+i))).put("teks",String.valueOf(4+i)).put("isBenar",i==0);
        http.perform(put(root(id)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(completed.toString()))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DIGENERATE")).andExpect(jsonPath("$.sourceFile.id").value(source))
            .andExpect(jsonPath("$.bagianMateri[0].generatedSoal[0].pertanyaan").value("Berapa hasil 2 + 2?"));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM modul_berkas_sumber WHERE id=?::uuid AND status='ATTACHED'",Integer.class,source));
        http.perform(delete(root(id)).header("Authorization","Bearer "+token)).andExpect(status().isNoContent());
        http.perform(put(root(id)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(completed.toString()))
            .andExpect(status().isConflict());
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM modul_belajar_pribadi WHERE id=?",Integer.class,id));
    }
    @Test void mismatchAndStorageOutageDoNotCreateModule() throws Exception {
        byte[] bytes=docx();var reservation=reserve(21,"lesson.docx",bytes);String source=reservation.path("id").asText();
        String key=jdbc.queryForObject("SELECT object_key FROM modul_berkas_sumber WHERE id=?::uuid",String.class,source);
        when(storage.read("SUPABASE",key,bytes.length)).thenReturn(new byte[bytes.length]);
        http.perform(put(root(21)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(module(21,source))).andExpect(status().isBadRequest());
        when(storage.read("SUPABASE",key,bytes.length)).thenThrow(new IOException("fixture offline"));
        http.perform(put(root(21)).header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(module(21,source))).andExpect(status().isServiceUnavailable());
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM modul_belajar_pribadi WHERE id=21",Integer.class));
    }
    @Test void cloudUnavailableAndNonStudentCannotReserve() throws Exception {
        byte[] bytes=docx();
        http.perform(post(root(31)+"/source/upload-url").header("Authorization","Bearer "+mentor).contentType(MediaType.APPLICATION_JSON).content(meta("lesson.docx",bytes))).andExpect(status().isForbidden());
        when(storage.provider()).thenReturn("LOCAL");
        http.perform(post(root(31)+"/source/upload-url").header("Authorization","Bearer "+token).contentType(MediaType.APPLICATION_JSON).content(meta("lesson.docx",bytes))).andExpect(status().isServiceUnavailable());
    }
    static byte[] largePdf() throws Exception {
        var image=new java.awt.image.BufferedImage(1600,1200,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var random=new Random(16);
        for(int y=0;y<image.getHeight();y++)for(int x=0;x<image.getWidth();x++)image.setRGB(x,y,random.nextInt());
        try(var doc=new PDDocument();var out=new ByteArrayOutputStream()){
            var page=new PDPage();doc.addPage(page);
            var picture=org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory.createFromImage(doc,image);
            try(var stream=new PDPageContentStream(doc,page)){
                stream.beginText();stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),12);
                stream.newLineAtOffset(20,700);stream.showText("Materi matematika untuk pelajar SMA.");stream.endText();
                stream.drawImage(picture,20,400,160,120);
            }
            doc.save(out);return out.toByteArray();
        }
    }
    static byte[] docx() throws Exception {try(var doc=new XWPFDocument();var out=new ByteArrayOutputStream()){doc.createParagraph().createRun().setText("Materi matematika untuk pelajar SMA.");doc.write(out);return out.toByteArray();}}
    static byte[] pdf() throws Exception {try(var doc=new PDDocument();var out=new ByteArrayOutputStream()){var page=new PDPage();doc.addPage(page);try(var stream=new PDPageContentStream(doc,page)){stream.beginText();stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),12);stream.newLineAtOffset(20,700);stream.showText("Materi matematika untuk pelajar SMA.");stream.endText();}doc.save(out);return out.toByteArray();}}
}
