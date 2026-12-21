package id.soalku.auth;

import jakarta.validation.constraints.*;

public record LoginRequest(
        @NotBlank @Email @Size(max = 254) String email,
        @NotBlank @Size(max = 72) String password,
        @NotNull Portal portal) {
    public enum Portal {
        SD("Siswa SD"), SMP("Siswa SMP"), SMA("Siswa SMA"), GURU("Guru");

        final String label;

        Portal(String label) { this.label = label; }
    }

    @Override
    public String toString() { return "LoginRequest[credentials=REDACTED]"; }
}
