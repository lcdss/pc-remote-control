import "./styles/remote.css";
import "./styles/phone.css";
import "./styles/window.css";
import { render } from "@solidjs/web";
import { App } from "./components/app";
import { loadLocalConnection } from "./connection";
import { watchFailures } from "./messages";
import { applySavedTheme } from "./theme";

applySavedTheme();
watchFailures();
await loadLocalConnection();

const root = document.getElementById("root");

if (!root) {
  throw new Error("The page has no root element");
}

render(() => <App />, root);
