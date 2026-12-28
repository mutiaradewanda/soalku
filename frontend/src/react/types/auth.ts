export type UserRole = "sd" | "smp" | "sma" | "guru";
export type AuthMode = "login" | "register";

export interface BaseUser {
  id: string;
  name: string;
  role: UserRole;
  token: string;
  portalVerified?: boolean;
  profileComplete?: boolean;
  avatarDataUrl?: string | null;
}

export interface SdUser extends BaseUser {
  role: "sd";
  nisn: string;
  grade: string;
  parentName: string;
}

export interface SmpUser extends BaseUser {
  role: "smp";
  nisn: string;
  grade: string;
  contact: string;
}

export interface SmaUser extends BaseUser {
  role: "sma";
  nisn: string;
  grade: string;
  contact: string;
}

export interface GuruUser extends BaseUser {
  role: "guru";
  guruVerifikasi?: "PENDING"|"LEGACY"|"VERIFIED"|"REJECTED"|null;
  nuptkOrNip: string;
  subject: string;
  email: string;
  jenjang: "SD" | "SMP" | "SMA" | "SEMUA";
  isWaliKelas?: boolean;
  kelasWali?: string; // e.g. "Kelas 4", "Kelas 5", "Kelas 6", "Kelas 7-A", "Kelas 10"
  isGuruMapel?: boolean;
  mapelAjar?: string; // e.g. "Matematika", "Bahasa Inggris", "IPAS"
}

export type AuthUser = SdUser | SmpUser | SmaUser | GuruUser;

export interface RegisterSdPayload {
  role: "sd";
  fullName: string;
  nisn: string;
  grade: string;
  parentName: string;
  password: string;
}

export interface RegisterSmpPayload {
  role: "smp";
  fullName: string;
  nisn: string;
  grade: string;
  contact: string;
  password: string;
}

export interface RegisterSmaPayload {
  role: "sma";
  fullName: string;
  nisn: string;
  grade: string;
  contact: string;
  password: string;
}

export interface RegisterGuruPayload {
  role: "guru";
  fullNameWithTitle: string;
  nipOrNuptk: string;
  subject: string;
  email: string;
  jenjang: "SD" | "SMP" | "SMA" | "SEMUA";
  isWaliKelas?: boolean;
  kelasWali?: string;
  isGuruMapel?: boolean;
  mapelAjar?: string;
  password: string;
}

export type RegisterPayload = RegisterSdPayload | RegisterSmpPayload | RegisterSmaPayload | RegisterGuruPayload;

export interface LoginPayload {
  role: UserRole;
  identifier: string;
  password: string;
  jenjang?: "SD" | "SMP" | "SMA" | "SEMUA";
}
