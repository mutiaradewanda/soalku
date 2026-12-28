// Legacy browser-only photos are read only for the user's explicit import.
const AVATAR_PREFIX = "soalku_avatar_";
const JPEG_PREFIX = "data:image/jpeg;base64,";
const MAX_DATA_URL = JPEG_PREFIX.length + 4 * Math.ceil(65536 / 3);

export function getLegacyProfileAvatar(userId: string): string | null {
  try {
    const value = localStorage.getItem(`${AVATAR_PREFIX}${userId}`);
    return value?.startsWith(JPEG_PREFIX) && value.length <= MAX_DATA_URL ? value : null;
  } catch { return null; }
}

export function removeLegacyProfileAvatar(userId: string): void {
  try { localStorage.removeItem(`${AVATAR_PREFIX}${userId}`); } catch { /* Server remains authoritative. */ }
}

export function resizeImageToAvatarDataUrl(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    return Promise.reject(new Error("Pilih foto JPG, PNG, atau WebP."));
  if (file.size > 5 * 1024 * 1024 || file.size === 0)
    return Promise.reject(new Error("Ukuran berkas foto maksimal 5 MB."));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 160;
          const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Browser tidak dapat memproses foto.");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const result = canvas.toDataURL("image/jpeg", 0.85);
          if (!result.startsWith(JPEG_PREFIX) || result.length > MAX_DATA_URL) throw new Error("Foto hasil kompresi tidak valid.");
          resolve(result);
        } catch (error) { reject(error); }
      };
      img.onerror = () => reject(new Error("Berkas gambar tidak dapat dibaca."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas foto."));
    reader.readAsDataURL(file);
  });
}
