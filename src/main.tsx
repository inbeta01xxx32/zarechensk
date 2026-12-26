import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  
    <App />
  
);

// Cache the hashed asset files so a second visit does not re-download 23 MB of models and textures.
// Production only: during development the file names are not hashed and a cache would serve stale code.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => {
    const url = new URL("sw.js", document.baseURI).href;
    navigator.serviceWorker.register(url, { scope: new URL(".", url).pathname }).catch(() => { /* cache is a bonus, never a requirement */ });
  });
}
