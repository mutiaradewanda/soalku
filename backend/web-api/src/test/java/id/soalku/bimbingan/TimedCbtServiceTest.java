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
    // A deterministic stored row exercises real service logic without a networked database.
    private final class StoredSession extends JdbcTemplate {
        final UUID id=UUID.randomUUID();
        final Instant now=clock.instant();
        final Instant deadline;
        final String mode;
        int strikes;
        Instant completed;
        boolean autoSubmitted;
        int resultCount;
        int correct;
        StoredSession(String mode,boolean expired,int strikes) {
            this.mode=mode;this.strikes=strikes;
            this.deadline=expired?now.minusSeconds(1):now.plusSeconds(60);
        }
        java.sql.ResultSet row() {
            return (java.sql.ResultSet)Proxy.newProxyInstance(java.sql.ResultSet.class.getClassLoader(),
                new Class<?>[]{java.sql.ResultSet.class},(proxy,method,args)->{
            String col=(String)args[0];
            return switch(method.getName()) {
                case "getObject" -> col.equals("ujian_privat_id")?null:id;
                case "getTimestamp" -> switch(col) {
                    case "created_at" -> java.sql.Timestamp.from(now.minusSeconds(901));
                    case "berakhir_at" -> java.sql.Timestamp.from(deadline);
                    case "selesai_at" -> completed==null?null:java.sql.Timestamp.from(completed);
                    default -> throw new AssertionError(col);
                };
                case "getInt" -> strikes;
                case "getBoolean" -> col.equals("auto_submit_pelanggaran")&&autoSubmitted;
                case "getString" -> switch(col) {
                    case "tingkat" -> "SMA";case "mapel" -> "Matematika";case "subjek" -> "Aljabar";case "mode" -> mode;
                    case "daftar_soal" -> """
                        [{"id":1,"tingkat":"SMA","bagianMateriId":1,"topik":"Aljabar","pertanyaan":"1+1?","opsi":[{"label":"A","teks":"2"},{"label":"B","teks":"3"}],"kunciJawabanIndex":0,"pembahasan":"Dua","kesulitan":"MUDAH"}]
                        """;
                    case "jawaban" -> """
                        {"1":{"selectedOpsiIndex":0,"isRaguRagu":false}}
                        """;
                    default -> throw new AssertionError(col);
                };
                default -> throw new AssertionError(method.getName());
            };
            });
        }
        @Override public <T> List<T> query(String sql,RowMapper<T> mapper,Object...args) {
            assertEquals(42L,args[0]);
            if(args.length==2)assertEquals(id,args[1]);
            try{return List.of(mapper.mapRow(row(),0));}catch(java.sql.SQLException e){throw new AssertionError(e);}
        }
        @Override public int update(String sql,Object...args) {
            if(sql.contains("SET selesai_at=")) {
                completed=((java.sql.Timestamp)args[0]).toInstant();
                strikes=(Integer)args[1];autoSubmitted=(Boolean)args[2];
                assertEquals(42L,args[3]);assertEquals(id,args[4]);
            } else if(sql.contains("SET total_pelanggaran=")) {
                strikes=(Integer)args[0];
                assertEquals(42L,args[1]);assertEquals(id,args[2]);
            } else fail("Unexpected write: "+sql);
            return 1;
        }
        TimedCbtService service() {
            var mentor=new BimbinganService(this){
                @Override void hasilServer(long owner,String session,BimbinganDtos.SimpanHasil result,Instant finishedAt) {
                    assertEquals(42L,owner);assertEquals(id.toString(),session);
                    resultCount++;correct=result.totalBenar();
                }
            };
            return new TimedCbtService(this,users,mentor,new ObjectMapper(),clock);
        }
    }
    @Test void expiredSessionIsFinishedFromPersistedDraftWithoutBrowserSubmit() {
        var stored=new StoredSession("BERWAKTU",true,2);
        assertTrue(stored.service().active(42).isEmpty());
        assertEquals(1,stored.resultCount);assertEquals(1,stored.correct);
        assertEquals(2,stored.strikes,"expiry must retain persisted violations");
        assertFalse(stored.autoSubmitted);assertEquals(stored.deadline,stored.completed);
    }
    @Test void persistedViolationsSurviveRefreshLateRequestsAndThirdStrikeCompletesOnce() {
        var stored=new StoredSession("BERWAKTU",false,0);
        var service=stored.service();
        assertEquals(1,service.violation(42,stored.id,new Violation(1)).totalPelanggaran());
        assertEquals(1,service.get(42,stored.id).totalPelanggaran());
        assertEquals(2,service.violation(42,stored.id,new Violation(2)).totalPelanggaran());
        assertEquals(2,service.violation(42,stored.id,new Violation(1)).totalPelanggaran());
        assertEquals(0,stored.resultCount);
        var finished=service.violation(42,stored.id,new Violation(3));
        assertEquals(3,finished.totalPelanggaran());assertTrue(finished.isAutoSubmitPelanggaran());
        assertNotNull(finished.selesaiAt());assertEquals(1,stored.correct);
        service.finish(42,stored.id,new Finish(false,0));
        service.violation(42,stored.id,new Violation(3));
        assertEquals(1,stored.resultCount);
    }
    @Test void manualFinishCannotEraseStrikesAndNonTimedModeNeverRecordsThem() {
        var timed=new StoredSession("BERWAKTU",false,2);
        var finished=timed.service().finish(42,timed.id,new Finish(false,0));
        assertEquals(2,finished.totalPelanggaran());assertFalse(finished.isAutoSubmitPelanggaran());
        for(String mode:List.of("ACAK","FOKUS_KELEMAHAN")){
            var untimed=new StoredSession(mode,false,0);
            assertThrows(TimedCbtService.Failure.class,()->untimed.service().violation(42,untimed.id,new Violation(1)));
            var normal=untimed.service().finish(42,untimed.id,new Finish(true,3));
            assertEquals(0,normal.totalPelanggaran());assertFalse(normal.isAutoSubmitPelanggaran());
        }
    }
}
