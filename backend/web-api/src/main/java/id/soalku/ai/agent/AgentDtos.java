package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.util.*;

/** Server-owned data. Neither an AI tool call nor a browser supplies an owner. */
public final class AgentDtos {
    private AgentDtos() {}
    public enum State { WAITING_REVIEW, NEEDS_INPUT, FAILED, CANCELED }
    public record Target(String level, String subject, String topic, int count) {
        public Target {
            if (level == null || !Set.of("SD","SMP","SMA").contains(level) || !bounded(subject,100) || !bounded(topic,200)
                    || count < 1 || count > 10) throw new IllegalArgumentException("Invalid assessment target");
        }
        @Override public String toString() { return "Target[redacted]"; }
    }
    public record RunContext(UUID runId, long ownerId, String sourceId, Target target, boolean ocrConsent) {
        public RunContext(UUID runId,long ownerId,String sourceId,Target target) {this(runId,ownerId,sourceId,target,false);}
        public RunContext {
            Objects.requireNonNull(runId); Objects.requireNonNull(target);
            if (ownerId <= 0 || sourceId == null || !sourceId.matches("[A-Za-z0-9_-]{1,80}"))
                throw new IllegalArgumentException("Invalid agent context");
        }
    }
    public record Source(String id, long ownerId, String filename, long bytes, int pages, String sha256) {
        public Source {
            if (!bounded(id,80) || ownerId<=0 || !bounded(filename,255) || bytes<1 || pages<0 || sha256==null || !sha256.matches("[a-f0-9]{64}"))
                throw new IllegalArgumentException("Invalid source metadata");
        }
        @Override public String toString() { return "Source[redacted]"; }
    }
    public record Section(String id, String label, String text) {
        public Section {
            if (!bounded(id,80) || !bounded(label,255) || !bounded(text,100_000))
                throw new IllegalArgumentException("Invalid extracted section");
        }
        @Override public String toString() { return "Section[redacted]"; }
    }
    /** A source quote must be present in the extracted section; academic correctness is not implied. */
    public record Question(String text, List<String> options, Integer answerIndex, String explanation,
                           String sectionId, String sourceQuote, String level, String subject, String topic) {
        public Question { options = options == null ? List.of() : Collections.unmodifiableList(new ArrayList<>(options)); }
        @Override public String toString() { return "Question[redacted]"; }
    }
    public record Draft(UUID id, int version, List<Question> questions) {
        public Draft { Objects.requireNonNull(id); questions = List.copyOf(questions); }
        @Override public String toString() { return "Draft[id="+id+",version="+version+"]"; }
    }
    public record Issue(String id, int question, String code) {}
    public record ValidatedVersion(Draft draft,List<Issue> issues) {
        public ValidatedVersion { Objects.requireNonNull(draft); issues=List.copyOf(issues); }
    }
    /** Private evidence for persistence and revalidation, never part of public steps or logs. */
    public record Evidence(Source source, UUID extractionId, String mode,List<Section> sections,List<ValidatedVersion> versions) {
        public Evidence {
            Objects.requireNonNull(source);Objects.requireNonNull(extractionId);Objects.requireNonNull(mode);
            sections=List.copyOf(sections);versions=List.copyOf(versions);
        }
        @Override public String toString() { return "Evidence[redacted]"; }
    }
    public record ToolCall(String id, String name, JsonNode args) {
        public ToolCall {
            Objects.requireNonNull(name); Objects.requireNonNull(args); args = args.deepCopy();
        }
        @Override public JsonNode args() { return args.deepCopy(); }
        @Override public String toString() { return "ToolCall[name="+name+"]"; }
    }
    /** The original model content is opaque: do not drop thoughtSignature or rebuild its parts. */
    public record Turn(JsonNode content, List<ToolCall> calls) {
        public Turn { content = content.deepCopy(); calls = List.copyOf(calls); }
        @Override public JsonNode content() { return content.deepCopy(); }
        @Override public String toString() { return "Turn[calls="+calls.size()+"]"; }
    }
    @FunctionalInterface
    public interface AgentModel {
        Turn next(List<JsonNode> conversation, List<JsonNode> declarations, Duration remaining);
    }
    public record Step(int ordinal, String tool, String outcome, long durationMillis,String detail) {
        public Step(int ordinal,String tool,String outcome,long durationMillis){this(ordinal,tool,outcome,durationMillis,null);}
    }
    public record Result(State state, String code, List<Step> steps, Draft draft) {
        public Result { steps = List.copyOf(steps); }
    }
    static boolean bounded(String s, int max) { return s != null && !s.isBlank() && s.length() <= max; }
}
