import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proxy = {
  '/api': { target: process.env.SOALKU_DEV_API_URL || 'http://127.0.0.1:8080', changeOrigin: true },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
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
