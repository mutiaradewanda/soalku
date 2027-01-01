package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.util.*;
import static id.soalku.ai.agent.AgentDtos.*;

/** Closed tool registry. State is per run, never shared with a different teacher. */
public final class AgentToolRegistry {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int MAX_SECTIONS = 200, MAX_SOURCE_TEXT = 100_000;
    private static final Set<String> NAMES = Set.of("read_source","extract_text","generate_draft","validate_draft","revise_draft","save_pending");

    /** The worker supplies owner-checked storage and bounded OCR/generation implementations. */
    public interface Ports {
        Source readSource(RunContext context, Duration remaining);
        List<Section> extractLocal(RunContext context, Source source, Duration remaining);
        List<Section> extractOcr(RunContext context, Source source, Duration remaining);
        List<Question> generate(RunContext context, List<Section> sections, Duration remaining);
        List<Question> revise(RunContext context, List<Section> sections, Draft draft, List<Issue> issues, Duration remaining);
        /** Must be idempotent by runId/version and write ONLY a pending draft; never publish. */
        void savePending(RunContext context, Draft draft, Evidence evidence, Duration remaining);
    }
    private final Ports ports;
    public AgentToolRegistry(Ports ports) { this.ports = Objects.requireNonNull(ports); }
    static boolean known(String name) { return NAMES.contains(name); }
    public List<JsonNode> declarations() {
        return List.of(
                declare("read_source","Read metadata of the run's teacher-owned source.", Map.of("sourceId", field("STRING"))),
                declare("extract_text","Request LOCAL first. OCR is permitted only when local extraction is empty and the PDF is eligible. The result reports the actual mode.",Map.of("sourceId",field("STRING"),"mode",Map.of("type","STRING","enum",List.of("LOCAL","OCR")))),
                declare("generate_draft","Generate questions from the current extraction with exactly the run target count.",Map.of("extractionId",field("STRING"),"target",field("INTEGER"))),
                declare("validate_draft","Check structure and exact source quotes; not an academic guarantee.",Map.of("draftId",field("STRING"))),
                declare("revise_draft","Revise the current draft using validation issue IDs.",Map.of("draftId",field("STRING"),"issueIds",Map.of("type","ARRAY","items",field("STRING")))),
                declare("save_pending","Store the structurally valid current version for teacher review; never publish.",Map.of("draftId",field("STRING"),"version",field("INTEGER"))));
    }
    private static Map<String,String> field(String type) { return Map.of("type",type); }
    private static JsonNode declare(String name,String description,Map<String,?> properties) {
        return JSON.valueToTree(Map.of("name",name,"description",description,"parameters",
                Map.of("type","OBJECT","properties",properties,"required",properties.keySet().stream().sorted().toList())));
    }
    Session open(RunContext context, int maxRevisions) { return new Session(context,maxRevisions); }
    final class Session {
        private final RunContext context;
        private final int maxRevisions;
        private Source source;
        private UUID extractionId;
        private String extractionMode;
        private final List<ValidatedVersion> versions=new ArrayList<>();
        private List<Section> sections = List.of();
        private List<Section> localSections;
        private Draft draft;
        private List<Issue> issues;
        private Draft saved;
        private int revisions;
        Session(RunContext context, int maxRevisions) { this.context=context; this.maxRevisions=maxRevisions; }
        Draft saved() { return saved; }

        /** Check schema BEFORE invoking any tool. IDs must also match this session at execution. */
        void check(ToolCall call) {
            JsonNode a=call.args();
            if (!known(call.name())) throw fail("UNKNOWN_TOOL");
            switch (call.name()) {
                case "read_source" -> { exact(a,"sourceId"); matchesSource(a); }
                case "extract_text" -> {
                    exact(a,"sourceId","mode"); matchesSource(a);
                    if (!Set.of("LOCAL","OCR").contains(string(a,"mode"))) throw fail("INVALID_ARGUMENT");
                }
                case "generate_draft" -> { exact(a,"extractionId","target"); uuid(a,"extractionId"); if (integer(a,"target")!=context.target().count()) throw fail("INVALID_ARGUMENT"); }
                case "validate_draft" -> { exact(a,"draftId"); uuid(a,"draftId"); }
                case "revise_draft" -> {
                    exact(a,"draftId","issueIds"); uuid(a,"draftId");
                    var ids=a.get("issueIds");
                    if (!ids.isArray() || ids.isEmpty() || ids.size()>100) throw fail("INVALID_ARGUMENT");
                    var seen=new HashSet<String>();
                    for (JsonNode id:ids) if (!id.isTextual() || !bounded(id.asText(),80) || !seen.add(id.asText())) throw fail("INVALID_ARGUMENT");
                }
                case "save_pending" -> { exact(a,"draftId","version"); uuid(a,"draftId"); if (integer(a,"version")<1) throw fail("INVALID_ARGUMENT"); }
                default -> throw fail("UNKNOWN_TOOL");
            }
        }
        JsonNode execute(ToolCall call, Duration remaining) {
            check(call);
            if(saved!=null) throw fail("ALREADY_SAVED");
            JsonNode a=call.args();
            return switch(call.name()) {
                case "read_source" -> {
                    Source found=ports.readSource(context,remaining);
                    if(found==null || found.ownerId()!=context.ownerId() || !found.id().equals(context.sourceId())) throw fail("SOURCE_FORBIDDEN");
                    if(found.bytes()>10L*1024*1024) throw fail("SOURCE_LIMIT");
                    var filename=found.filename().toLowerCase(Locale.ROOT);
                    if(!filename.endsWith(".pdf")&&!filename.endsWith(".docx")&&!filename.endsWith(".txt")) throw fail("SOURCE_FORMAT");
                    if(source!=null && !source.equals(found)) throw fail("SOURCE_CHANGED");
                    source=found;
                    yield value(Map.of("sourceId",source.id(),"format",filename.endsWith(".pdf")?"PDF":filename.endsWith(".docx")?"DOCX":"TEXT","bytes",source.bytes(),"pages",source.pages(),"ocrEligible",ocrEligible(source)&&context.ocrConsent()));
                }
                case "extract_text" -> {
                    if(source==null || draft!=null) throw fail("INVALID_STATE");
                    // Model tool selection must never bypass the local-first privacy and OCR policy.
                    long started=System.nanoTime();
                    if(localSections==null) localSections=checkedSections(ports.extractLocal(context,source,remaining));
                    boolean ocr=string(a,"mode").equals("OCR") && localSections.isEmpty();
                    if(ocr) {
                        if(!ocrEligible(source)) throw fail("OCR_LIMIT");
                        if(!context.ocrConsent()) throw fail("OCR_CONSENT_REQUIRED");
                        Duration budget=remaining.minusNanos(System.nanoTime()-started);
                        if(budget.isZero() || budget.isNegative()) throw fail("DEADLINE");
                        sections=checkedSections(ports.extractOcr(context,source,budget));
                    } else {
                        sections=localSections;
                    }
                    extractionId=UUID.randomUUID();
                    extractionMode=ocr?"OCR":"LOCAL";
                    yield value(Map.of("extractionId",extractionId.toString(),"sections",sections.size(),"mode",extractionMode,
                            "quality",sections.isEmpty()?"EMPTY_TEXT":"TEXT_AVAILABLE","ocrEligible",ocrEligible(source)&&context.ocrConsent()));
                }
                case "generate_draft" -> {
                    if(extractionId==null || !extractionId.equals(uuid(a,"extractionId")) || sections.isEmpty() || draft!=null) throw fail("INVALID_STATE");
                    draft=new Draft(UUID.randomUUID(),1,checkedQuestions(ports.generate(context,sections,remaining)));
                    issues=null;
                    yield draftSummary(draft);
                }
                case "validate_draft" -> {
                    current(a);
                    issues=validate(context.target(),sections,draft.questions());
                    if(versions.isEmpty() || versions.getLast().draft().version()!=draft.version())
                        versions.add(new ValidatedVersion(draft,issues));
                    yield value(Map.of("draftId",draft.id().toString(),"version",draft.version(),"valid",issues.isEmpty(),"issues",issues,"academicReviewRequired",true));
                }
                case "revise_draft" -> {
                    current(a);
                    if(issues==null || issues.isEmpty() || revisions>=maxRevisions) throw fail("REVISION_LIMIT");
                    var selected=new ArrayList<Issue>();
                    for(var id:a.get("issueIds")) selected.add(issues.stream().filter(i->i.id().equals(id.asText())).findFirst().orElseThrow(()->fail("INVALID_ARGUMENT")));
                    var revised=checkedQuestions(ports.revise(context,sections,draft,List.copyOf(selected),remaining));
                    revisions++;
                    draft=new Draft(draft.id(),draft.version()+1,revised);
                    issues=null;
                    yield draftSummary(draft);
                }
                case "save_pending" -> {
                    current(a);
                    if(issues==null || !issues.isEmpty() || integer(a,"version")!=draft.version()) throw fail("DRAFT_NOT_VALIDATED");
                    ports.savePending(context,draft,new Evidence(source,extractionId,extractionMode,sections,versions),remaining);
                    saved=draft;
                    yield value(Map.of("draftId",draft.id().toString(),"version",draft.version(),"status","WAITING_REVIEW"));
                }
                default -> throw fail("UNKNOWN_TOOL");
            };
        }
        private void matchesSource(JsonNode a) {
            if(!context.sourceId().equals(string(a,"sourceId"))) throw fail("SOURCE_FORBIDDEN");
        }
        private void current(JsonNode a) {
            if(draft==null || !draft.id().equals(uuid(a,"draftId"))) throw fail("INVALID_STATE");
        }
    }
    private static boolean ocrEligible(Source source) {
        return source.filename().toLowerCase(Locale.ROOT).endsWith(".pdf") && source.bytes()<=3L*1024*1024
                && source.pages()>=1 && source.pages()<=30;
    }
    private static List<Section> checkedSections(List<Section> sections) {
        if(sections==null || sections.size()>MAX_SECTIONS) throw fail("EXTRACTION_LIMIT");
        long length=0; var ids=new HashSet<String>();
        for(var section:sections) {
            if(section==null || !ids.add(section.id())) throw fail("INVALID_EXTRACTION");
            length+=section.text().length();
            if(length>MAX_SOURCE_TEXT) throw fail("EXTRACTION_LIMIT");
        }
        return List.copyOf(sections);
    }
    static List<Question> checkedQuestions(List<Question> questions) {
        if(questions==null || questions.size()>10 || questions.stream().anyMatch(Objects::isNull)) throw fail("INVALID_DRAFT");
        for (var q:questions) {
            if(q.options().size()>10 || tooLong(q.text(),2000) || tooLong(q.explanation(),4000) || tooLong(q.sourceQuote(),1000)
                    || tooLong(q.sectionId(),80) || tooLong(q.level(),10) || tooLong(q.subject(),100) || tooLong(q.topic(),200)
                    || q.options().stream().anyMatch(o->tooLong(o,500))) throw fail("INVALID_DRAFT");
        }
        return List.copyOf(questions);
    }
    private static boolean tooLong(String text,int max) { return text!=null && text.length()>max; }
    static List<Issue> validate(Target target,List<Section> sections,List<Question> questions) {
        var issues=new ArrayList<Issue>(); var prompts=new HashSet<String>();
        var sources=new HashMap<String,String>(); sections.forEach(s->sources.put(s.id(),normalized(s.text())));
        if(questions.size()!=target.count()) issue(issues,0,"COUNT");
        for(int i=0;i<questions.size();i++) {
            Question q=questions.get(i); int n=i+1;
            if(!bounded(q.text(),2000) || !prompts.add(normalized(q.text()))) issue(issues,n,"QUESTION_TEXT");
            if(!target.level().equals(q.level()) || !normalized(target.subject()).equals(normalized(q.subject())) || !normalized(target.topic()).equals(normalized(q.topic()))) issue(issues,n,"TARGET_MISMATCH");
            // Match existing mentor AI and frontend workspace contracts per level.
            int expectedOptions=switch(target.level()){case "SD"->3;case "SMP"->4;default->5;};
            if(q.options().size()!=expectedOptions || q.options().stream().anyMatch(o->!bounded(o,500))
                    || q.options().stream().map(AgentToolRegistry::normalized).distinct().count()!=q.options().size()) issue(issues,n,"OPTIONS");
            if(q.answerIndex()==null || q.answerIndex()<0 || q.answerIndex()>=q.options().size()) issue(issues,n,"ANSWER_INDEX");
            if(!bounded(q.explanation(),4000)) issue(issues,n,"EXPLANATION");
            if(!bounded(q.sourceQuote(),1000) || normalized(q.sourceQuote()).length()<8 || !sources.getOrDefault(q.sectionId(),"").contains(normalized(q.sourceQuote()))) issue(issues,n,"SOURCE_REFERENCE");
        }
        return List.copyOf(issues);
    }
    private static void issue(List<Issue> issues,int question,String code) { issues.add(new Issue("q"+question+"-"+code,question,code)); }
    private static String normalized(String text) { return text==null?"":text.strip().replaceAll("\\s+"," ").toLowerCase(Locale.ROOT); }
    private static JsonNode draftSummary(Draft draft) { return value(Map.of("draftId",draft.id().toString(),"version",draft.version(),"count",draft.questions().size())); }
    private static JsonNode value(Map<String,?> fields) { return JSON.valueToTree(fields); }
    private static void exact(JsonNode a,String... fields) {
        if(!a.isObject() || a.size()!=fields.length || Arrays.stream(fields).anyMatch(f->!a.hasNonNull(f))) throw fail("INVALID_ARGUMENT");
    }
    private static String string(JsonNode a,String field) {
        var n=a.get(field); if(n==null || !n.isTextual() || !bounded(n.asText(),80)) throw fail("INVALID_ARGUMENT"); return n.asText();
    }
    private static UUID uuid(JsonNode a,String field) {
        try { String v=string(a,field); UUID id=UUID.fromString(v); if(!id.toString().equals(v)) throw new IllegalArgumentException(); return id; }
        catch(IllegalArgumentException failure) { throw fail("INVALID_ARGUMENT"); }
    }
    private static int integer(JsonNode a,String field) {
        var n=a.get(field); if(n==null || !n.isIntegralNumber() || !n.canConvertToInt()) throw fail("INVALID_ARGUMENT"); return n.intValue();
    }
    private static AgentFailure fail(String code) { return new AgentFailure(code,false); }
}
