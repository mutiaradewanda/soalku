import React, { createContext, useContext, useState, useEffect } from "react";
import { AuthUser, LoginPayload, RegisterPayload, UserRole } from "../types/auth";
import { authApi } from "../services/authApi";
import { clearToken, getToken } from "../services/apiClient";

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
    const map = raw ? JSON.parse(raw) : {};
    return map[identifier.toLowerCase().trim()] || null;
  } catch {
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const saved = localStorage.getItem("soalku_auth_user");
      return saved && getToken() ? JSON.parse(saved) : null;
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

    const { accessToken } = await authApi.login(email, payload.password);
    const me = await authApi.me().catch((error) => {
      clearToken();
      throw error;
    });
    if ((me.role === "MENTOR") !== (payload.role === "guru")) {
      clearToken();
      throw new Error("Pilih portal yang sesuai dengan akun Anda.");
    }
    const base = { id: String(me.id), token: accessToken, name: me.nama };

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
        name: me.nama,
        nisn: payload.identifier,
        grade: "Kelas 4 SD",
        parentName: "-",
      };
    } else if (payload.role === "smp") {
      loggedInUser = {
        ...base,
        role: "smp",
        name: me.nama,
        nisn: payload.identifier,
        grade: "Kelas 8 SMP",
        contact: payload.identifier,
      };
    } else if (payload.role === "sma") {
      loggedInUser = {
        ...base,
        role: "sma",
        name: me.nama,
        nisn: payload.identifier,
        grade: "Kelas 10 SMA",
        contact: payload.identifier,
      };
    } else {
      loggedInUser = {
        ...base,
        role: "guru",
        name: me.nama,
        nuptkOrNip: payload.identifier,
        subject: "Guru Pembimbing",
        jenjang: payload.jenjang || "SD",
        email: me.email,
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

    const registered = await authApi.register({
      nama: name,
      email,
      password: payload.password,
      role: backendRole,
      kodeUndangan: payload.role === "guru" ? payload.kodePendaftaran : undefined,
    });
    const { accessToken } = await authApi.login(email, payload.password);
    const base = { id: String(registered.id), token: accessToken };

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
