package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.core.JenjangSiswa;
import id.soalku.core.Role;
import id.soalku.persistence.auth.PenggunaEntity;
import id.soalku.persistence.auth.PenggunaRepository;
import java.lang.reflect.Proxy;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import static id.soalku.bimbingan.TimedCbtDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class TimedCbtServiceTest {
    private final PenggunaRepository users=(PenggunaRepository)Proxy.newProxyInstance(PenggunaRepository.class.getClassLoader(),
            new Class<?>[]{PenggunaRepository.class},(proxy,method,args)-> {
                if(method.getName().equals("lockForSessionStart")) return Optional.of(new PenggunaEntity("Test","test@example.test","hash",Role.SISWA,JenjangSiswa.SMA));
                throw new UnsupportedOperationException(method.getName());
            });
    private final Clock clock=Clock.fixed(Instant.parse("2026-12-27T00:00:00Z"),ZoneOffset.UTC);
    @Test void unknownQuestionCannotBecomeServerScoredSession() {
        JdbcTemplate db=new JdbcTemplate(){
            @Override public <T> List<T> query(String sql,RowMapper<T> rowMapper,Object... args){return List.of();}
            @Override public <T> T queryForObject(String sql,Class<T> type,Object... args){return null;}
            @Override public int update(String sql,Object... args){fail("Unknown question was persisted as a CBT session");return 0;}
        };
        var service=new TimedCbtService(db,users,new BimbinganService(db),new ObjectMapper(),clock);
        var question=new Question(1,BimbinganDtos.Tingkat.SMA,1,"Aljabar","Soal buatan klien?",
                List.of(new Option("A","Benar"),new Option("B","Salah")),0,"", "MUDAH",null,null,null,false);
        assertThrows(TimedCbtService.Failure.class,()->service.start(42,UUID.randomUUID(),
                new Start(BimbinganDtos.Tingkat.SMA,"Matematika","Aljabar",List.of(question),BimbinganDtos.Mode.BERWAKTU)));
    }
    @Test void expiredSessionIsFinishedFromPersistedDraftWithoutBrowserSubmit() throws Exception {
        UUID id=UUID.randomUUID(); var now=clock.instant();
        var updates=new java.util.ArrayList<String>();
        var row=(java.sql.ResultSet)Proxy.newProxyInstance(java.sql.ResultSet.class.getClassLoader(),new Class<?>[]{java.sql.ResultSet.class},(proxy,method,args)->{
            String col=(String)args[0];
            return switch(method.getName()) {
                case "getObject" -> col.equals("ujian_privat_id")?null:id;
                case "getTimestamp" -> switch(col) {case "created_at" -> java.sql.Timestamp.from(now.minusSeconds(901));case "berakhir_at" -> java.sql.Timestamp.from(now.minusSeconds(1));case "selesai_at" -> null;default -> throw new AssertionError(col);};
                case "getInt" -> 0;
                case "getBoolean" -> false;
                case "getString" -> switch(col) {case "tingkat" -> "SMA";case "mapel" -> "Matematika";case "subjek" -> "Aljabar";case "mode" -> "BERWAKTU";
                    case "daftar_soal" -> "[{\"id\":1,\"tingkat\":\"SMA\",\"bagianMateriId\":1,\"topik\":\"Aljabar\",\"pertanyaan\":\"1+1?\",\"opsi\":[{\"label\":\"A\",\"teks\":\"2\"},{\"label\":\"B\",\"teks\":\"3\"}],\"kunciJawabanIndex\":0,\"pembahasan\":\"Dua\",\"kesulitan\":\"MUDAH\"}]";
                    case "jawaban" -> "{\"1\":{\"selectedOpsiIndex\":0,\"isRaguRagu\":false}}";default -> throw new AssertionError(col);};
                default -> throw new AssertionError(method.getName());
            };
        });
        JdbcTemplate db=new JdbcTemplate(){
            @Override public <T> List<T> query(String sql,RowMapper<T> mapper,Object...args){
                try{return List.of(mapper.mapRow(row,0));}catch(java.sql.SQLException e){throw new AssertionError(e);}
            }
            @Override public int update(String sql,Object...args){updates.add(sql);return 1;}
        };
        var saved=new java.util.ArrayList<BimbinganDtos.SimpanHasil>();
        var mentor=new BimbinganService(db){@Override void hasilServer(long owner,String session,BimbinganDtos.SimpanHasil result,Instant finishedAt){saved.add(result);}};
        var service=new TimedCbtService(db,users,mentor,new ObjectMapper(),clock);
        assertTrue(service.active(42).isEmpty());
        assertEquals(1,saved.size()); assertEquals(1,saved.getFirst().totalBenar());
        assertEquals(1,updates.size());
    }
}
