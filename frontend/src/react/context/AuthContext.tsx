/// <reference types="vite/client" />
import React, { createContext, useContext, useState, useEffect } from "react";
import { AuthUser, LoginPayload, RegisterPayload, UserRole } from "../types/auth";
import { authApi } from "../services/authApi";
import { ApiError, clearToken, getToken, setToken } from "../services/apiClient";

const isBackendUnavailable = (err: unknown): boolean => {
  return err instanceof ApiError && [0, 404, 405, 408, 502, 503, 504].includes(err.status);
};

function canUseLocalSession(err: unknown): boolean {
  if (!isBackendUnavailable(err)) return false;
  if (import.meta.env.DEV) return true;
  if (err instanceof ApiError && err.code === "API_NOT_CONFIGURED") throw err;
  throw new Error("Layanan akun SoalKu belum dapat dihubungi. Coba lagi nanti.");
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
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

  useEffect(() => {
    if (user) {
      localStorage.setItem("soalku_auth_user", JSON.stringify(user));
    } else {
      localStorage.removeItem("soalku_auth_user");
    }
  }, [user]);

  // Sync session with backend /api/auth/me if token exists
  useEffect(() => {
    const token = getToken();
    if (token) {
      authApi.me().then((me) => {
        if (me?.nama) {
          setUser((prev) => (prev ? { ...prev, name: me.nama } : null));
        }
      }).catch((error) => {
        if (error?.status === 401 || error?.status === 403) {
          clearToken();
          setUser(null);
        } else {
          console.warn("Gagal memeriksa sesi akun.", error);
        }
      });
    }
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
    if (savedProfile && savedProfile.role !== payload.role) {
      throw new Error("Pilih portal yang sesuai dengan akun Anda.");
    }

    const savedEmail = savedProfile?.role === "guru"
      ? savedProfile.email
      : savedProfile && savedProfile.role !== "sd" && savedProfile.contact.includes("@")
        ? savedProfile.contact
        : undefined;
    const email = identifier.includes("@") ? identifier
      : savedEmail ?? `${identifier}@${payload.role === "guru" ? "guru" : "siswa"}.soalku.id`;

    let accessToken = "";
    let me: { id: number | string; nama: string; email: string; role: string } | null = null;
    try {
      const loginRes = await authApi.login(email, payload.password);
      accessToken = loginRes.accessToken;
      me = await authApi.me().catch((error) => {
        clearToken();
        throw error;
      });
      if ((me.role === "MENTOR") !== (payload.role === "guru")) {
        clearToken();
        throw new Error("Pilih portal yang sesuai dengan akun Anda.");
      }
    } catch (err: any) {
      if (!canUseLocalSession(err)) {
        throw err;
      }
      console.warn("Backend auth unavailable, using local fallback session:", err);
      accessToken = "local_token_" + Math.random().toString(36).substring(2);
      setToken(accessToken);
    }

    const fallbackName =
      savedProfile?.name ||
      (identifier.includes("@")
        ? identifier.split("@")[0]
        : payload.role === "guru"
          ? `Guru (${identifier})`
          : `Siswa ${payload.role.toUpperCase()} (${identifier})`);
    const base = {
      id: me ? String(me.id) : savedProfile?.id || "usr_" + Date.now(),
      token: accessToken,
      name: me ? me.nama : fallbackName,
    };

    let loggedInUser: AuthUser;
    if (savedProfile) {
      loggedInUser = {
        ...savedProfile,
        ...base,
      };
    } else if (payload.role === "sd") {
      loggedInUser = {
        ...base,
        role: "sd",
        name: base.name,
        nisn: payload.identifier,
        grade: "Kelas 4 SD",
        parentName: "-",
      };
    } else if (payload.role === "smp") {
      loggedInUser = {
        ...base,
        role: "smp",
        name: base.name,
        nisn: payload.identifier,
        grade: "Kelas 8 SMP",
        contact: payload.identifier,
      };
    } else if (payload.role === "sma") {
      loggedInUser = {
        ...base,
        role: "sma",
        name: base.name,
        nisn: payload.identifier,
        grade: "Kelas 10 SMA",
        contact: payload.identifier,
      };
    } else {
      loggedInUser = {
        ...base,
        role: "guru",
        name: base.name,
        nuptkOrNip: payload.identifier,
        subject: "Guru Pembimbing",
        jenjang: payload.jenjang || "SD",
        email: me?.email || email,
      };
    }

    setUser(loggedInUser);
    return loggedInUser;
  };

  const register = async (payload: RegisterPayload): Promise<AuthUser> => {
    let email = "";
    let name = "";
    let backendRole: "SISWA" | "MENTOR" = "SISWA";

    if (payload.role === "sd") {
      name = payload.fullName;
      email = `${payload.nisn}@siswa.soalku.id`;
      backendRole = "SISWA";
    } else if (payload.role === "smp" || payload.role === "sma") {
      name = payload.fullName;
      email = payload.contact.includes("@") ? payload.contact : `${payload.nisn}@siswa.soalku.id`;
      backendRole = "SISWA";
    } else {
      name = payload.fullNameWithTitle;
      email = payload.email;
      backendRole = "MENTOR";
    }

    let id = "usr_" + Date.now();
    let accessToken = "";
    try {
      const registered = await authApi.register({
        nama: name,
        email,
        password: payload.password,
        role: backendRole,
        kodeUndangan: payload.role === "guru" ? payload.kodePendaftaran : undefined,
      });
      const loginRes = await authApi.login(email, payload.password);
      id = String(registered.id);
      accessToken = loginRes.accessToken;
    } catch (err: any) {
      if (!canUseLocalSession(err)) {
        throw err;
      }
      console.warn("Backend register unavailable, using local fallback session:", err);
      accessToken = "local_token_" + Math.random().toString(36).substring(2);
      setToken(accessToken);
    }
    const base = { id, token: accessToken };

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
        isAuthenticated: !!user,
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
