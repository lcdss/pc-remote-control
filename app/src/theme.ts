import { setColorScheme, signal, Storage } from "nsh";

export const THEMES = { system: "System", light: "Light", dark: "Dark" };

export type Theme = keyof typeof THEMES;

const STORAGE_KEY = "theme";

export const theme = signal<Theme>(await readSaved());
setColorScheme(theme());

async function readSaved(): Promise<Theme> {
  const saved = await Storage.getItem(STORAGE_KEY);

  return saved === "light" || saved === "dark" ? saved : "system";
}

export function changeTheme(next: Theme) {
  theme.set(next);
  setColorScheme(next);
  void Storage.setItem(STORAGE_KEY, next);
}
