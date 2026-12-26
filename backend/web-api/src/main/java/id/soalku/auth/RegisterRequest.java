package id.soalku.auth;

import id.soalku.core.JenjangSiswa;
import id.soalku.core.Role;
import jakarta.validation.constraints.*;

public record RegisterRequest(
        @NotBlank @Size(max = 150) String nama,
        @NotBlank @Email @Size(max = 254) String email,
        @NotBlank @Size(min = 8, max = 72) String password,
        @NotNull Role role,
        JenjangSiswa jenjangSiswa,
        @Size(max = 100) String kodeUndangan, @jakarta.validation.Valid ProfileService.Profile profil) {
    @Override
    public String toString() { return "RegisterRequest[credentials=REDACTED]"; }
}
