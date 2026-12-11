import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// Tauri 期望固定端口，且不希望在 tauri 相关目录变动时热重载
export default defineConfig({
  plugins: [vue()],
  base: "./",
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/screenshots/**", "**/testdata/**"],
    },
  },
  build: {
    target: "chrome110",
    outDir: "dist",
    assetsDir: "assets",
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
  },
});
