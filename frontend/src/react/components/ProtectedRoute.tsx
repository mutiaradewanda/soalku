import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { UserRole } from "../types/auth";

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles }) => {
  const { user, isAuthenticated, isCheckingSession, getDashboardRoute } = useAuth();
  const location=useLocation();

  if (isCheckingSession) return <p role="status" className="p-6 text-center text-sm">Memeriksa akun…</p>;

  // 1. Jika belum login, tahan di alur login/register dan jangan buka landing page utama
  if (!isAuthenticated || !user) {
    return <Navigate to="/auth" replace />;
  }

  // 2. Jika akun role mencoba akses dashboard role lain, alihkan ke dashboard miliknya
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getDashboardRoute(user.role)} replace />;
  }

  if(user.role==="guru" && (user.guruVerifikasi==="PENDING"||user.guruVerifikasi==="REJECTED") && location.pathname!=="/profil") return <Navigate to="/profil" replace />;
  return <Outlet />;
};
