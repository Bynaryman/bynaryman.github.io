export function presetGallery(showMaterials) {
  const $ = (id) => document.getElementById(id);
  const library = $("preset-library"),
    toggle = $("gallery-toggle"),
    dock = $("gallery-dock");
  let seen = false,
    side = false;
  try {
    seen = localStorage.getItem("seamos-gallery-seen") === "1" || localStorage.getItem("seamos-fold-preset-library") === "closed";
    side = localStorage.getItem("seamos-gallery-dock") === "inspector";
    localStorage.setItem("seamos-gallery-seen", "1");
  } catch {}
  function place() {
    if (side) $("palette-settings").after(library);
    else document.querySelector(".work-area").append(library);
    dock.textContent = side ? "Move below viewport" : "Move to Materials";
  }
  function show(visible) {
    library.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
    document.documentElement.dataset.gallerySpace = side || !visible ? "wide" : "below";
  }
  place();
  show(!seen);
  toggle.onclick = () => show(library.hidden);
  $("gallery-close").onclick = () => {
    show(false);
    (toggle.getClientRects().length ? toggle : document.querySelector('.tabs [aria-selected="true"]')).focus();
  };
  dock.onclick = () => {
    side = !side;
    if (side) showMaterials();
    place();
    show(true);
    dock.focus({ preventScroll: true });
    try {
      localStorage.setItem("seamos-gallery-dock", side ? "inspector" : "below");
    } catch {}
  };
}
