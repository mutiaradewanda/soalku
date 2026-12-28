import { getSessionIdentity } from "./apiClient.ts";

// One instance belongs to the AuthProvider, not to a page that may unmount during a write.
export function createProfileMutationGuard() {
  let pending: { identity: string; marker: symbol } | null = null;
  return async function run<T>(token: string, action: (identity: string) => Promise<T>): Promise<T> {
    const identity = getSessionIdentity(token);
    if (!identity || getSessionIdentity() !== identity) throw new Error("Akun telah berubah.");
    if (pending?.identity === identity) throw new Error("Perubahan profil sebelumnya masih diproses. Coba lagi.");
    const marker = Symbol();
    pending = { identity, marker };
    try {
      const result = await action(identity);
      if (getSessionIdentity() !== identity) throw new Error("Akun telah berubah.");
      return result;
    } finally {
      if (pending?.marker === marker) pending = null;
    }
  };
}
