package id.soalku.bimbingan;

import java.time.Instant;
import java.time.Clock;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.ai.agent.AgentDraftService;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static id.soalku.bimbingan.TimedCbtDtos.*;

class PrivateExamTest {
    @Test void approvedAgentPackageCannotBeRelabeled(){
        var draftId=UUID.randomUUID();
        var drafts=mock(AgentDraftService.class);
        var jdbc=mock(JdbcTemplate.class);
        var snapshot=new AgentDraftService.ApprovedDraftSnapshot(draftId,1,UUID.randomUUID(),"SMA","Biologi","Fotosintesis","a".repeat(64),List.of());
        when(drafts.loadApprovedSnapshot(1L,draftId,1)).thenReturn(snapshot);
        var service=new PrivateExamService(jdbc,new ObjectMapper(),Clock.systemUTC(),drafts);
        var now=Instant.now();
        var wrongMapel=new PrivateExamService.Create(UUID.randomUUID(),BimbinganDtos.Tingkat.SMA,"Kimia","Fotosintesis","Ujian",now,now.plusSeconds(3600),15,null,"UJIAN",null,null,draftId,1);
        var wrongTopik=new PrivateExamService.Create(UUID.randomUUID(),BimbinganDtos.Tingkat.SMA,"Biologi","Genetika","Ujian",now,now.plusSeconds(3600),15,null,"UJIAN",null,null,draftId,1);
        for(var request:List.of(wrongMapel,wrongTopik)){
            var err=assertThrows(TimedCbtService.Failure.class,()->service.create(1L,request));
            assertTrue(err.getMessage().contains("draf agen"));
        }
        verify(jdbc,never()).update(anyString(),any(Object[].class));
    }

    @Test void privateKeysStayHiddenEvenAfterSubmissionUntilReleased(){
        var q=new Question(1,BimbinganDtos.Tingkat.SMA,1,"Aljabar","Pertanyaan",List.of(new Option("A","A"),new Option("B","B")),1,"Penjelasan","SEDANG","Hint",null,null,false);
        var now=Instant.now();var exam=UUID.randomUUID();var id=UUID.randomUUID();
        var unreleased=new Session(id,BimbinganDtos.Tingkat.SMA,"Matematika","Ujian",BimbinganDtos.Mode.BERWAKTU,List.of(q),Map.of(),now,now.plusSeconds(60),now,now,0,false,exam,false);
        var masked=TimedCbtController.visibleSession(unreleased);
        assertEquals(-1,masked.daftarSoal().getFirst().kunciJawabanIndex());assertNull(masked.daftarSoal().getFirst().pembahasan());assertEquals(exam,masked.ujianPrivatId());
        var released=new Session(id,BimbinganDtos.Tingkat.SMA,"Matematika","Ujian",BimbinganDtos.Mode.BERWAKTU,List.of(q),Map.of(),now,now.plusSeconds(60),now,now,0,false,exam,true);
        assertEquals(1,TimedCbtController.visibleSession(released).daftarSoal().getFirst().kunciJawabanIndex());
        assertThrows(TimedCbtService.Failure.class,()->PrivateExamService.validateQuestions(BimbinganDtos.Tingkat.SMA,"Aljabar",List.of(q,q)));
    }

    @Test void scoreExportIncludesPelanggaranAndAutoSubmitStatus(){
        var jdbc=mock(JdbcTemplate.class);
        var exam=UUID.randomUUID();
        var now=Instant.now();
        var dummyExam=new PrivateExamService.Exam(exam,"Ujian","SMA","Matematika","Aljabar",now,now,15,1,false,null,false,1,1,"UJIAN");
        when(jdbc.query(anyString(),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<PrivateExamService.Exam>>any(),
                eq(1L),eq(exam))).thenReturn(List.of(dummyExam));
        when(jdbc.query(anyString(),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<PrivateExamService.Score>>any(),
                any(),any(),eq(exam),eq(1L),eq(0L)))
                .thenReturn(List.of(new PrivateExamService.Score("7","Budi",10,8,now,"SELESAI",3,true)));
        var service=new PrivateExamService(jdbc,new ObjectMapper(),Clock.systemUTC(),null);
        var exported=service.excel(1L,exam);
        try(var xlsx=new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(java.util.Base64.getDecoder().decode(exported.base64())))){
            var sheet=xlsx.getSheetAt(0);
            assertEquals("Pelanggaran",sheet.getRow(0).getCell(5).getStringCellValue());
            assertEquals("3/3 (Auto-submit)",sheet.getRow(1).getCell(5).getStringCellValue());
        }catch(java.io.IOException e){throw new AssertionError(e);}
    }
}
