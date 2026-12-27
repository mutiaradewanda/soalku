package id.soalku.bimbingan;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static id.soalku.bimbingan.TimedCbtDtos.*;

class PrivateExamTest {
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
}
