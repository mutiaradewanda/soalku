import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { MateriProvider } from "./context/MateriContext";
import { QuizProvider } from "./context/QuizContext";
import { MentorProvider } from "./context/MentorContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { SdDashboard, SmpDashboard, SmaDashboard, GuruDashboard } from "./pages/Dashboards";
import { PilihLatihanPage } from "./pages/PilihLatihanPage";
import { QuizPage } from "./pages/QuizPage";
import { SessionResultPage } from "./pages/SessionResultPage";
import { MentorReviewPage } from "./pages/MentorReviewPage";
import { AgentAssessmentPage } from "./pages/AgentAssessmentPage";
import { PrivateExamPage } from "./pages/PrivateExamPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { ProfilePage } from "./pages/ProfilePage";
import { EvaluationPage } from "./pages/EvaluationPage";
import { PwaInstallPrompt } from "./components/PwaInstallPrompt";
import { PageTransition } from "./components/PageTransition";

// Auth redirect wrapper: jika sudah login dan akses /login atau /register, bisa langsung diarahkan ke dashboard
const AuthRouteGuard: React.FC<{ mode?: "login" | "register" }> = ({ mode = "login" }) => {
  const { user, isAuthenticated, isCheckingSession, getDashboardRoute } = useAuth();
  if (isCheckingSession) return <p role="status" className="p-6 text-center text-sm">Memeriksa akun…</p>;
  if (isAuthenticated && user) {
    return <Navigate to={getDashboardRoute(user.role)} replace />;
  }
  return <LandingPage initialAuthMode={mode} />;
};

export const AppRoutes: React.FC = () => {
  return (
    <AuthProvider>
      <MateriProvider>
        <QuizProvider>
          <MentorProvider>
            <BrowserRouter>
              <PwaInstallPrompt />
              <PageTransition>
                {(displayLocation) => (
                  <Routes location={displayLocation}>
                    {/* Landing Page */}
                    <Route path="/" element={<LandingPage />} />

                    {/* Dedicated Auth Routes */}
                    <Route path="/login" element={<AuthRouteGuard mode="login" />} />
                    <Route path="/register" element={<AuthRouteGuard mode="register" />} />
                    <Route path="/auth" element={<AuthRouteGuard />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />

                    {/* Protected Dashboard Route Siswa SD */}
                    <Route element={<ProtectedRoute allowedRoles={["sd"]} />}>
                      <Route path="/dashboard/sd" element={<SdDashboard />} />
                    </Route>

                    {/* Protected Dashboard Route Siswa SMP */}
                    <Route element={<ProtectedRoute allowedRoles={["smp"]} />}>
                      <Route path="/dashboard/smp" element={<SmpDashboard />} />
                    </Route>

                    {/* Protected Dashboard Route Siswa SMA */}
                    <Route element={<ProtectedRoute allowedRoles={["sma"]} />}>
                      <Route path="/dashboard/sma" element={<SmaDashboard />} />
                    </Route>

                    {/* Protected Dashboard & Review Route Guru / Mentor */}
                    <Route element={<ProtectedRoute allowedRoles={["guru"]} />}>
                      <Route path="/dashboard/guru" element={<GuruDashboard />} />
                      <Route path="/mentor/review" element={<MentorReviewPage />} />
                      <Route path="/mentor/agent" element={<AgentAssessmentPage />} />
                    </Route>

                    {/* Protected Latihan & CBT Routes */}
                    <Route element={<ProtectedRoute allowedRoles={["sd", "smp", "sma", "guru"]} />}>
                      <Route path="/profil" element={<ProfilePage />} />
                      <Route path="/ujian-privat" element={<PrivateExamPage />} />
                      <Route path="/evaluasi" element={<EvaluationPage />} />
                    </Route>
                    <Route element={<ProtectedRoute allowedRoles={["sd", "smp", "sma"]} />}>
                      <Route path="/latihan" element={<PilihLatihanPage />} />
                      <Route path="/latihan/pilih" element={<PilihLatihanPage />} />
                      <Route path="/latihan/quiz" element={<QuizPage />} />
                      <Route path="/latihan/hasil" element={<SessionResultPage />} />
                    </Route>

                    {/* 404 Not Found Page */}
                    <Route path="/404" element={<NotFoundPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                )}
              </PageTransition>
            </BrowserRouter>
          </MentorProvider>
        </QuizProvider>
      </MateriProvider>
    </AuthProvider>
  );
};

export default AppRoutes;
