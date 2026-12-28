import { mount } from "nsh";
import { Application, Window } from "nsh/desktop";
import "./assets/fonts/commit-mono-400.ttf";
import "./assets/fonts/hanken-grotesk-400.ttf";
import "./assets/fonts/hanken-grotesk-600.ttf";
import "./assets/fonts/hanken-grotesk-700.ttf";
// Only to go in the packages
import "./assets/licenses/gpl-3.0.txt?url";
import "./assets/licenses/third-party.md?url";
import { App } from "./src/app";
import { flushHeldValues } from "./src/held-value";

const FLUSH_TIMEOUT = 1_000;

// The launcher and the tray start the app again, which only reaches the open window
Application.on("reopen", () => Window.get("main")?.focus());

async function close() {
  const timeout = new Promise((resolve) => setTimeout(resolve, FLUSH_TIMEOUT));
  await Promise.race([flushHeldValues(), timeout]);
  Window.get("main")?.close();
}

mount(() => (
  <Window id="main" closeOnPress={false} onClosePress={close}>
    {App}
  </Window>
));
