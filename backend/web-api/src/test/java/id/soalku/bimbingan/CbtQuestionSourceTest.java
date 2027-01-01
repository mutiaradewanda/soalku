package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import static id.soalku.bimbingan.TimedCbtDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class CbtQuestionSourceTest {
    private static final String BANK="""
        {"id":123,"topik":"Aljabar asli","pertanyaan":"1+1?","opsi":[{"label":"A","teks":"2","isBenar":true},
         {"label":"B","teks":"3","isBenar":false}],"tingkatKesulitan":"MUDAH","pembahasan":"Dua"}
        """;
    private final Question modified=new Question(55,BimbinganDtos.Tingkat.SMA,999,"Bab palsu","1+1?",
            List.of(new Option("A","2"),new Option("B","3")),1,"Kunci palsu","SULIT",null,null,null,false);
    private Start start(){return new Start(BimbinganDtos.Tingkat.SMA,"Matematika","Aljabar",List.of(modified),BimbinganDtos.Mode.BERWAKTU);}
    private CbtQuestionSource source(boolean teacher,boolean personal) {
        JdbcTemplate db=new JdbcTemplate(){
            @Override public <T> T queryForObject(String sql,Class<T> type,Object...args){return type.cast(Boolean.FALSE);}
            @SuppressWarnings("unchecked")
            @Override public <T> List<T> query(String sql,RowMapper<T> mapper,Object...args){
                if(teacher&&sql.contains("FROM bank_soal_guru"))return (List<T>)List.of(BANK);
                if(personal&&sql.contains("FROM modul_belajar_pribadi"))return (List<T>)List.of("{\"bagianMateri\":[{\"id\":8,\"judulBagian\":\"Modul pribadi\",\"generatedSoal\":["+BANK+"]}]}");
                return List.of();
            }
        };
        return new CbtQuestionSource(db,new ObjectMapper());
    }
    @Test void clientCannotReplaceCanonicalKeyTopicOrExplanation() {
        var resolved=source(true,false).resolve(42,start());var q=resolved.questions().getFirst();
        assertTrue(resolved.trusted());assertEquals(55,q.id());assertEquals(0,q.kunciJawabanIndex());
        assertEquals("Aljabar asli",q.topik());assertEquals("Dua",q.pembahasan());assertEquals("MUDAH",q.kesulitan());
    }
    @Test void ownStoredModulesArePracticeNotTrustedTeacherBank() {
        var resolved=source(false,true).resolve(42,start());
        assertFalse(resolved.trusted());assertEquals("Modul pribadi",resolved.questions().getFirst().topik());
        assertEquals(0,resolved.questions().getFirst().kunciJawabanIndex());
    }
    @Test void releasedPrivateSnapshotUsesCanonicalContentOnlyForRemedial() throws Exception {
        var actual=new Question(11,BimbinganDtos.Tingkat.SMA,2,"Bab privat","1+1?",
                List.of(new Option("A","2"),new Option("B","3")),0,"Dua","MUDAH",null,null,null,false);
        String record=new ObjectMapper().writeValueAsString(actual);
        JdbcTemplate db=new JdbcTemplate(){
            @Override public <T>T queryForObject(String sql,Class<T> type,Object...args){return type.cast(Boolean.FALSE);}
            @SuppressWarnings("unchecked")
            @Override public <T> List<T> query(String sql,RowMapper<T> mapper,Object...args){
                if(!sql.contains("JOIN ujian_privat"))return List.of();
                assertTrue(sql.contains("s.siswa_id=?")&&sql.contains("s.selesai_at IS NOT NULL")&&sql.contains("e.dirilis_at>=e.tutup_at"));
                assertArrayEquals(new Object[]{42L,"SMA","Matematika"},args);
                return (List<T>)List.of(record);
            }
        };
        var source=new CbtQuestionSource(db,new ObjectMapper());
        var remedial=new Start(BimbinganDtos.Tingkat.SMA,"Matematika","Remedial",List.of(modified),BimbinganDtos.Mode.FOKUS_KELEMAHAN);
        assertEquals(0,source.resolve(42,remedial).questions().getFirst().kunciJawabanIndex());
        assertThrows(TimedCbtService.Failure.class,()->source.resolve(42,start()));
    }
    @Test void aQuestionNotInAuthorizedSourcesIsRejected() {
        assertThrows(TimedCbtService.Failure.class,()->source(false,false).resolve(42,start()));
    }
}
