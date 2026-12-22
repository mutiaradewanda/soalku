import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const proxy = {
  '/api': { target: process.env.SOALKU_DEV_API_URL || 'http://127.0.0.1:8080', changeOrigin: true },
};

/** Stamps a unique build version into dist/sw.js so installed PWAs auto-update on every deploy. */
function stampServiceWorkerVersion(): Plugin {
  return {
    name: "stamp-sw-version",
    apply: "build",
    closeBundle() {
      const swPath = path.resolve(__dirname, "dist", "sw.js");
      if (!fs.existsSync(swPath)) return;
      const version = `v${Date.now()}`;
      const content = fs.readFileSync(swPath, "utf-8");
      fs.writeFileSync(swPath, content.replace("__SOALKU_SW_VERSION__", version), "utf-8");
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), stampServiceWorkerVersion()],
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'lucide-icons': ['lucide-react'],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: true,
    proxy,
  },
  preview: { proxy },
});
