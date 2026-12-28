import "virtual:uno.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./components/app";
import { Failure } from "./components/failure";
import { loadLocalConnection } from "./connection";
import { watchFailures } from "./failures";
import "./global.css";

watchFailures();
await loadLocalConnection();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
    <Failure />
  </React.StrictMode>,
);
