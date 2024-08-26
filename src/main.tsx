import "virtual:uno.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./components/app";
import "./global.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
