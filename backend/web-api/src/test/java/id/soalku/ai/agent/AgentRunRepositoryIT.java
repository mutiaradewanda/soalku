package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.DriverManager;
import java.time.Duration;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import static org.junit.jupiter.api.Assertions.*;
import static id.soalku.ai.agent.AgentDtos.*;
import static id.soalku.ai.agent.AgentRunDtos.*;

/** Real PostgreSQL integration test; isolated schema and explicit CI-only connection. */
class AgentRunRepositoryIT {
    JdbcTemplate jdbc;
    AgentRunRepository repo;
    String schema, url,user,password;
    static final Target TARGET=new Target("SMA","Biologi","Fotosintesis",1);
    static final String MODEL="gemini-3.1-flash-lite";
    UUID source;
    @BeforeEach void setup() throws Exception {
        url=System.getenv("SOALKU_TEST_DATABASE_URL");user=System.getenv("SOALKU_TEST_DATABASE_USERNAME");password=System.getenv("SOALKU_TEST_DATABASE_PASSWORD");
        assertNotNull(url,"Testing DB is required");
        assertTrue(url.matches("jdbc:postgresql://(?:127\\.0\\.0\\.1|localhost):[0-9]+/soalku(?:_[a-z0-9]+)*_test(?:\\?.*)?"),"Only local fixture DB allowed");
        schema="soalku_agent_it_"+UUID.randomUUID().toString().replace("-","");
        Flyway.configure().dataSource(url,user,password).defaultSchema(schema).locations("classpath:db/migration")
                .configuration(Map.of("flyway.postgresql.transactional.lock","false")).target("16").load().migrate();
        var ds=new DriverManagerDataSource(url+(url.contains("?")?"&":"?")+"currentSchema="+schema,user,password);
        jdbc=new JdbcTemplate(ds);repo=new AgentRunRepository(jdbc,new DataSourceTransactionManager(ds),new ObjectMapper());
        jdbc.update("INSERT INTO pengguna(id,nama,email,password_hash,role) VALUES(91,'A','a-agent@example.test','fixture','MENTOR'),(92,'B','b-agent@example.test','fixture','MENTOR')");
        // Exercise both upgrade boundaries explicitly; V18 adds exam provenance to V17.
        var v17=Flyway.configure().dataSource(url,user,password).defaultSchema(schema).locations("classpath:db/migration")
                .configuration(Map.of("flyway.postgresql.transactional.lock","false")).target("17").load();
        assertEquals(1,v17.migrate().migrationsExecuted);
        var v18=Flyway.configure().dataSource(url,user,password).defaultSchema(schema).locations("classpath:db/migration")
                .configuration(Map.of("flyway.postgresql.transactional.lock","false")).target("18").load();
        assertEquals(1,v18.migrate().migrationsExecuted);
        assertEquals("18",v18.info().current().getVersion().getVersion());
        assertEquals(0,v18.migrate().migrationsExecuted);
        var latest=Flyway.configure().dataSource(url,user,password).defaultSchema(schema).locations("classpath:db/migration")
                .configuration(Map.of("flyway.postgresql.transactional.lock","false")).load();
        assertEquals(4,latest.migrate().migrationsExecuted);
        assertEquals("22",latest.info().current().getVersion().getVersion());
        assertEquals(0,latest.migrate().migrationsExecuted);
        assertEquals(2,jdbc.queryForObject("SELECT count(*) FROM pengguna WHERE id IN (91,92)",Integer.class));
        var bytes="Klorofil menyerap cahaya.".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        source=repo.reserveSource(91,"notes.txt","TEXT",bytes.length,AgentRunRepository.hash(bytes),0,"DB",bytes).info().id();
    }
    @AfterEach void cleanup() throws Exception {
        if(schema!=null) try(var c=DriverManager.getConnection(url,user,password);var s=c.createStatement()){s.execute("DROP SCHEMA "+schema+" CASCADE");}
    }
    @Test void sameIdempotencyKeyAndOwnerScopeAndActiveLimit() {
        var first=repo.start(91,source,TARGET,MODEL,"one");
        assertEquals(first.id(),repo.start(91,source,TARGET,MODEL,"one").id());
        assertThrows(AgentRunException.class,()->repo.start(91,source,new Target("SMA","Biologi","Lain",1),MODEL,"one"));
        assertThrows(AgentRunException.class,()->repo.start(91,source,TARGET,MODEL,"two"));
        assertThrows(AgentRunException.class,()->repo.start(92,source,TARGET,MODEL,"cross"));
        assertThrows(AgentRunException.class,()->repo.view(92,first.id()));
    }
    @Test void archiveSourceKeepsRunIdentityAndPermitsReupload() {
        var first=repo.start(91,source,TARGET,MODEL,"archive");
        assertThrows(AgentRunException.class,()->repo.deleteUnusedSource(91,source));
        assertThrows(AgentRunException.class,()->repo.deleteUnusedSource(92,source));
        repo.cancel(91,first.id());repo.deleteUnusedSource(91,source);
        assertEquals(0,repo.sources(91).size());
        assertEquals(source,repo.view(91,first.id()).run().sourceId());
        assertTrue(jdbc.queryForObject("SELECT text_payload IS NULL AND archived_at IS NOT NULL FROM agent_source WHERE id=?",Boolean.class,source));
        var bytes="Klorofil menyerap cahaya.".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var again=repo.reserveSource(91,"notes.txt","TEXT",bytes.length,AgentRunRepository.hash(bytes),0,"DB",bytes);
        assertNotEquals(source,again.info().id());
    }
    @Test void budgetAndConsentSurviveWorkerRecovery() {
        var first=repo.start(91,source,TARGET,MODEL,"budget",true);
        assertThrows(AgentRunException.class,()->repo.start(91,source,TARGET,MODEL,"budget",false));
        var old=repo.claim(MODEL).orElseThrow();
        assertTrue(old.context().ocrConsent());
        for(int i=0;i<11;i++) repo.consume(old,"TOOL");
        repo.consume(old,"REVISION");repo.consume(old,"RETRY");
        jdbc.update("UPDATE agent_run SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",first.id());
        var next=repo.claim(MODEL).orElseThrow();
        assertEquals(old.run().deadline(),next.run().deadline());
        assertTrue(next.context().ocrConsent());
        assertThrows(AgentFailure.class,()->repo.consume(old,"TOOL"));
        repo.consume(next,"TOOL");repo.consume(next,"REVISION");repo.consume(next,"RETRY");
        assertEquals("TOOL_LIMIT",assertThrows(AgentFailure.class,()->repo.consume(next,"TOOL")).code());
        assertEquals("REVISION_LIMIT",assertThrows(AgentFailure.class,()->repo.consume(next,"REVISION")).code());
        assertEquals("RETRY_LIMIT",assertThrows(AgentFailure.class,()->repo.consume(next,"RETRY")).code());
    }
    @Test void staleLeaseCannotSaveAndCancelFencesCurrentWorker() {
        var first=repo.start(91,source,TARGET,MODEL,"one");
        var old=repo.claim(MODEL).orElseThrow();
        jdbc.update("UPDATE agent_run SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",first.id());
        var next=repo.claim(MODEL).orElseThrow();
        assertEquals(2,next.attempt());assertNotEquals(old.lease(),next.lease());
        assertFalse(repo.heartbeat(old));
        assertTrue(repo.heartbeat(next));
        var q=new Question("Apa fungsi klorofil?",List.of("Cahaya","Suara","Garam","Batu","Pasir"),0,
                "Klorofil menyerap cahaya.","section-1","Klorofil menyerap cahaya","SMA","Biologi","Fotosintesis");
        var draft=new Draft(UUID.randomUUID(),1,List.of(q));
        var evidence=new Evidence(repo.source(91,source).source(),UUID.randomUUID(),"LOCAL",
                List.of(new Section("section-1","Materi","Klorofil menyerap cahaya.")),List.of(new ValidatedVersion(draft,List.of())));
        assertThrows(AgentFailure.class,()->repo.recordStep(old,new Step(1,"read_source","OK",1)));
        assertThrows(AgentFailure.class,()->repo.savePending(old,draft,evidence));
        repo.finish(old,State.FAILED,"LEASE_LOST");
        assertEquals("RUNNING",repo.view(91,first.id()).run().state());
        repo.cancel(91,first.id());
        assertFalse(repo.heartbeat(next));assertEquals("CANCELED",repo.view(91,first.id()).run().state());
        assertThrows(AgentFailure.class,()->repo.savePending(next,draft,evidence));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM agent_draft",Integer.class));
    }
    @Test void saveReviewEditAndStaleReviewAreAtomic() {
        var first=repo.start(91,source,TARGET,MODEL,"one");
        var claim=repo.claim(MODEL).orElseThrow();
        var q=new Question("Apa fungsi klorofil?",List.of("Cahaya","Suara","Garam","Batu","Pasir"),0,
                "Klorofil menyerap cahaya.","section-1","Klorofil menyerap cahaya","SMA","Biologi","Fotosintesis");
        var draft=new Draft(UUID.randomUUID(),1,List.of(q));
        var evidence=new Evidence(repo.source(91,source).source(),UUID.randomUUID(),"LOCAL",
                List.of(new Section("section-1","Materi","Klorofil menyerap cahaya.")),List.of(new ValidatedVersion(draft,List.of())));
        repo.recordStep(claim,new Step(1,"read_source","OK",1));
        repo.savePending(claim,draft,evidence);
        repo.savePending(claim,draft,evidence);
        assertEquals("WAITING_REVIEW",repo.view(91,first.id()).run().state());
        assertEquals("LOCAL",repo.view(91,first.id()).extraction().mode());
        assertEquals(1,repo.view(91,first.id()).versions().size());
        assertEquals("APPROVED",repo.review(91,first.id(),new ReviewRequest("APPROVE",1,null,"ok")).run().state());
        assertEquals("WAITING_REVIEW",repo.review(91,first.id(),new ReviewRequest("EDIT",1,List.of(q),"edit")).run().state());
        assertEquals(2,repo.view(91,first.id()).draft().version());
        assertEquals("edit",repo.view(91,first.id()).draft().editNote());
        assertEquals("APPROVED",jdbc.queryForObject("SELECT review_decision FROM agent_draft WHERE run_id=? AND version=1",String.class,first.id()));
        var oversized=new Question(q.text(),q.options(),q.answerIndex(),q.explanation(),q.sectionId(),q.sourceQuote(),q.level()," ".repeat(101)+q.subject(),q.topic());
        assertThrows(AgentRunException.class,()->repo.review(91,first.id(),new ReviewRequest("EDIT",2,List.of(oversized),null)));
        assertThrows(AgentRunException.class,()->repo.review(91,first.id(),new ReviewRequest("APPROVE",1,null,null)));
        assertEquals("APPROVED",repo.review(91,first.id(),new ReviewRequest("APPROVE",2,null,null)).run().state());
    }
    @Test void workerUsesRealQueueAndPersistsMockGeminiDraft() throws Exception {
        var first=repo.start(91,source,TARGET,MODEL,"worker");
        var claim=repo.claim(MODEL).orElseThrow();
        var mapper=new ObjectMapper();
        var properties=new id.soalku.ai.GeminiProperties("fixture",MODEL,
                java.net.URI.create("https://generativelanguage.googleapis.com/v1beta/"),Duration.ofSeconds(3),1);
        var extractor=new id.soalku.extraction.DocumentExtractor();
        var storage=org.mockito.Mockito.mock(id.soalku.material.MaterialStorage.class);
        var sources=new AgentSourceService(repo,storage,extractor);
        var q=new Question("Apa fungsi klorofil?",List.of("Cahaya","Suara","Garam","Batu","Pasir"),0,
                "Klorofil menyerap cahaya.","section-1","Klorofil menyerap cahaya","SMA","Biologi","Fotosintesis");
        var client=new AgentGeminiClient(properties,(uri,key,body,timeout)->{
            try {
                var input=mapper.readTree(body);
                Map<String,?> part;
                if(input.path("generationConfig").has("responseMimeType")){
                    part=Map.of("text",mapper.writeValueAsString(Map.of("questions",List.of(q))));
                } else {
                    var last=input.path("contents").get(input.path("contents").size()-1).at("/parts/0/functionResponse");
                    var result=last.path("response");
                    var name=last.path("name").asText();
                    Map<String,?> call=switch(name){
                        case "" -> Map.of("name","read_source","args",Map.of("sourceId",source.toString()));
                        case "read_source" -> Map.of("name","extract_text","args",Map.of("sourceId",source.toString(),"mode","LOCAL"));
                        case "extract_text" -> Map.of("name","generate_draft","args",Map.of("extractionId",result.path("extractionId").asText(),"target",1));
                        case "generate_draft" -> Map.of("name","validate_draft","args",Map.of("draftId",result.path("draftId").asText()));
                        case "validate_draft" -> Map.of("name","save_pending","args",Map.of("draftId",result.path("draftId").asText(),"version",1));
                        default -> throw new AssertionError(name);
                    };
                    part=Map.of("functionCall",call);
                }
                return new AgentGeminiClient.Reply(200,mapper.writeValueAsBytes(Map.of("candidates",List.of(Map.of(
                        "finishReason","STOP","content",Map.of("role","model","parts",List.of(part)))))));
            } catch(java.io.IOException ex){throw new AssertionError(ex);}
        });
        int originalCount=jdbc.queryForObject("SELECT count(*) FROM soal",Integer.class);
        var worker=new AgentWorker(repo,sources,extractor,properties,true);
        try{worker.process(claim,client);}finally{worker.stop();}
        var view=repo.view(91,first.id());
        assertEquals("WAITING_REVIEW",view.run().state());
        assertEquals(5,view.steps().size());assertEquals(List.of(q),view.draft().questions());
        assertEquals(originalCount,jdbc.queryForObject("SELECT count(*) FROM soal",Integer.class));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM agent_draft",Integer.class));
    }
    @Test void concurrentReviewHasOneWinner() throws Exception {
        var first=repo.start(91,source,TARGET,MODEL,"review-race");
        var claim=repo.claim(MODEL).orElseThrow();
        var q=new Question("Apa fungsi klorofil?",List.of("Cahaya","Suara","Garam","Batu","Pasir"),0,
                "Klorofil menyerap cahaya.","section-1","Klorofil menyerap cahaya","SMA","Biologi","Fotosintesis");
        var draft=new Draft(UUID.randomUUID(),1,List.of(q));
        repo.savePending(claim,draft,new Evidence(repo.source(91,source).source(),UUID.randomUUID(),"LOCAL",
                List.of(new Section("section-1","Materi","Klorofil menyerap cahaya.")),List.of(new ValidatedVersion(draft,List.of()))));
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)){
            var gate=new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.Callable<Boolean> approve=()->{
                gate.await();
                try{repo.review(91,first.id(),new ReviewRequest("APPROVE",1,null,"ok"));return true;}
                catch(AgentRunException ex){assertEquals("REVIEW_NOT_ALLOWED",ex.code());return false;}
            };
            var a=pool.submit(approve);var b=pool.submit(approve);gate.countDown();
            assertNotEquals(a.get(10,java.util.concurrent.TimeUnit.SECONDS),b.get(10,java.util.concurrent.TimeUnit.SECONDS));
        }
    }
}
