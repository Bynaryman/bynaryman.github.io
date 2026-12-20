import { createRoot } from "react-dom/client";
import Groovebin from "./app/groovebin";
import { restoreProfile } from "./lib/client";

// Restore locally before a search or a photo can prompt for credentials.
void restoreProfile().then(() => createRoot(document.getElementById("root")!).render(<Groovebin />));
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).catch(() => {
    console.warn("Groovebin offline mode unavailable.");
  });
}
