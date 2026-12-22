/// <reference types="vite/client" />
import React, { createContext, useContext, useState, useEffect } from "react";
import { AuthUser, BaseUser, GuruUser, LoginPayload, RegisterPayload, UserRole } from "../types/auth";
import { authApi, BackendPortal, BackendUserResponse } from "../services/authApi";
import { ApiError, clearToken, getToken, setToken } from "../services/apiClient";

const isBackendUnavailable = (err: unknown): boolean => {
  return err instanceof ApiError && [0, 404, 405, 408, 502, 503, 504].includes(err.status);
};

function canUseLocalSession(err: unknown): boolean {
  if (!isBackendUnavailable(err)) return false;
  if (import.meta.env.DEV) return true;
  if (err instanceof ApiError && err.code === "API_NOT_CONFIGURED") throw err;
  if (err instanceof ApiError && (err.status === 504 || err.status === 408)) {
    throw new Error("Server sedang bangun dari mode hemat (cold start). Tunggu beberapa detik lalu klik Masuk lagi.");
  }
  throw new Error("Layanan akun SoalKu belum dapat dihubungi. Coba lagi nanti.");
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isCheckingSession: boolean;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  logout: () => void;
  getDashboardRoute: (role: UserRole) => string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const USERS_STORAGE_KEY = "soalku_registered_users";

const saveRegisteredProfile = (identifier: string, user: AuthUser) => {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[identifier.toLowerCase().trim()] = { ...user, token: "" };
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
};

const getRegisteredProfile = (identifier: string): AuthUser | null => {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    const map: Record<string, AuthUser> = raw ? JSON.parse(raw) : {};
    const key = identifier.toLowerCase().trim();
    if (map[key]) return map[key];
    return (
      Object.values(map).find((u) => {
        if (!u) return false;
        if (u.name?.toLowerCase().trim() === key) return true;
        if (u.role === "guru") {
          return (
            u.email?.toLowerCase().trim() === key ||
            u.nuptkOrNip?.toLowerCase().trim() === key
          );
        }
        return (
          u.nisn?.toLowerCase().trim() === key ||
          ("contact" in u && u.contact?.toLowerCase().trim() === key)
        );
      }) || null
    );
  } catch {
    return null;
  }
};

const portals: Record<UserRole, BackendPortal> = {
  sd: "SD",
  smp: "SMP",
  sma: "SMA",
  guru: "GURU",
};

function accountRole(account: BackendUserResponse): UserRole | null {
  if (account.role === "MENTOR") return "guru";
  if (account.jenjangSiswa === "SD") return "sd";
  if (account.jenjangSiswa === "SMP") return "smp";
  if (account.jenjangSiswa === "SMA") return "sma";
  return null;
}

function sessionProfile(
  base: BaseUser,
  identifier: string,
  email: string,
  saved: AuthUser | null,
  mentorLevel?: GuruUser["jenjang"],
): AuthUser {
  if (saved?.role === base.role && saved.id === base.id) {
    return { ...saved, id: base.id, name: base.name, token: base.token, portalVerified: base.portalVerified };
  }
  switch (base.role) {
    case "sd":
      return { ...base, role: "sd", nisn: identifier, grade: "Kelas 4 SD", parentName: "-" };
    case "smp":
      return { ...base, role: "smp", nisn: identifier, grade: "Kelas 8 SMP", contact: email };
    case "sma":
      return { ...base, role: "sma", nisn: identifier, grade: "Kelas 10 SMA", contact: email };
    case "guru":
      return { ...base, role: "guru", nuptkOrNip: identifier, subject: "Guru Pembimbing", jenjang: mentorLevel ?? "SD", email };
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const saved = localStorage.getItem("soalku_auth_user");
      const token = getToken();
      if (import.meta.env.PROD && token?.startsWith("local_token_")) {
        clearToken();
        return null;
      }
      return saved && token ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [isCheckingSession, setIsCheckingSession] = useState(() =>
    Boolean(user && !getToken()?.startsWith("local_token_"))
  );

  useEffect(() => {
    if (user) {
      localStorage.setItem("soalku_auth_user", JSON.stringify(user));
    } else {
      localStorage.removeItem("soalku_auth_user");
    }
  }, [user]);

  useEffect(() => {
    const token = getToken();
    const cached = user;
    if (!cached || !token || token.startsWith("local_token_")) return;

    let active = true;
    authApi.me(token).then((account) => {
      if (!active || getToken() !== token) return;
      const role = accountRole(account);
      if (!role || String(account.id) !== cached.id) {
        clearToken();
        setUser(null);
        return;
      }
      setUser(sessionProfile(
        { id: String(account.id), name: account.nama, role, token, portalVerified: true },
        account.email, account.email, cached,
      ));
    }).catch((error) => {
      const currentToken = getToken();
      if (!active || (currentToken !== null && currentToken !== token)) return;
      if ((error instanceof ApiError && [401, 403, 409].includes(error.status)) || !cached.portalVerified) {
        clearToken();
        setUser(null);
      } else {
        console.warn("Gagal memeriksa sesi akun.", error);
      }
    }).finally(() => {
      if (active) setIsCheckingSession(false);
    });
    return () => { active = false; };
  }, []);

  const getDashboardRoute = (role: UserRole): string => {
    switch (role) {
      case "sd":
        return "/dashboard/sd";
      case "smp":
        return "/dashboard/smp";
      case "sma":
        return "/dashboard/sma";
      case "guru":
        return "/dashboard/guru";
    }
  };

  const login = async (payload: LoginPayload): Promise<AuthUser> => {
    const identifier = payload.identifier.trim();
    const savedProfile = getRegisteredProfile(identifier);
    const savedEmail = savedProfile?.role === "guru"
      ? savedProfile.email
      : savedProfile && savedProfile.role !== "sd" && savedProfile.contact?.includes("@")
        ? savedProfile.contact
        : undefined;
    const email = identifier.includes("@") ? identifier
      : savedEmail ?? `${identifier}@${payload.role === "guru" ? "guru" : "siswa"}.soalku.id`;

    let loggedInUser: AuthUser;
    try {
      const { accessToken } = await authApi.login({ email, password: payload.password, portal: portals[payload.role] });
      const account = await authApi.me(accessToken);
      const role = accountRole(account);
      if (role !== payload.role) throw new Error("Pilih portal yang sesuai dengan akun Anda.");
      loggedInUser = sessionProfile(
        { id: String(account.id), name: account.nama, role, token: accessToken, portalVerified: true },
        identifier, account.email, savedProfile, payload.jenjang,
      );
    } catch (error) {
      if (!canUseLocalSession(error)) throw error;
      if (!savedProfile || !savedProfile.id.startsWith("usr_") || savedProfile.role !== payload.role) {
        throw new Error("Layanan login SoalKu belum dapat dihubungi. Coba lagi nanti.");
      }
      loggedInUser = { ...savedProfile, token: "local_token_" + Math.random().toString(36).substring(2) };
    }

    setToken(loggedInUser.token);
    setUser(loggedInUser);
    return loggedInUser;
  };

  const register = async (payload: RegisterPayload): Promise<AuthUser> => {
    let email = "";
    let name = "";
    if (payload.role === "sd") {
      name = payload.fullName;
      email = `${payload.nisn}@siswa.soalku.id`;
    } else if (payload.role === "smp" || payload.role === "sma") {
      name = payload.fullName;
      email = payload.contact.includes("@") ? payload.contact : `${payload.nisn}@siswa.soalku.id`;
    } else {
      name = payload.fullNameWithTitle;
      email = payload.email;
    }

    let id = "usr_" + Date.now();
    let accessToken = "";
    let portalVerified = false;
    const portal = portals[payload.role];
    try {
      const registered = await authApi.register({
        nama: name,
        email,
        password: payload.password,
        role: portal === "GURU" ? "MENTOR" : "SISWA",
        jenjangSiswa: portal === "GURU" ? undefined : portal,
        kodeUndangan: payload.role === "guru" ? payload.kodePendaftaran : undefined,
      });
      if (accountRole(registered) !== payload.role) throw new Error("Jenjang pendaftaran belum terverifikasi.");
      const loginRes = await authApi.login({ email, password: payload.password, portal });
      id = String(registered.id);
      accessToken = loginRes.accessToken;
      portalVerified = true;
    } catch (err: any) {
      if (!canUseLocalSession(err)) {
        throw err;
      }
      console.warn("Backend register unavailable, using local fallback session:", err);
      accessToken = "local_token_" + Math.random().toString(36).substring(2);
    }
    setToken(accessToken);
    const base = { id, token: accessToken, portalVerified };

    let newUser: AuthUser;
    if (payload.role === "sd") {
      newUser = {
        ...base,
        role: "sd",
        name: payload.fullName,
        nisn: payload.nisn,
        grade: payload.grade,
        parentName: payload.parentName,
      };
      saveRegisteredProfile(email, newUser);
      saveRegisteredProfile(payload.nisn, newUser);
    } else if (payload.role === "smp") {
      newUser = {
        ...base,
        role: "smp",
        name: payload.fullName,
        nisn: payload.nisn,
        grade: payload.grade,
        contact: payload.contact,
      };
      saveRegisteredProfile(email, newUser);
      saveRegisteredProfile(payload.nisn, newUser);
    } else if (payload.role === "sma") {
      newUser = {
        ...base,
        role: "sma",
        name: payload.fullName,
        nisn: payload.nisn,
        grade: payload.grade,
        contact: payload.contact,
      };
      saveRegisteredProfile(email, newUser);
      saveRegisteredProfile(payload.nisn, newUser);
    } else {
      newUser = {
        ...base,
        role: "guru",
        name: payload.fullNameWithTitle,
        nuptkOrNip: payload.nipOrNuptk,
        subject: payload.subject,
        email: payload.email,
        jenjang: payload.jenjang || "SMP",
        isWaliKelas: payload.isWaliKelas,
        kelasWali: payload.kelasWali,
        isGuruMapel: payload.isGuruMapel,
        mapelAjar: payload.mapelAjar,
      };
      saveRegisteredProfile(email, newUser);
      saveRegisteredProfile(payload.nipOrNuptk, newUser);
      saveRegisteredProfile(payload.fullNameWithTitle, newUser);
    }

    setUser(newUser);
    return newUser;
  };

  const logout = () => {
    authApi.logout();
    setUser(null);
    localStorage.removeItem("soalku_auth_user");
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user && !isCheckingSession,
        isCheckingSession,
        login,
        register,
        logout,
        getDashboardRoute,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth harus digunakan di dalam AuthProvider");
  }
  return context;
};
