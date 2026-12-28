package id.soalku.auth;

import id.soalku.core.JenjangSiswa;
import id.soalku.core.Role;
import id.soalku.persistence.auth.PenggunaEntity;

public record UserResponse(Long id, String nama, String email, Role role, JenjangSiswa jenjangSiswa, ProfileService.Profile profil, String avatarDataUrl) {
    static UserResponse from(PenggunaEntity user, ProfileService.Profile profil, String avatarDataUrl) {
        return new UserResponse(user.getId(), user.getNama(), user.getEmail(), user.getRole(), user.getJenjangSiswa(), profil, avatarDataUrl);
    }
}
