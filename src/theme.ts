import { setTheme as setAppTheme } from "@tauri-apps/api/app";
import { createSignal } from "solid-js";
import { isTauriDesktop } from "./utils";

export const THEMES = { system: "System", light: "Light", dark: "Dark" };

export type Theme = keyof typeof THEMES;

const STORAGE_KEY = "theme";
const [theme, writeTheme] = createSignal<Theme>(readSaved());

export { theme };

function readSaved(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY);

  return saved === "light" || saved === "dark" ? saved : "system";
}

/** Without a data-theme the styles follow the device. */
function apply(theme: Theme) {
  if (theme === "system") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }

  // The window's frame. Android has no such setting
  if (isTauriDesktop) {
    setAppTheme(theme === "system" ? null : theme).catch(console.error);
  }
}

export function applySavedTheme() {
  apply(readSaved());
}

export function setTheme(theme: Theme) {
  localStorage.setItem(STORAGE_KEY, theme);
  writeTheme(theme);
  apply(theme);
}
