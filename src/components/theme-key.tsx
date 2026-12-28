import { For } from "solid-js";
import { setTheme, THEMES, type Theme, theme } from "../theme";
import { Choice, Icon, openSheet } from "./ui";

const OPTIONS = Object.entries(THEMES) as [Theme, string][];

export function ThemeKey() {
  return (
    <button
      type="button"
      class="key key-quiet"
      aria-label="Theme"
      onClick={() => openSheet("Theme", () => <ThemeSheet />)}
    >
      <Icon name="contrast" />
    </button>
  );
}

function ThemeSheet() {
  return (
    <fieldset class="field">
      <legend class="visually-hidden">Theme</legend>
      <div class="choices choices-3">
        <For each={OPTIONS}>
          {([value, label]) => (
            <Choice name="theme" checked={theme() === value} onChoose={() => setTheme(value)}>
              {label}
            </Choice>
          )}
        </For>
      </div>
      <p class="small muted">System matches this device's light or dark setting.</p>
    </fieldset>
  );
}
