const AVATAR_PREFIX = "soalku_avatar_";

export function getProfileAvatar(userId?: string): string | null {
  if (!userId) return null;
  try {
    return localStorage.getItem(`${AVATAR_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function saveProfileAvatar(userId: string, dataUrl: string): void {
  try {
    localStorage.setItem(`${AVATAR_PREFIX}${userId}`, dataUrl);
  } catch {
    // Ignore storage quota errors
  }
}

export function removeProfileAvatar(userId: string): void {
  try {
    localStorage.removeItem(`${AVATAR_PREFIX}${userId}`);
  } catch {
    // Ignore
  }
}

export function resizeImageToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 160;
        const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => reject(new Error("Berkas gambar tidak dapat dibaca."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas foto."));
    reader.readAsDataURL(file);
  });
}
