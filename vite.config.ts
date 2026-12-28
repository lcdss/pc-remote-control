import react from "@vitejs/plugin-react";
import UnoCSS from "unocss/vite";
import { defineConfig } from "vite-plus";

const host = process.env.TAURI_DEV_HOST;

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), UnoCSS()],

  fmt: {
    printWidth: 120,
    ignorePatterns: ["src-tauri", ".vscode", "*.md"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "import", "jsx-a11y"],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["src-tauri"],
    rules: {
      "import/no-default-export": "error",
      "typescript/no-floating-promises": "error",
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
    },
    overrides: [{ files: ["*.config.ts"], rules: { "import/no-default-export": "off" } }],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
