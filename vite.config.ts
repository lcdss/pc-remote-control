import solid from "@solidjs/vite-plugin";
import solidRules from "eslint-plugin-solid/configs/v2";
import { defineConfig } from "vite-plus";

const host = process.env.TAURI_DEV_HOST;

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [solid()],

  fmt: {
    printWidth: 120,
    ignorePatterns: ["src-tauri", ".vscode", "*.md"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "import", "jsx-a11y"],
    jsPlugins: ["eslint-plugin-solid"],
    settings: solidRules.settings,
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["src-tauri"],
    rules: {
      ...solidRules.rules,
      // Functions of this app that track what they are given
      "solid/reactivity": [
        "error",
        { customReactiveFunctions: ["closeSheetWhen", "createBackButton", "followRemote"] },
      ],
      "jsx-a11y/control-has-associated-label": ["warn", { depth: 4 }],
      // They only know React's htmlFor, and tags that read worse here
      "jsx-a11y/label-has-associated-control": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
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
