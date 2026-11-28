// A perspective camera keeps its vertical field of view when the output aspect
// changes. On narrow screens widen the live projection to fit the entire export.
export function fitExportFrame(width, height, outputWidth, outputHeight) {
  const scale = Math.min(width / outputWidth, height / outputHeight);
  const h = outputHeight * scale;
  return { width: outputWidth * scale, height: h, zoom: Math.min(1, h / height) };
}
export function movieSize(height) {
  return [Math.round((height * 16) / 9), height];
}
export function exportFrameGuide(vp, imageSize) {
  const byId = (id) => document.getElementById(id);
  const button = byId("frame-toggle"),
    tools = byId("frame-tools"),
    source = byId("frame-source"),
    box = byId("camera-frame"),
    size = byId("frame-size");
  let enabled = false;
  function update() {
    if (vp.movieActive) return;
    const [w, h] = source.value === "movie" ? movieSize(Number(byId("shot-size").value)) : imageSize();
    const valid = [w, h].every((n) => Number.isSafeInteger(n) && n > 0);
    box.hidden = !enabled || !valid;
    tools.hidden = !enabled;
    let zoom = 1;
    if (enabled && valid) {
      const frame = fitExportFrame(vp.viewportWidth, vp.viewportHeight, w, h);
      box.style.width = frame.width + "px";
      box.style.height = frame.height + "px";
      zoom = frame.zoom;
      size.textContent = w + " × " + h;
    } else if (enabled) size.textContent = "Set image dimensions";
    if (Math.abs(vp.frameZoom - zoom) > 1e-10) {
      vp.frameZoom = zoom;
      vp.update();
    }
  }
  button.onclick = () => {
    enabled = !enabled;
    button.setAttribute("aria-pressed", String(enabled));
    button.classList.toggle("active", enabled);
    update();
  };
  source.onchange = update;
  byId("shot-size").addEventListener("change", update);
  vp.onResize = update;
  return {
    update,
    select(target) {
      source.value = target;
      update();
    },
  };
}
