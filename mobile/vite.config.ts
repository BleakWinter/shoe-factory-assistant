import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  base: "/mobile/",
  server: {
    port: 5174,
    host: "0.0.0.0",
    proxy: {
      "/api": {
        target: process.env.SHOE_API_TARGET || "http://localhost:8081",
        changeOrigin: true,
      },
    },
  },
});
