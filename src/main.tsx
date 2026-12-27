import "virtual:uno.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./components/app";
import { loadLocalConnection } from "./connection";
import "./global.css";

await loadLocalConnection();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
