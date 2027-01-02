package id.soalku.bimbingan;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.server.ResponseStatusException;
import java.util.Map;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import static id.soalku.bimbingan.BimbinganDtos.*;

@RestController
@RequestMapping("/api")
class BimbinganController {
    private final BimbinganService service;

    BimbinganController(BimbinganService service) {
        this.service = service;
    }

    @PostMapping("/mentor/bimbingan/undangan")
    @PreAuthorize("hasRole('MENTOR')")
    @ResponseStatus(HttpStatus.CREATED)
    Tiket buat(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Buat request) {
        return service.buat(id(jwt), request);
    }

    @GetMapping("/mentor/bimbingan/undangan")
    @PreAuthorize("hasRole('MENTOR')")
    List<Tiket> undangan(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "0") int page) {
        return service.undangan(id(jwt), page);
    }

    @DeleteMapping("/mentor/bimbingan/undangan/{tiket}")
    @PreAuthorize("hasRole('MENTOR')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cabut(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID tiket) {
        service.cabut(id(jwt), tiket);
    }

    @GetMapping("/mentor/bimbingan/siswa")
    @PreAuthorize("hasRole('MENTOR')")
    List<Siswa> siswa(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "0") int page) {
        return service.siswa(id(jwt), page);
    }

    @GetMapping("/mentor/bimbingan/evaluasi")
    @PreAuthorize("hasRole('MENTOR')")
    List<EvaluasiTopik> evaluasi(@AuthenticationPrincipal Jwt jwt) {
        return service.evaluasi(id(jwt));
    }

    @GetMapping("/mentor/bimbingan/siswa/{siswa}/riwayat")
    @PreAuthorize("hasRole('MENTOR')")
    List<Hasil> riwayatGuru(@AuthenticationPrincipal Jwt jwt,@PathVariable long siswa,@RequestParam(defaultValue="0") int page) {return service.riwayatGuru(id(jwt),siswa,page);}

    @GetMapping("/siswa/bimbingan/guru")
    @PreAuthorize("hasRole('SISWA')")
    List<Tiket> guru(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "0") int page) {
        return service.guru(id(jwt), page);
    }

    @PostMapping("/siswa/bimbingan/hubungkan")
    @PreAuthorize("hasRole('SISWA')")
    Tiket hubungkan(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Hubungkan request) {
        return service.hubungkan(id(jwt), request);
    }

    @DeleteMapping("/siswa/bimbingan/guru/{kode}")
    @PreAuthorize("hasRole('SISWA')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void putuskan(@AuthenticationPrincipal Jwt jwt,@PathVariable String kode) {service.putuskan(id(jwt),kode);}

    @PutMapping("/siswa/bimbingan/hasil/{sesi}")
    @PreAuthorize("hasRole('SISWA')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void hasil(@AuthenticationPrincipal Jwt jwt, @PathVariable String sesi, @Valid @RequestBody SimpanHasil request) {
        if (request.mode() == Mode.BERWAKTU) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Hasil CBT berwaktu harus dikumpulkan melalui sesi server.");
        }
        service.hasil(id(jwt), sesi, request);
    }

    @GetMapping("/siswa/bimbingan/hasil")
    @PreAuthorize("hasRole('SISWA')")
    List<Hasil> riwayat(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "0") int page) {
        return service.riwayat(id(jwt), page);
    }

    @GetMapping("/siswa/bimbingan/catatan")
    @PreAuthorize("hasRole('SISWA')")
    List<Catatan> catatan(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "0") int page) {
        return service.catatan(id(jwt), page);
    }

    @PutMapping("/mentor/bimbingan/siswa/{siswa}/catatan")
    @PreAuthorize("hasRole('MENTOR')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void simpanCatatan(@AuthenticationPrincipal Jwt jwt, @PathVariable long siswa, @Valid @RequestBody SimpanCatatan request) {
        service.simpanCatatan(id(jwt), siswa, request.catatan());
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> gagal(ResponseStatusException failure) {
        return ResponseEntity.status(failure.getStatusCode()).body(Map.of("message", failure.getReason()));
    }

    private long id(Jwt jwt) {
        return Long.parseLong(jwt.getSubject());
    }
}
