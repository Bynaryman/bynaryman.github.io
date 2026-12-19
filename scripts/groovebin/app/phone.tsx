import { useEffect, useState } from "react";
import { Sun, Moon, Smartphone } from "lucide-react";
import { Modal } from "./ui";

// The shared site theme script runs before the app. Keep its saved choices.
declare function setThemeSetting(mode: string): void;
declare function setThemeVariant(mode: string): void;
export function Preferences() {
  const [open, setOpen] = useState(false);
  const html = document.documentElement;
  return (
    <>
      <button className="plain icon" aria-label="Appearance" onClick={() => setOpen(true)}>
        <Sun className="sun" />
        <Moon className="moon" />
      </button>
      {open && (
        <Modal title="Appearance" close={() => setOpen(false)}>
          <div className="stack">
            <h3>Theme</h3>
            <div className="actions">
              {["light", "dark", "system"].map((mode) => (
                <button
                  key={mode}
                  className={html.dataset.themeSetting === mode ? "primary" : "outline"}
                  onClick={() => {
                    setThemeSetting(mode);
                    setOpen(false);
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
            <h3>Palette</h3>
            <div className="actions">
              {["modus", "binary"].map((mode) => (
                <button
                  key={mode}
                  className={html.dataset.themeVariant === mode ? "primary" : "outline"}
                  onClick={() => {
                    setThemeVariant(mode);
                    setOpen(false);
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
            <small>Shared with the rest of the Binaryman website.</small>
          </div>
        </Modal>
      )}
    </>
  );
}
type Prompt = Event & { prompt: () => Promise<void> };
let deferred: Prompt | undefined;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferred = event as Prompt;
});
export function Install() {
  const [open, setOpen] = useState(location.hash === "#install");
  function close() {
    setOpen(false);
    if (location.hash === "#install") history.replaceState(null, "", location.pathname);
  }
  const [installed, setInstalled] = useState(window.matchMedia("(display-mode: standalone)").matches);
  useEffect(() => {
    const onInstall = () => setInstalled(true);
    window.addEventListener("appinstalled", onInstall);
    return () => window.removeEventListener("appinstalled", onInstall);
  }, []);
  if (installed) return null;
  return (
    <>
      <button
        className="plain compact"
        onClick={async () => {
          if (!deferred || !window.matchMedia("(pointer:coarse)").matches) return setOpen(true);
          const event = deferred;
          deferred = undefined;
          try {
            await event.prompt();
          } catch {
            setOpen(true);
          }
        }}
      >
        <Smartphone />
        Install app
      </button>
      {open && (
        <Modal title="Add to your home screen" close={close}>
          <div className="stack">
            <div className="phone-code">
              <img src="./phone.png" width="172" height="172" alt="QR code for Groovebin on bynaryman.github.io" />
              <p>Scan with your phone camera to open Groovebin.</p>
            </div>
            <h3>iPhone · Safari</h3>
            <p>Open Share, choose Add to Home Screen, turn on Open as Web App and tap Add.</p>
            <h3>Android · Chrome</h3>
            <p>Open the three-dot menu, choose Install and create shortcut or Add to Home screen, then Install.</p>
            <small>
              Install before adding records. Each browser or installed copy may have its own library. Export CSV to transfer records and BPMs.
            </small>
          </div>
        </Modal>
      )}
    </>
  );
}
