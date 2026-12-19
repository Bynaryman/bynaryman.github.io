import { createRoot } from "react-dom/client";
import Groovebin from "./app/groovebin";

createRoot(document.getElementById("root")!).render(<Groovebin />);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).catch(() => {
    console.warn("Groovebin offline mode unavailable.");
  });
}
