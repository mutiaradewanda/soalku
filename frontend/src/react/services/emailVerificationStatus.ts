export type EmailVerificationStatus = { enabled: boolean; verified: boolean };

export function emailVerificationStatusText(status: EmailVerificationStatus | null, failed: boolean): string {
  if (failed) return "Status verifikasi email gagal dimuat. Muat ulang halaman untuk mencoba lagi.";
  if (!status) return "Memeriksa status verifikasi email…";
  return status?.verified ? "Email telah diverifikasi." : status?.enabled ? "Verifikasi email untuk mengaktifkan pemulihan password." : "Verifikasi email belum tersedia.";
}
