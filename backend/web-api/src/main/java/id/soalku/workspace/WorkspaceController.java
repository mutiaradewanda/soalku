package id.soalku.workspace;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
class WorkspaceController {
    private final WorkspaceService service;private final WorkspaceSourceService sources;
    WorkspaceController(WorkspaceService service,WorkspaceSourceService sources){this.service=service;this.sources=sources;}
    private long owner(Jwt jwt){return Long.parseLong(jwt.getSubject());}
    @GetMapping("/siswa/modul") @PreAuthorize("hasRole('SISWA')") List<JsonNode> modules(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0")int page){return service.modules(owner(jwt),page);}
    @PutMapping("/siswa/modul/{id}") @PreAuthorize("hasRole('SISWA')") JsonNode saveModule(@AuthenticationPrincipal Jwt jwt,@PathVariable long id,@RequestBody JsonNode body){service.validateModule(owner(jwt),id,body);return service.saveModule(owner(jwt),id,body,sources.verify(owner(jwt),id,body));}
    @DeleteMapping("/siswa/modul/{id}") @PreAuthorize("hasRole('SISWA')") @ResponseStatus(HttpStatus.NO_CONTENT) void deleteModule(@AuthenticationPrincipal Jwt jwt,@PathVariable long id){service.deleteModule(owner(jwt),id);}
    record SourceRequest(String name,int size,String sha256) {}
    @PostMapping("/siswa/modul/{id}/source/upload-url") @PreAuthorize("hasRole('SISWA')")
    ResponseEntity<WorkspaceSourceService.Reservation> reserve(@AuthenticationPrincipal Jwt jwt,@PathVariable long id,@RequestBody SourceRequest body) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).body(sources.reserve(owner(jwt),id,body.name(),body.size(),body.sha256()));
    }
    @GetMapping("/siswa/modul/{id}/source/download-url") @PreAuthorize("hasRole('SISWA')")
    ResponseEntity<Map<String,String>> download(@AuthenticationPrincipal Jwt jwt,@PathVariable long id) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).body(Map.of("url",sources.download(owner(jwt),id)));
    }
    @GetMapping("/mentor/bank-soal") @PreAuthorize("hasRole('MENTOR')") List<JsonNode> bank(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0")int page){return service.bank(owner(jwt),page);}
    @PostMapping("/mentor/bank-soal") @PreAuthorize("hasRole('MENTOR')") List<JsonNode> addBank(@AuthenticationPrincipal Jwt jwt,@RequestBody List<JsonNode> body){return service.addBank(owner(jwt),body);}
    @PutMapping("/mentor/bank-soal/{id}") @PreAuthorize("hasRole('MENTOR')") JsonNode editBank(@AuthenticationPrincipal Jwt jwt,@PathVariable long id,@RequestBody JsonNode body){return service.editBank(owner(jwt),id,body);}
    record Decision(List<Long> ids,String status,String catatan){}
    @PostMapping("/mentor/bank-soal/review") @PreAuthorize("hasRole('MENTOR')") List<JsonNode> decide(@AuthenticationPrincipal Jwt jwt,@RequestBody Decision body){return service.decide(owner(jwt),body.ids(),body.status(),body.catatan());}
    @DeleteMapping("/mentor/bank-soal") @PreAuthorize("hasRole('MENTOR')") @ResponseStatus(HttpStatus.NO_CONTENT) void clearBank(@AuthenticationPrincipal Jwt jwt){service.clearBank(owner(jwt));}
    @GetMapping("/siswa/bank-soal") @PreAuthorize("hasRole('SISWA')") List<JsonNode> approved(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0")int page){return service.approved(owner(jwt),page);}
    @ExceptionHandler(ResponseStatusException.class) ResponseEntity<Map<String,String>> fail(ResponseStatusException e){return ResponseEntity.status(e.getStatusCode()).body(Map.of("message",e.getReason()==null?"Permintaan tidak valid.":e.getReason()));}
}
