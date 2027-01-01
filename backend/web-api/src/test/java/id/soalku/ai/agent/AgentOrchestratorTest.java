package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static id.soalku.ai.agent.AgentDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class AgentOrchestratorTest {
    static final ObjectMapper JSON = new ObjectMapper();
    static final String SOURCE = "source-1";
    static final Target TARGET = new Target("SMA", "Biologi", "Fotosintesis", 1);
    static RunContext context() { return new RunContext(UUID.randomUUID(), 7L, SOURCE, TARGET,true); }

    static JsonNode obj(Object value) { return JSON.valueToTree(value); }
    static ToolCall call(String name, Map<String,Object> args) { return new ToolCall(null, name, obj(args)); }
    static Turn turn(ToolCall call) {
        var part = JSON.createObjectNode();
        part.set("functionCall", obj(Map.of("name", call.name(), "args", call.args())));
        part.put("thoughtSignature", "opaque-signed-part");
        return new Turn(obj(Map.of("role","model","parts",List.of(part))), List.of(call));
    }
    static final class Fixture implements AgentToolRegistry.Ports {
        boolean scanned, revisionStaysInvalid;
        String checksum="a".repeat(64);
        int saved, local, ocr, generated, revised, generationFailures;
        long bytes = 100;
        String savedMode;
        long owner = 7;
        List<Question> questions = List.of(new Question("Apa fungsi klorofil?", List.of("Menyerap cahaya","Menghasilkan suara","Menyerap garam","Menghasilkan batu","Menghasilkan pasir"), 0,
                "Klorofil menyerap cahaya.", "section-1", "Klorofil menyerap cahaya", TARGET.level(), TARGET.subject(), TARGET.topic()));
        @Override public Source readSource(RunContext c, Duration remaining) { return new Source(SOURCE, owner, "materi.pdf", bytes, 1, checksum); }
        @Override public List<Section> extractLocal(RunContext c, Source s, Duration remaining) {
            local++;
            return scanned ? List.of() : List.of(new Section("section-1","Halaman 1","Klorofil menyerap cahaya."));
        }
        @Override public List<Section> extractOcr(RunContext c, Source s, Duration remaining) {
            ocr++;
            return List.of(new Section("section-1","Halaman 1","Klorofil menyerap cahaya."));
        }
        @Override public List<Question> generate(RunContext c, List<Section> sections, Duration remaining) { generated++; if(generationFailures-->0)throw new AgentFailure("MODEL_UNAVAILABLE",true); return questions; }
        @Override public List<Question> revise(RunContext c, List<Section> sections, Draft d, List<Issue> issues, Duration remaining) {
            revised++;
            if(revisionStaysInvalid) return questions;
            return List.of(new Question("Apa fungsi klorofil?", List.of("Menyerap cahaya","Suara","Garam","Batu","Pasir"), 0,
                    "Klorofil menyerap cahaya.", "section-1", "Klorofil menyerap cahaya", TARGET.level(), TARGET.subject(), TARGET.topic()));
        }
        @Override public void savePending(RunContext c, Draft draft, Evidence evidence, Duration remaining) {
            savedMode=evidence.mode();
            assertEquals(7, c.ownerId()); assertTrue(evidence.versions().getLast().issues().isEmpty());
            assertEquals(draft.version(),evidence.versions().size());assertEquals("section-1",evidence.sections().getFirst().id()); saved++;
        }
    }
    @Test void modelDecidesDirectTextOrOcrAndReceivesNativeResult() {
        for (boolean scanned : List.of(false,true)) {
            Fixture f = new Fixture(); f.scanned = scanned;
            AtomicInteger turn = new AtomicInteger();
            AgentModel model = (conversation,tools,remaining) -> {
                int n = turn.getAndIncrement();
                JsonNode last = conversation.getLast();
                if(n > 0) {
                    assertEquals("opaque-signed-part", conversation.get(conversation.size()-2).at("/parts/0/thoughtSignature").asText());
                    assertTrue(last.at("/parts/0/functionResponse/response").isObject());
                }
                JsonNode result = last.at("/parts/0/functionResponse/response");
                if(n==0) return turn(call("read_source",Map.of("sourceId",SOURCE)));
                if(n==1) return turn(call("extract_text",Map.of("sourceId",SOURCE,"mode","LOCAL")));
                if(n==2 && scanned) {
                    assertEquals("EMPTY_TEXT",result.path("quality").asText());
                    return turn(call("extract_text",Map.of("sourceId",SOURCE,"mode","OCR")));
                }
                int step = n - (scanned ? 1 : 0);
                if(step==2) return turn(call("generate_draft",Map.of("extractionId",result.path("extractionId").asText(),"target",1)));
                if(step==3) return turn(call("validate_draft",Map.of("draftId",result.path("draftId").asText())));
                assertTrue(result.path("valid").asBoolean());
                return turn(call("save_pending",Map.of("draftId",result.path("draftId").asText(),"version",1)));
            };
            var result = new AgentOrchestrator(model,new AgentToolRegistry(f),AgentLimits.defaults()).run(context(),()->false);
            assertEquals(State.WAITING_REVIEW,result.state());
            assertEquals(scanned?6:5,result.steps().size());
            assertEquals(scanned?1:0,f.ocr);
            assertEquals(1,f.local);
            assertEquals(scanned?"OCR":"LOCAL",f.savedMode);
            assertEquals(1,f.generated); assertEquals(1,f.saved);
        }
    }
    @Test void firstOcrRequestUsesLocalTextEvenForLargePdfAndPersistsActualMode() {
        var f=new Fixture(); f.bytes=4_700_631;
        var session=new AgentToolRegistry(f).open(context(),2);
        var time=Duration.ofSeconds(2);
        var meta=session.execute(call("read_source",Map.of("sourceId",SOURCE)),time);
        assertFalse(meta.path("ocrEligible").asBoolean());
        var extracted=session.execute(call("extract_text",Map.of("sourceId",SOURCE,"mode","OCR")),time);
        assertEquals("TEXT_AVAILABLE",extracted.path("quality").asText());
        assertEquals("LOCAL",extracted.path("mode").asText());
        var draft=session.execute(call("generate_draft",Map.of("extractionId",extracted.path("extractionId").asText(),"target",1)),time);
        var id=draft.path("draftId").asText();
        assertTrue(session.execute(call("validate_draft",Map.of("draftId",id)),time).path("valid").asBoolean());
        session.execute(call("save_pending",Map.of("draftId",id,"version",1)),time);
        assertEquals(1,f.local);assertEquals(0,f.ocr);assertEquals("LOCAL",f.savedMode);
    }
    @Test void firstOcrRequestForScanStillHonorsLimitsAndChecksLocalOnce() {
        for(boolean large:List.of(false,true)) {
            var f=new Fixture(); f.scanned=true;f.bytes=large?4_700_631:100;
            var session=new AgentToolRegistry(f).open(context(),2);
            var time=Duration.ofSeconds(2);
            session.execute(call("read_source",Map.of("sourceId",SOURCE)),time);
            var ocr=call("extract_text",Map.of("sourceId",SOURCE,"mode","OCR"));
            if(large) {
                assertEquals("OCR_LIMIT",assertThrows(AgentFailure.class,()->session.execute(ocr,time)).code());
            } else {
                var extracted=session.execute(ocr,time);
                assertEquals("OCR",extracted.path("mode").asText());
                assertEquals("TEXT_AVAILABLE",extracted.path("quality").asText());
            }
            assertEquals(1,f.local);assertEquals(large?0:1,f.ocr);
        }
    }
    @Test void unauthorizedSourceCannotBeExtracted() {
        Fixture f = new Fixture(); f.owner = 9;
        var result = new AgentOrchestrator((c,t,r)->turn(call("read_source",Map.of("sourceId",SOURCE))),
                new AgentToolRegistry(f),AgentLimits.defaults()).run(context(),()->false);
        assertEquals(State.FAILED,result.state()); assertEquals("SOURCE_FORBIDDEN", result.code()); assertEquals(0,f.generated);
    }
    @Test void unknownOrMalformedToolNeverInvokesPort() {
        for (ToolCall invalid : List.of(call("publish_exam",Map.of()),call("read_source",Map.of("sourceId",SOURCE,"ownerId",7)),
                call("extract_text",Map.of("sourceId",SOURCE,"mode","URL")), call("read_source",Map.of("sourceId","other")))) {
            Fixture f = new Fixture();
            var result = new AgentOrchestrator((c,t,r)->turn(invalid),new AgentToolRegistry(f),AgentLimits.defaults()).run(context(),()->false);
            assertEquals(State.FAILED,result.state()); assertEquals(0,f.saved); assertEquals(0,f.generated);
        }
    }
    @Test void cannotSaveWithoutValidatedVersion() {
        Fixture f = new Fixture();
        var result = new AgentOrchestrator((c,t,r)->turn(call("save_pending",Map.of("draftId",UUID.randomUUID().toString(),"version",1))),
                new AgentToolRegistry(f),AgentLimits.defaults()).run(context(),()->false);
        assertEquals(State.FAILED,result.state()); assertEquals(0,f.saved);
    }
    @Test void maxToolCallsAndCancellationAreEnforced() {
        Fixture f = new Fixture();
        var a = new AgentOrchestrator((c,t,r)->turn(call("read_source",Map.of("sourceId",SOURCE))),new AgentToolRegistry(f),
                new AgentLimits(3,2,Duration.ofSeconds(10),2,Duration.ZERO));
        var result = a.run(context(),()->false);
        assertEquals("TOOL_LIMIT",result.code()); assertEquals(3,result.steps().size());
        assertEquals(State.CANCELED,a.run(context(),()->true).state());
    }
    @Test void onlyTransientModelFailuresRetryAndStopAtBudget() {
        Fixture f = new Fixture(); AtomicInteger calls = new AtomicInteger();
        AgentModel unavailable=(c,t,r)->{ calls.incrementAndGet(); throw new AgentFailure("MODEL_UNAVAILABLE",true); };
        var a = new AgentOrchestrator(unavailable,new AgentToolRegistry(f),new AgentLimits(12,2,Duration.ofSeconds(10),2,Duration.ZERO));
        assertEquals("MODEL_UNAVAILABLE",a.run(context(),()->false).code()); assertEquals(3,calls.get());
        calls.set(0);
        a = new AgentOrchestrator((c,t,r)->{calls.incrementAndGet();throw new AgentFailure("MODEL_INVALID",false);},new AgentToolRegistry(f),AgentLimits.defaults());
        assertEquals("MODEL_INVALID",a.run(context(),()->false).code()); assertEquals(1,calls.get());
    }

    @Test void transientToolFailureCanReplanWithinSharedBudget() {
        Fixture f=new Fixture();f.generationFailures=1;
        AtomicInteger n=new AtomicInteger();
        var extraction=new java.util.concurrent.atomic.AtomicReference<String>();
        var a=new AgentOrchestrator((c,t,r)->{
            var prior=c.getLast().at("/parts/0/functionResponse/response");
            return switch(n.getAndIncrement()){
                case 0 -> turn(call("read_source",Map.of("sourceId",SOURCE)));
                case 1 -> turn(call("extract_text",Map.of("sourceId",SOURCE,"mode","LOCAL")));
                case 2 -> {extraction.set(prior.path("extractionId").asText());yield turn(call("generate_draft",Map.of("extractionId",extraction.get(),"target",1)));}
                case 3 -> {assertEquals("MODEL_UNAVAILABLE",prior.path("error").asText());assertTrue(prior.path("recoverable").asBoolean());yield turn(call("generate_draft",Map.of("extractionId",extraction.get(),"target",1)));}
                case 4 -> turn(call("validate_draft",Map.of("draftId",prior.path("draftId").asText())));
                default -> turn(call("save_pending",Map.of("draftId",prior.path("draftId").asText(),"version",1)));
            };
        },new AgentToolRegistry(f),AgentLimits.defaults());
        var result=a.run(context(),()->false);
        assertEquals(State.WAITING_REVIEW,result.state());
        assertEquals(2,f.generated);assertEquals(1,f.saved);
        assertEquals("MODEL_UNAVAILABLE",result.steps().get(2).outcome());
        assertEquals("Versi 1; soal: 1",result.steps().get(3).detail());
    }
    @Test void invalidSourceQuoteRequiresRevisionAndRevalidation() {
        Fixture f=new Fixture();
        var q=f.questions.getFirst();
        f.questions=List.of(new Question(q.text(),q.options(),q.answerIndex(),q.explanation(),q.sectionId(),
                "Kutipan yang tidak ada di materi",q.level(),q.subject(),q.topic()));
        AtomicInteger n=new AtomicInteger();
        var a=new AgentOrchestrator((c,t,r)->{
            int step=n.getAndIncrement();
            var prior=c.getLast().at("/parts/0/functionResponse/response");
            return switch(step) {
                case 0 -> turn(call("read_source",Map.of("sourceId",SOURCE)));
                case 1 -> turn(call("extract_text",Map.of("sourceId",SOURCE,"mode","LOCAL")));
                case 2 -> turn(call("generate_draft",Map.of("extractionId",prior.path("extractionId").asText(),"target",1)));
                case 3,5 -> turn(call("validate_draft",Map.of("draftId",prior.path("draftId").asText())));
                case 4 -> {
                    assertFalse(prior.path("valid").asBoolean());
                    assertEquals("SOURCE_REFERENCE",prior.at("/issues/0/code").asText());
                    yield turn(call("revise_draft",Map.of("draftId",prior.path("draftId").asText(),"issueIds",List.of(prior.at("/issues/0/id").asText()))));
                }
                default -> {
                    assertTrue(prior.path("valid").asBoolean());
                    assertEquals(2,prior.path("version").asInt());
                    yield turn(call("save_pending",Map.of("draftId",prior.path("draftId").asText(),"version",2)));
                }
            };
        },new AgentToolRegistry(f),AgentLimits.defaults());
        assertEquals(State.WAITING_REVIEW,a.run(context(),()->false).state());
        assertEquals(1,f.revised);assertEquals(1,f.saved);
    }
    @Test void deadlineIsCheckedBeforeAnyToolAfterSlowModel() {
        var f=new Fixture();
        var a=new AgentOrchestrator((c,t,r)->{
            try { Thread.sleep(30); } catch(InterruptedException e){Thread.currentThread().interrupt();}
            return turn(call("read_source",Map.of("sourceId",SOURCE)));
        },new AgentToolRegistry(f),new AgentLimits(12,2,Duration.ofMillis(5),0,Duration.ZERO));
        var result=a.run(context(),()->false);
        assertEquals("DEADLINE",result.code());assertTrue(result.steps().isEmpty());
    }

    @Test void rejectsChangedSourceAndSameTeacherConcurrentRun() throws Exception {
        Fixture f=new Fixture();AtomicInteger turns=new AtomicInteger();
        var changed=new AgentOrchestrator((c,t,r)->{
            if(turns.incrementAndGet()==2) f.checksum="b".repeat(64);
            return turn(call("read_source",Map.of("sourceId",SOURCE)));
        },new AgentToolRegistry(f),AgentLimits.defaults());
        assertEquals("SOURCE_CHANGED",changed.run(context(),()->false).code());

        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var a=new AgentOrchestrator((c,t,r)->{
            entered.countDown();
            try { assertTrue(release.await(3,java.util.concurrent.TimeUnit.SECONDS)); }
            catch(InterruptedException e){Thread.currentThread().interrupt();throw new AssertionError(e);}
            return new Turn(obj(Map.of("role","model","parts",List.of(Map.of("text","need input")))),List.of());
        },new AgentToolRegistry(new Fixture()),AgentLimits.defaults());
        var executor=java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            var first=executor.submit(()->a.run(context(),()->false));
            assertTrue(entered.await(3,java.util.concurrent.TimeUnit.SECONDS));
            assertEquals("RUN_ACTIVE",a.run(context(),()->false).code());
            release.countDown();
            assertEquals(State.NEEDS_INPUT,first.get(3,java.util.concurrent.TimeUnit.SECONDS).state());
        } finally {release.countDown();executor.shutdownNow();}
    }
    @Test void twoRetriesAreSharedAcrossWholeRun() {
        AtomicInteger turns=new AtomicInteger();
        var result=new AgentOrchestrator((c,t,r)->{
            int n=turns.incrementAndGet();
            if(n%2==1) throw new AgentFailure("MODEL_UNAVAILABLE",true);
            return turn(call("read_source",Map.of("sourceId",SOURCE)));
        },new AgentToolRegistry(new Fixture()),new AgentLimits(12,2,Duration.ofSeconds(10),2,Duration.ZERO)).run(context(),()->false);
        assertEquals("MODEL_UNAVAILABLE",result.code());assertEquals(5,turns.get());assertEquals(2,result.steps().size());
    }
    @Test void multiToolResponsesRetainNativeIdsAndRejectDuplicate() {
        for(boolean duplicate:List.of(false,true)) {
            var n=new AtomicInteger();
            var result=new AgentOrchestrator((c,t,r)->{
                if(n.getAndIncrement()==0) {
                    var first=new ToolCall("call-1","read_source",obj(Map.of("sourceId",SOURCE)));
                    var second=new ToolCall(duplicate?"call-1":"call-2","read_source",obj(Map.of("sourceId",SOURCE)));
                    return new Turn(obj(Map.of("role","model","parts",List.of(
                        Map.of("functionCall",Map.of("id",first.id(),"name",first.name(),"args",first.args())),
                        Map.of("functionCall",Map.of("id",second.id(),"name",second.name(),"args",second.args()))))),List.of(first,second));
                }
                assertEquals("call-1",c.getLast().at("/parts/0/functionResponse/id").asText());
                assertEquals("call-2",c.getLast().at("/parts/1/functionResponse/id").asText());
                return new Turn(obj(Map.of("role","model","parts",List.of(Map.of("text","Need input")))),List.of());
            },new AgentToolRegistry(new Fixture()),AgentLimits.defaults()).run(context(),()->false);
            assertEquals(duplicate?State.FAILED:State.NEEDS_INPUT,result.state());
            assertEquals(duplicate?0:2,result.steps().size());
        }
    }
    @Test void staleVersionAndThirdRevisionCannotBeSaved() {
        var f=new Fixture();
        var q=f.questions.getFirst();
        f.questions=List.of(new Question(q.text(),q.options(),q.answerIndex(),q.explanation(),q.sectionId(),"unrelated quote",q.level(),q.subject(),q.topic()));
        var session=new AgentToolRegistry(f).open(context(),2);
        var d=Duration.ofSeconds(1);
        session.execute(call("read_source",Map.of("sourceId",SOURCE)),d);
        var e=session.execute(call("extract_text",Map.of("sourceId",SOURCE,"mode","LOCAL")),d);
        var draft=session.execute(call("generate_draft",Map.of("extractionId",e.path("extractionId").asText(),"target",1)),d);
        String id=draft.path("draftId").asText();
        var issue=session.execute(call("validate_draft",Map.of("draftId",id)),d).at("/issues/0/id").asText();
        session.execute(call("revise_draft",Map.of("draftId",id,"issueIds",List.of(issue))),d);
        assertTrue(session.execute(call("validate_draft",Map.of("draftId",id)),d).path("valid").asBoolean());
        assertEquals("DRAFT_NOT_VALIDATED",assertThrows(AgentFailure.class,()->session.execute(call("save_pending",Map.of("draftId",id,"version",1)),d)).code());
        assertEquals(0,f.saved);

        f.revisionStaysInvalid=true;
        var invalid=new AgentToolRegistry(f).open(context(),2);
        invalid.execute(call("read_source",Map.of("sourceId",SOURCE)),d);
        var ex=invalid.execute(call("extract_text",Map.of("sourceId",SOURCE,"mode","LOCAL")),d);
        String other=invalid.execute(call("generate_draft",Map.of("extractionId",ex.path("extractionId").asText(),"target",1)),d).path("draftId").asText();
        for(int j=0;j<2;j++) {
            var finding=invalid.execute(call("validate_draft",Map.of("draftId",other)),d).at("/issues/0/id").asText();
            invalid.execute(call("revise_draft",Map.of("draftId",other,"issueIds",List.of(finding))),d);
        }
        var finding=invalid.execute(call("validate_draft",Map.of("draftId",other)),d).at("/issues/0/id").asText();
        assertEquals("REVISION_LIMIT",assertThrows(AgentFailure.class,()->invalid.execute(call("revise_draft",Map.of("draftId",other,"issueIds",List.of(finding))),d)).code());
        assertEquals(0,f.saved);
    }

    @Test void draftOptionsMustMatchExistingGradeSpecificQuestionContract() {
        var evidence=List.of(new Section("section-1","Halaman 1","Klorofil menyerap cahaya."));
        for(var level:List.of("SD","SMP","SMA")) {
            int required=switch(level){case "SD"->3;case "SMP"->4;default->5;};
            var target=new Target(level,"Biologi","Fotosintesis",1);
            for(int count=3;count<=5;count++) {
                var q=new Question("Apa fungsi klorofil?",List.of("Cahaya","Suara","Garam","Batu","Udara").subList(0,count),0,
                        "Klorofil menyerap cahaya.","section-1","Klorofil menyerap cahaya",level,target.subject(),target.topic());
                var issues=AgentToolRegistry.validate(target,evidence,List.of(q));
                assertEquals(count==required,issues.isEmpty(),level+" / "+count);
            }
        }
    }

    @Test void durableObserverReceivesCompletedToolBeforeNextModelTurn() {
        var fixture=new Fixture();
        var events=new ArrayList<Step>();
        var turns=new AtomicInteger();
        AgentModel model=(conversation,tools,remaining)->{
            if(turns.getAndIncrement()==0) return turn(call("read_source",Map.of("sourceId",SOURCE)));
            assertEquals(1,events.size());
            assertEquals("read_source",events.getFirst().tool());
            return new Turn(obj(Map.of("role","model","parts",List.of(Map.of("text","Need input")))),List.of());
        };
        var result=new AgentOrchestrator(model,new AgentToolRegistry(fixture),AgentLimits.defaults())
                .run(context(),()->false,events::add,Duration.ofSeconds(10));
        assertEquals(State.NEEDS_INPUT,result.state());
        assertEquals(1,events.size());
    }
}
