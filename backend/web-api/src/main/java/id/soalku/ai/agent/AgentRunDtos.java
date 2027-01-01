package id.soalku.ai.agent;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import static id.soalku.ai.agent.AgentDtos.*;

public final class AgentRunDtos {
    private AgentRunDtos() {}
    public record SourceUploadRequest(String filename,Integer sizeBytes,String sha256) {}
    public record SourceReservation(SourceInfo source,String uploadUrl) {
        @Override public String toString(){return "SourceReservation[redacted]";}
    }
    public record StartRequest(UUID sourceId,String jenjang,String mapel,String topik,Integer jumlahSoal,Boolean consent,Boolean ocrConsent) {
        public StartRequest(UUID sourceId,String jenjang,String mapel,String topik,Integer jumlahSoal,Boolean consent){this(sourceId,jenjang,mapel,topik,jumlahSoal,consent,false);}
    }
    public record ReviewRequest(String decision,Integer version,List<Question> questions,String note) {}
    public record SourceInfo(UUID id,String filename,String kind,int sizeBytes,int pages,String sha256,String status,Instant createdAt) {}
    public record RunSummary(UUID id,UUID sourceId,Target target,String state,String model,int attempt,Integer currentVersion,
                             String errorCode,Instant deadline,Instant createdAt,Instant updatedAt) {}
    public record StepView(int attempt,int ordinal,String tool,String outcome,long durationMillis,Instant createdAt,String detail) {}
    public record DraftView(UUID id,int version,String status,String hash,List<Question> questions,List<Issue> validation,
                            Instant reviewedAt,String reviewDecision,String note,String editNote) {}
    public record VersionSummary(int version,String status,String hash,int questionCount,int issueCount,String reviewDecision) {}
    public record ExtractionView(String mode,String sourceHash,List<Section> sections) {}
    public record RunView(RunSummary run,List<StepView> steps,DraftView draft,List<VersionSummary> versions,ExtractionView extraction) {}
}
