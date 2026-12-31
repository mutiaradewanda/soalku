package id.soalku.ai.agent;

import java.io.IOException;
import java.util.*;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import static id.soalku.ai.agent.AgentRunDtos.*;

@RestController
@RequestMapping("/api/mentor/agent")
@PreAuthorize("hasRole('MENTOR')")
class AgentRunController {
    private final AgentRunService service;
    AgentRunController(AgentRunService service){this.service=service;}
    private long owner(Jwt jwt){return Long.parseLong(jwt.getSubject());}
    private static <T>ResponseEntity<T> response(HttpStatus status,T body){
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(body);
    }
    @PostMapping(value="/sources",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<SourceInfo> upload(@AuthenticationPrincipal Jwt jwt,@RequestPart("file") MultipartFile file){
        if(file.isEmpty()||file.getSize()>10L*1024*1024)throw AgentRunException.bad("INVALID_SOURCE","Berkas kosong atau lebih besar dari 10 MB.");
        try{return response(HttpStatus.CREATED,service.upload(owner(jwt),file.getOriginalFilename(),file.getBytes()));}
        catch(IOException ex){throw AgentRunException.bad("INVALID_SOURCE","Berkas tidak dapat dibaca.");}
    }
    @PostMapping("/sources/upload-url")
    ResponseEntity<SourceReservation> reserve(@AuthenticationPrincipal Jwt jwt,@RequestBody SourceUploadRequest request){
        return response(HttpStatus.OK,service.reserveCloud(owner(jwt),request));
    }
    @PostMapping("/sources/{id}/finalize")
    ResponseEntity<SourceInfo> finalizeUpload(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){
        return response(HttpStatus.OK,service.finalizeCloud(owner(jwt),id));
    }
    @DeleteMapping("/sources/{id}")
    ResponseEntity<Void> deleteSource(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){
        service.deleteSource(owner(jwt),id);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }
    @GetMapping("/sources")
    ResponseEntity<List<SourceInfo>> sources(@AuthenticationPrincipal Jwt jwt){
        return response(HttpStatus.OK,service.sources(owner(jwt)));
    }
    @PostMapping("/runs")
    ResponseEntity<RunSummary> start(@AuthenticationPrincipal Jwt jwt,@RequestHeader(value="Idempotency-Key",required=false)String key,@RequestBody StartRequest req){
        return response(HttpStatus.ACCEPTED,service.start(owner(jwt),key,req));
    }
    @GetMapping("/runs")
    ResponseEntity<List<RunSummary>> list(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0")int page){
        return response(HttpStatus.OK,service.runs(owner(jwt),page));
    }
    @GetMapping("/runs/{id}")
    ResponseEntity<RunView> view(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){
        return response(HttpStatus.OK,service.view(owner(jwt),id));
    }
    @PostMapping("/runs/{id}/cancel")
    ResponseEntity<RunSummary> cancel(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){
        return response(HttpStatus.OK,service.cancel(owner(jwt),id));
    }
    @PostMapping("/runs/{id}/review")
    ResponseEntity<RunView> review(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestBody ReviewRequest req){
        return response(HttpStatus.OK,service.review(owner(jwt),id,req));
    }
    @GetMapping("/drafts/approved")
    ResponseEntity<List<AgentDraftService.ApprovedDraftSummary>> approvedDrafts(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0")int page){
        return response(HttpStatus.OK,service.approvedDrafts(owner(jwt),page));
    }
    @GetMapping("/drafts/approved/{id}")
    ResponseEntity<AgentDraftService.ApprovedDraftSummary> approved(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestParam int version){
        return response(HttpStatus.OK,service.approvedDraft(owner(jwt),id,version));
    }
    @ExceptionHandler(AgentRunException.class)
    ResponseEntity<Map<String,String>> rejected(AgentRunException error){
        return response(error.status(),Map.of("code",error.code(),"message",error.getMessage()));
    }
    @ExceptionHandler(AgentFailure.class)
    ResponseEntity<Map<String,String>> storedData(AgentFailure error){
        return response(HttpStatus.INTERNAL_SERVER_ERROR,Map.of("code","AGENT_ERROR","message","Data agen tidak dapat diproses."));
    }
}
