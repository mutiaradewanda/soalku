import React from "react";
import ReactDOM from "react-dom/client";
import AppRoutes from "./AppRoutes";
import "./index.css";

// Service Worker Registration for PWA Installation, Offline Support, and Auto-Update
if (import.meta.env.PROD && window.isSecureContext && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    let refreshing = false;
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        console.log("[SoalKu PWA] ServiceWorker aktif dengan scope:", registration.scope);

        const checkForUpdate = () => {
          registration.update().catch(() => {});
        };

        // Langsung cek update begitu app dibuka, saat kembali aktif, dan berkala
        checkForUpdate();
        window.addEventListener("focus", checkForUpdate);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") {
            checkForUpdate();
          }
        });
        window.setInterval(checkForUpdate, 3 * 60 * 1000);
      })
      .catch((error) => {
        console.warn("[SoalKu PWA] ServiceWorker pendaftaran ditunda:", error);
      });
  });
}

const rootElement = document.getElementById("root");

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <AppRoutes />
    </React.StrictMode>
  );
}
