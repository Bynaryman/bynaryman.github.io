import { editHistory, bindEditHistory } from "./edit-history.js";
import { projectLibrary } from "./projects.js";
import { readProject } from "./project-store.js";
import { drawingControls } from "./drawing-controls.js";
import { signalPanel } from "./signals.js";
import { profileControls } from "./profile-controls.js";
import { readProfile } from "./extrusion-profile.js";
import { readHeatmap } from "./heatmap.js";
import { effectId, effectSettings, readEffect, shapeEffect } from "./view-effects.js";
import { surfacePresets, surfaceStyle } from "./ground-surfaces.js";
import { presetGallery } from "./preset-gallery.js";
import { environmentPanel } from "./environment-panel.js";
import { readAppearance, readEnvironment } from "./scene-state.js";
import { exportFrameGuide } from "./export-frame.js";
import { moviePanel } from "./movie.js";
import { defaultCut, hasWiring } from "./cutaway.js";
import { currentSize, renderImage } from "./image-export.js";
import { defaultFinish, defaultScan } from "./surface-effects.js";
import { icon } from "./icons.js";
import { presets, makeLayers, applyPreset, randomMaterial, randomPalette, randomBaseColor, randomEffectColors } from "./materials.js";
import { defaultWater, sharedSky, skyState, skyKey } from "./bryce.js";
import { layoutByteLimit, readView, remoteFile, viewLink } from "./share-view.js";
import { logicType } from "./logic-types.js";
import { colorLayout, shuffleColorOffset } from "./cell-colors.js";
import { Viewport } from "./viewport.js";
import { openRecording, placementPlayer } from "./placement-recording.js";

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
let layers = [],
  selected = 0,
  preset = presets[0],
  custom = false,
  currentFile,
  currentCell,
  cellNames = [];
let importing = false,
  request = 0,
  reader,
  cancelImport,
  noticeTimer,
  catalogFile,
  catalog;
let peeled = [];
let peReveal = [];
const vp = new Viewport($("scene"), $("traced"), (message, failed) => {
  ready(message);
  if (failed) {
    notice(message);
    showMode();
  }
});
const signals = signalPanel(vp, showRange);
const placement = placementPlayer(
  (delta, units) => vp.setPlacement(delta, units),
  () => !!(vp.movieActive || exporting),
  notice
);
const syncDrawing = drawingControls(vp, showRange);
const syncProfiles = profileControls(vp, showRange);
const frameGuide = exportFrameGuide(vp, () => imageDimensions($("export-dialog").open ? $("export-renderer").value === "trace" : !!vp.trace));
const movie = moviePanel(vp, {
  placement,
  filename: () => currentFile?.name.replace(/\.[^.]+$/, "") || "layout",
  notice,
  selectMovieFrame: () => frameGuide.select("movie"),
  captureAppearance,
  applyAppearance,
  showAppearance,
});
let lastReportedBackend;
vp.onBackend = showBackend;
function showBackend() {
  const backend = vp.trace ? vp.traceBackend : vp.previewBackend;
  $("mode-hint").textContent = backend || "Choosing ray-tracing device…";
  if (backend && backend !== lastReportedBackend) {
    console.info("[SeaMOS] " + backend);
    lastReportedBackend = backend;
  }
}
function notice(message) {
  clearTimeout(noticeTimer);
  $("notice").textContent = message;
  $("notice").hidden = false;
  noticeTimer = setTimeout(() => {
    $("notice").hidden = true;
  }, 6500);
}
function ready(message) {
  $("ready").replaceChildren(document.createElement("b"), document.createTextNode(message));
}
function showMode() {
  for (const [id, on] of [
    ["preview-mode", !vp.trace],
    ["trace-mode", !!vp.trace],
  ]) {
    $(id).classList.toggle("selected", on);
    $(id).setAttribute("aria-pressed", String(on));
  }
  $("preview-mode").disabled = !vp.renderer;
  $("samples-field").hidden = !vp.trace || shapeEffect(vp.effect);
  frameGuide.update();
  showBackend();
}
function showRange(id, text) {
  const input = $(id);
  input.style.setProperty("--fill", (100 * (Number(input.value) - Number(input.min))) / (Number(input.max) - Number(input.min) || 1) + "%");
  $(id + "-value").textContent = text;
}
function updateSceneInputs() {
  syncProfiles();
  const { relief, technical, ink, color } = effectSettings(vp.effect);
  $("effect-relief").checked = relief;
  $("effect-technical").checked = technical;
  $("effect-ink").checked = ink;
  $("effect-color").value = color;
  syncDrawing();
  const shape = relief || technical;
  $("samples-field").hidden = !vp.trace || shape;
  $("spacing").value = vp.spacing;
  showRange("spacing", $("spacing").value + "%");
  showRange("exposure", Number($("exposure").value).toFixed(2) + "×");
}
function updateMaterials() {
  custom = true;
  vp.apply();
  syncMaterial();
  renderLayers();
  renderPresets();
}
const environment = environmentPanel(vp, movie, notice, showRange, () => edits.record());
presetGallery(() => switchTab("material"));
const materialPreset = $("material-preset");
materialPreset.add(new Option("Custom materials", "custom"));
materialPreset.options[0].disabled = true;
for (const p of presets) materialPreset.add(new Option(p.name, p.id));
materialPreset.onchange = () => selectPreset(presets.find((p) => p.id === materialPreset.value));
function selectPreset(p) {
  if (vp.movieActive) return;
  preset = p;
  custom = false;
  applyPreset(layers, p);
  vp.apply();
  syncMaterial();
  renderLayers();
  renderPresets();
}
function renderPresets() {
  materialPreset.value = custom ? "custom" : preset.id;
  $("presets").replaceChildren(
    ...presets.map((p) => {
      const btn = document.createElement("button");
      btn.className = "preset";
      btn.setAttribute("aria-pressed", String(p === preset && !custom));
      const image = document.createElement("img");
      image.src = "./assets/" + p.id + ".webp";
      image.alt = "";
      const caption = document.createElement("span");
      caption.className = "caption";
      caption.textContent = p.name;
      const mark = document.createElement("span");
      mark.className = "tick";
      mark.innerHTML = icon("check");
      caption.append(mark);
      btn.append(image, caption);
      btn.onclick = () => selectPreset(p);
      return btn;
    })
  );
}
function renderLayers() {
  showViaButton();
  const reveal = $("reveal-pe");
  reveal.textContent = peReveal.length ? "Restore upper layers" : "Reveal PE cells";
  reveal.disabled = !peReveal.length && !upperLayers().some((l) => l.visible);
  const visible = layers.filter((layer) => layer.visible && layer.thickness > 0).length;
  const available = visible + layers.filter((l) => l.thickness > 0 && peeled.includes(l.key)).length;
  $("layer-depth").max = available;
  $("layer-depth").value = visible;
  $("layer-depth").disabled = !available;
  showRange("layer-depth", visible + " / " + available);
  $("layer-list").replaceChildren(
    ...layers
      .map((layer, i) => {
        if (layer.thickness === 0) return null;
        const row = document.createElement("div");
        row.className = "layer-line" + (layer.visible ? "" : " is-hidden") + (i === selected ? " chosen" : "");
        const btn = document.createElement("button");
        btn.className = "layer-edit";
        const swatch = document.createElement("span");
        swatch.className = "layer-dot";
        swatch.style.background = layer.style.color;
        btn.append(swatch, document.createTextNode(layer.name));
        if (currentFile?.sample) {
          const tag = document.createElement("small");
          tag.textContent = layer.key;
          btn.append(tag);
        }
        btn.title = "Edit " + layer.name;
        btn.onclick = () => {
          selected = i;
          syncMaterial();
          renderLayers();
          switchTab("material");
          $("material-settings").open = true;
          $("target").focus();
        };
        const eye = document.createElement("button");
        eye.className = "layer-eye";
        eye.innerHTML = icon(layer.visible ? "eye" : "off");
        eye.setAttribute("aria-label", "Show " + layer.name);
        eye.setAttribute("aria-pressed", String(layer.visible));
        eye.title = (layer.visible ? "Hide " : "Show ") + layer.name;
        eye.onclick = () => {
          peReveal = peReveal.filter((key) => key !== layer.key);
          peeled = peeled.filter((key) => key !== layer.key);
          layer.visible = !layer.visible;
          vp.applyVisibility();
          renderLayers();
        };
        row.append(btn, eye);
        return row;
      })
      .filter(Boolean)
      .reverse()
  );
}
function syncMaterial() {
  $("film-controls").hidden = !vp.finish.allMetals && !layers.some((l) => l.style.type === "iridescent");
  if (!layers.length) return;
  const layer = layers[selected],
    s = layer.style;
  $("target").value = String(selected);
  $("target-swatch").style.background = s.color;
  $("surface").value = s.type;
  $("color").value = s.color;
  $("hex").textContent = s.color.toUpperCase();
  $("rough").value = s.roughness;
  showRange("rough", s.roughness.toFixed(2));
  const glass = s.type === "glass";
  $("property").parentElement.hidden = s.type === "matte";
  $("property-label").textContent = glass ? "Index of refraction" : "Metalness";
  $("property").min = glass ? "1" : "0";
  $("property").max = glass ? "2.5" : "1";
  $("property").value = glass ? s.ior : s.metalness;
  showRange("property", Number($("property").value).toFixed(2));
}
const inspectorDepth = $("inspector-depth");
for (const section of document.querySelectorAll("details.fold")) {
  const key = "seamos-fold-" + section.id;
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) section.open = saved === "open";
  } catch {}
  section.addEventListener("toggle", () => {
    try {
      localStorage.setItem(key, section.open ? "open" : "closed");
    } catch {}
  });
}
function detailMode(depth) {
  document.documentElement.dataset.inspector = depth;
  inspectorDepth.setAttribute("aria-checked", String(depth === "advanced"));
  inspectorDepth.title = depth === "advanced" ? "Switch to simple controls" : "Show advanced controls";
}
try {
  detailMode(localStorage.getItem("seamos-inspector") === "advanced" ? "advanced" : "simple");
} catch {
  detailMode("simple");
}
inspectorDepth.onclick = () => {
  const depth = document.documentElement.dataset.inspector === "advanced" ? "simple" : "advanced";
  detailMode(depth);
  try {
    localStorage.setItem("seamos-inspector", depth);
  } catch {}
};
const tabs = ["material", "cells", "layers", "signals", "motion"];
function switchTab(active) {
  if (active === "motion" && $("motion-tab").getAttribute("aria-selected") !== "true") frameGuide.select("movie");
  for (const name of tabs) {
    const on = name === active;
    $(name + "-tab").setAttribute("aria-selected", String(on));
    $(name + "-tab").tabIndex = on ? 0 : -1;
    $(name + "-panel").hidden = !on;
  }
}
const paletteOffsets = { hierarchy: null, logic: null, pe: null };
let activeColorMode = "layer",
  colorLegend = [];
function setColorMode(mode) {
  activeColorMode = mode;
  const { colors, legend } = colorLayout(layers, mode, cellNames, currentCell, paletteOffsets[mode]);
  colorLegend = legend;
  vp.setColors(colors);
}
function updateColorMode() {
  setColorMode($("color-mode").value);
  showColorMode();
}
function showColorMode() {
  const mode = activeColorMode,
    legend = colorLegend;
  $("color-mode").value = mode;
  $("reveal-pe").hidden = mode !== "pe";
  $("shuffle-cell-colors").disabled = !layers.length;
  const hint = $("color-hint");
  hint.hidden = mode === "layer";
  hint.textContent =
    mode === "pe"
      ? "Color marks placed cells exclusive to each processing element. Shared logic, filler and top-level routing are gray."
      : mode === "logic"
        ? "Matches SKY130 HD and IHP SG13G2 standard cells. Other geometry is unclassified."
        : "Each direct child cell has a color shared by its descendants. Open a child to see the next level.";
  $("cell-legend").hidden = !legend.length;
  $("cell-legend").replaceChildren(
    ...legend.map(({ label, color }) => {
      const li = document.createElement("li"),
        swatch = document.createElement("span");
      swatch.className = "layer-dot";
      swatch.style.background = color;
      li.append(swatch, document.createTextNode(label));
      return li;
    })
  );
}
function showCells() {
  if (!catalog) return;
  const text = $("cell-search").value.trim().toLowerCase(),
    category = $("cell-category").value;
  const top = new Set(catalog.roots);
  const matches = catalog.cells.filter(
    (name) => name.toLowerCase().includes(text) && (category === "all" || (category === "top" ? top.has(name) : String(logicType(name)) === category))
  );
  const previous = $("cell").value;
  const list = document.createDocumentFragment();
  for (const name of matches) list.append(new Option(name, name));
  $("cell").replaceChildren(list);
  $("cell").value = matches.includes(previous) ? previous : matches.includes(currentCell) ? currentCell : matches[0] ?? "";
  $("cell-label").textContent = fmt.format(matches.length) + " matching " + (matches.length === 1 ? "cell" : "cells");
  $("inspect-cell").disabled = !matches.length;
  $("whole-chip").disabled = !catalog.roots.length;
}
function setCatalog(file, data) {
  if (catalogFile !== file) {
    $("cell-search").value = "";
    $("cell-category").value = "all";
  }
  catalogFile = file;
  catalog = data;
  showCells();
}
function install(mesh, file, cellChange) {
  $("pe-option").hidden = $("pe-option").disabled = !mesh.peMapped;
  if (!mesh.peMapped && $("color-mode").value === "pe") $("color-mode").value = "layer";
  layers = makeLayers(mesh, file.sample);
  peeled = [];
  peReveal = [];
  applyPreset(layers, preset);
  custom = false;
  currentFile = file;
  currentCell = mesh.name;
  cellNames = mesh.cellNames;
  selected = file.sample
    ? Math.max(
        0,
        layers.findIndex((l) => l.slot === 5)
      )
    : Math.max(
        0,
        layers.findLastIndex((l) => l.visible)
      );
  $("target").replaceChildren(...layers.map((l, i) => new Option(l.name, String(i))));
  setCatalog(file, { cells: mesh.cells, roots: mesh.roots });
  if ([...$("cell").options].some((o) => o.value === currentCell)) $("cell").value = currentCell;
  $("scene-name").textContent = file.sample && mesh.name === "PRISM_CORE" ? "Prism core" : mesh.name;
  $("filename").textContent = file.name;
  $("file-type").textContent = file.sample ? mesh.format + " demo" : mesh.format;
  $("filename").title = file.sample ? "Prism Core is a synthetic eight-layer example with logic rows, memory banks and I/O pads." : file.name;
  $("layer-count").textContent = String(layers.length);
  $("stats").textContent = fmt.format(layers.length) + " layers · " + fmt.format(layers.reduce((sum, l) => sum + l.count, 0)) + " polygons";
  $("dimensions").textContent = fmt.format(mesh.width) + " × " + fmt.format(mesh.height) + " µm";
  if (!cellChange) switchTab("material");
  vp.setLayout(layers, mesh.width, mesh.height, mesh.cellNames.some((n) => n.startsWith("sky130_")) && hasWiring(layers));
  signals.install(mesh, file);
  syncCut();
  movie.restore();
  environment.show();
  showMode();
  updateColorMode();
  $("view").value = vp.environment === "ocean" ? "horizon" : "perspective";
  if (vp.cut.enabled) faceCut();
  $("export").disabled = false;
  $("shuffle-palette").disabled = false;
  $("shuffle-finishes").disabled = false;
  materialPreset.disabled = false;
  $("share").disabled = false;
  $("shuffle-material").disabled = false;
  $("shuffle-base-color").disabled = false;
  syncMaterial();
  renderLayers();
  renderPresets();
  ready(vp.trace ? "Preparing ray trace" : "Ready");
}
function beginImport() {
  importing = true;
  placement.pause();
  environment.cancel();
  movie.stop();
  const id = ++request;
  cancelImport?.();
  reader?.terminate();
  reader = null;
  cancelImport = null;
  return id;
}
async function loadFile(file, cell, state, project) {
  const id = beginImport();
  ready("Opening layout");
  $("notice").hidden = true;
  let timeout;
  try {
    const sequence = await openRecording(file);
    if (!sequence && file.size > layoutByteLimit) throw new Error("Choose a layout file of 64 MiB or less.");
    const buffer = await (sequence?.layout ?? file).arrayBuffer();
    if (id !== request) return;
    const worker = new Worker(new URL("./layout-worker.js", import.meta.url), { type: "module" });
    reader = worker;
    const result = await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("This layout exceeded the import time limit. Try a smaller cell.")), 90000);
      cancelImport = () => reject(new Error("Import replaced."));
      worker.onmessage = ({ data }) => {
        if (data.type === "catalog") {
          if (id === request) setCatalog(file, data);
        } else if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = () => reject(new Error("The layout reader could not complete this file."));
      worker.postMessage({ buffer, cell, recording: sequence && { top: sequence.top, count: sequence.count } }, [buffer]);
    });
    if (id === request) {
      if (state) await prepareSkies(state, id);
      if (id !== request) return;
      await movie.stop();
      if (id !== request) return;
      const sameDocument = currentFile === file;
      install(result, file, cell !== undefined);
      const active = result.name === sequence?.top ? sequence : null;
      await placement.install(active, state?.placementFrame);
      if (id !== request) return;
      if (active) {
        switchTab("motion");
        $("file-type").textContent = "GDS sequence";
        if (!state) {
          vp.setView("top");
          $("view").value = "top";
        }
      }
      if (state) restoreScene(state);
      if (project) signals.restoreProject(project.signalSession);
      importing = false;
      if (!sameDocument) {
        projects.activate(project);
        edits.reset();
      } else edits.record();
      return true;
    }
  } catch (error) {
    if (id === request) {
      notice(error.message);
      ready(layers.length ? "Ready · import failed" : "Import failed");
    }
  } finally {
    clearTimeout(timeout);
    if (id === request) {
      importing = false;
      reader?.terminate();
      reader = null;
      cancelImport = null;
    }
  }
}
async function demo(cell, state) {
  const id = beginImport();
  try {
    const response = await fetch("./assets/prism_core.gds");
    if (!response.ok) throw new Error("Could not load the demo layout.");
    const blob = await response.blob();
    const file = new File([blob], "prism_core.gds");
    file.sample = true;
    if (request === id) return await loadFile(file, cell, state);
  } catch (error) {
    if (request === id) {
      notice(error.message);
      ready("Demo unavailable");
    }
  } finally {
    if (id === request) importing = false;
  }
}
$("open").onclick = () => $("file").click();
$("samples").onchange = () => {
  vp.samples = Number($("samples").value);
  vp.update();
};
$("file").onchange = (e) => {
  const file = e.target.files[0];
  if (file) loadFile(file);
  e.target.value = "";
};
$("demo").onclick = () => demo();
$("cell-search").oninput = showCells;
$("cell-category").onchange = showCells;
$("inspect-cell").onclick = () => {
  if (catalogFile && $("cell").value && (currentFile !== catalogFile || currentCell !== $("cell").value)) loadFile(catalogFile, $("cell").value);
};
$("cell").ondblclick = () => $("inspect-cell").click();
$("whole-chip").onclick = () => {
  if (!catalogFile) return;
  $("cell-search").value = "";
  $("cell-category").value = "all";
  showCells();
  $("cell").value = catalog.roots[0];
  $("inspect-cell").click();
};
$("color-mode").onchange = updateColorMode;
$("shuffle-cell-colors").onclick = () => {
  const mode = $("color-mode").value;
  if (mode === "layer") return $("shuffle-palette").click();
  paletteOffsets[mode] = shuffleColorOffset(paletteOffsets[mode] ?? 0);
  updateColorMode();
};
$("trace-device").onchange = () => {
  vp.traceDevice = $("trace-device").value;
  vp.traceBackend = null;
  showMode();
  vp.update();
};
$("target").onchange = () => {
  selected = Number($("target").value);
  syncMaterial();
  renderLayers();
};
for (const [i, name] of tabs.entries()) {
  $(name + "-tab").onclick = () => switchTab(name);
  $(name + "-tab").onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next =
      e.key === "Home" ? tabs[0] : e.key === "End" ? tabs.at(-1) : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    switchTab(next);
    $(next + "-tab").focus();
  };
}
$("shuffle-base-color").onclick = () => {
  const style = layers[selected].style;
  style.color = randomBaseColor(style);
  updateMaterials();
};
$("shuffle-material").onclick = () => {
  if (!layers.length) return;
  layers[selected].style = randomMaterial();
  updateMaterials();
};
$("shuffle-palette").onclick = () => {
  randomPalette(layers);
  updateMaterials();
};
$("shuffle-finishes").onclick = () => {
  for (const layer of layers) layer.style = randomMaterial();
  updateMaterials();
};
function setLayerDepth(depth) {
  const visible = layers.filter((layer) => layer.visible && layer.thickness > 0);
  const allowed = new Set(layers.filter((l) => l.thickness > 0).map((l) => l.key));
  const eligible = peeled.filter((k) => allowed.has(k));
  depth = Math.max(0, Math.min(visible.length + eligible.length, depth));
  if (depth === visible.length) return;
  peReveal = [];
  if (depth < visible.length) {
    for (const layer of visible.slice(depth).reverse()) {
      layer.visible = false;
      peeled.push(layer.key);
    }
  } else {
    const restore = new Set(eligible.slice(-(depth - visible.length)));
    peeled = peeled.filter((k) => !restore.has(k));
    for (const layer of layers) if (restore.has(layer.key)) layer.visible = true;
  }
  vp.applyVisibility();
  renderLayers();
}
function upperLayers() {
  const firstMetal = layers.findIndex((l) => l.key === "68/20");
  return firstMetal < 0 ? [] : layers.slice(firstMetal).filter((l) => l.thickness > 0);
}
function revealPE() {
  if (peReveal.length) {
    for (const l of layers) if (peReveal.includes(l.key)) l.visible = true;
    peeled = peeled.filter((key) => !peReveal.includes(key));
    peReveal = [];
  } else {
    const upper = upperLayers().filter((l) => l.visible);
    peReveal = upper.map((l) => l.key);
    for (const l of upper.reverse()) {
      l.visible = false;
      peeled.push(l.key);
    }
  }
  vp.applyVisibility();
  renderLayers();
}
$("reveal-pe").onclick = revealPE;
$("layer-depth").oninput = () => setLayerDepth(Number($("layer-depth").value));
let wheelDelta = 0,
  lastWheel = 0;
function peelWheel(e) {
  if ((!e.ctrlKey && !e.currentTarget.contains($("layer-depth"))) || !layers.length || !e.deltaY) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.timeStamp - lastWheel > 200 || Math.sign(wheelDelta) !== Math.sign(e.deltaY)) wheelDelta = 0;
  lastWheel = e.timeStamp;
  wheelDelta += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
  if (Math.abs(wheelDelta) < 12) return;
  setLayerDepth(Number($("layer-depth").value) - Math.sign(wheelDelta));
  wheelDelta = 0;
}
for (const id of ["layer-wheel", "viewport"]) $(id).addEventListener("wheel", peelWheel, { passive: false, capture: true });
for (const id of ["surface", "color", "rough", "property"])
  $(id).oninput = () => {
    if (!layers.length) return;
    const s = layers[selected].style;
    if (id === "surface") s.type = $(id).value;
    if (id === "color") s.color = $(id).value;
    if (id === "rough") s.roughness = Number($(id).value);
    if (id === "property") s[s.type === "glass" ? "ior" : "metalness"] = Number($(id).value);
    updateMaterials();
  };
$("spacing").oninput = () => {
  vp.setSpacing(Number($("spacing").value));
  updateSceneInputs();
};
function updateDisplay() {
  const effect = effectId({
    relief: $("effect-relief").checked,
    technical: $("effect-technical").checked,
    ink: $("effect-ink").checked,
    color: $("effect-color").value,
  });
  vp.setDisplay(Number($("exposure").value), $("denoise").value === "bilateral", effect);
  updateSceneInputs();
}
$("exposure").oninput = updateDisplay;
$("denoise").onchange = updateDisplay;
for (const id of ["effect-color", "effect-relief", "effect-technical", "effect-ink"]) $(id).onchange = updateDisplay;
function syncCut() {
  const cut = vp.cut;
  $("cut-enabled").checked = cut.enabled;
  $("cut-controls").hidden = !cut.enabled;
  $("cut-view").hidden = !cut.enabled;
  $("cut-axis").value = cut.axis;
  $("cut-oxide").checked = cut.oxide;
  $("cut-scale").checked = cut.trueScale;
  $("cut-scale-field").hidden = !vp.skyWiring;
  $("cut-position").value = cut.position;
  showRange("cut-position", fmt.format(cut.position) + "%");
  $("spacing").disabled = cut.enabled && vp.skyWiring;
  showViaButton();
  $("cut-hint").textContent = vp.skyWiring
    ? "SKY130 wiring from local interconnect to Metal 5. SiO₂ approximates the insulating films."
    : "Illustrative mask heights and a uniform SiO₂ fill. Use Ray trace to see refraction.";
}
function viaLayer() {
  const vias = layers.filter((l) => l.visible && (vp.skyWiring ? /^(68|69|70|71)\/44$/.test(l.key) : currentFile?.sample && l.slot === 4));
  return vias.includes(layers[selected]) ? layers[selected] : vias[0];
}
function showViaButton() {
  const layer = viaLayer(),
    button = $("focus-via");
  button.hidden = !layer;
  if (layer && vp.skyWiring) {
    const via = layer.layer - 67;
    button.textContent = "Focus Via " + via + " · M" + via + "–M" + (via + 1);
  } else button.textContent = "Focus a via";
}
function focusVia() {
  const layer = viaLayer();
  if (!layer) return;
  vp.focusVia(layer);
  $("view").value = "cut";
  syncCut();
}
$("focus-via").onclick = focusVia;
function faceCut() {
  $("view").value = "cut";
  vp.setView("cut");
}
function editCut(event) {
  vp.setCut(
    {
      enabled: $("cut-enabled").checked,
      axis: $("cut-axis").value,
      position: event.target.id === "cut-position" ? Number($("cut-position").value) : vp.cut.position,
      oxide: $("cut-oxide").checked,
      trueScale: $("cut-scale").checked,
    },
    $("view").value === "cut"
  );
  syncCut();
  if (event.target.id === "cut-enabled" || event.target.id === "cut-axis") {
    if (vp.cut.enabled && (event.target.id === "cut-enabled" || $("view").value === "cut")) faceCut();
    else if (!vp.cut.enabled && $("view").value === "cut") {
      $("view").value = "perspective";
      vp.setView("perspective");
    }
    renderLayers();
  }
}
for (const id of ["cut-enabled", "cut-oxide", "cut-axis", "cut-position", "cut-scale"]) $(id).oninput = editCut;
$("face-cut").onclick = faceCut;
function syncLighting() {
  const f = vp.finish,
    scan = vp.scan;
  $("film-enabled").checked = f.allMetals;
  $("film-face").value = f.face;
  $("film-rim").value = f.rim;
  $("film-controls").hidden = !f.allMetals && !layers.some((l) => l.style.type === "iridescent");
  $("scan-enabled").checked = scan.enabled;
  $("scan-controls").hidden = !scan.enabled;
  $("scan-band").value = scan.band;
  $("scan-trail").value = scan.trail;
  $("scan-speed").value = scan.speed;
  showRange("scan-speed", scan.speed === 0 ? "Paused" : scan.speed + "×");
  $("scan-seek").hidden = scan.speed !== 0;
  $("scan-position").value = Math.round(vp.scanPosition() * 100);
  showRange("scan-position", $("scan-position").value + "%");
}
function editFinish() {
  vp.setFinish({ allMetals: $("film-enabled").checked, face: $("film-face").value, rim: $("film-rim").value });
  syncLighting();
}
function editScan(phase) {
  vp.setScan(
    { enabled: $("scan-enabled").checked, speed: Number($("scan-speed").value), band: $("scan-band").value, trail: $("scan-trail").value },
    phase
  );
  syncLighting();
}
for (const id of ["film-enabled", "film-face", "film-rim"]) $(id).oninput = editFinish;
for (const id of ["scan-enabled", "scan-speed", "scan-band", "scan-trail"]) $(id).oninput = () => editScan();
$("scan-position").oninput = () => editScan(Math.min(0.999999, Number($("scan-position").value) / 100));
$("shuffle-film").onclick = () => {
  [$("film-face").value, $("film-rim").value] = randomEffectColors(vp.finish.face);
  editFinish();
};
$("shuffle-scan").onclick = () => {
  [$("scan-band").value, $("scan-trail").value] = randomEffectColors(vp.scan.band);
  editScan();
};
for (const id of ["preview-mode", "trace-mode"])
  $(id).onclick = () => {
    if (vp.trace === (id === "trace-mode")) return;
    vp.trace = id === "trace-mode";
    vp.traceBackend = null;
    showMode();
    vp.update();
    ready(vp.trace ? "Preparing ray trace" : "Ready");
  };
function tool(pan) {
  vp.setTool(pan);
  for (const [id, on] of [
    ["pan", pan],
    ["orbit", !pan],
  ]) {
    $(id).setAttribute("aria-pressed", String(on));
    $(id).classList.toggle("active", on);
  }
  document.querySelector(".view-hint").textContent = "Drag to " + (pan ? "pan" : "orbit") + " · Scroll to zoom";
}
$("orbit").onclick = () => tool(false);
$("pan").onclick = () => tool(true);
$("fit").onclick = () => vp.setView($("view").value);
$("view").onchange = () => vp.setView($("view").value);
$("minus").onclick = () => vp.zoom(1.2);
$("plus").onclick = () => vp.zoom(1 / 1.2);
$("scene").onkeydown = (e) => {
  const actions = {
    f: () => $("fit").click(),
    "+": () => $("plus").click(),
    "=": () => $("plus").click(),
    "-": () => $("minus").click(),
    ArrowLeft: () => vp.nudge(-1, 0),
    ArrowRight: () => vp.nudge(1, 0),
    ArrowUp: () => vp.nudge(0, -1),
    ArrowDown: () => vp.nudge(0, 1),
  };
  if (actions[e.key]) {
    e.preventDefault();
    actions[e.key]();
  }
};
let exporting;
function imageDimensions(trace) {
  const size = $("export-size").value;
  if (size === "current") return currentSize(vp, trace);
  if (size === "hd") return [1920, 1080];
  if (size === "4k") return [3840, 2160];
  return [Number($("export-width").value), Number($("export-height").value)];
}
function exportFields() {
  const trace = $("export-renderer").value === "trace";
  if ($("export-size").value !== "custom") [$("export-width").value, $("export-height").value] = imageDimensions(trace);
  frameGuide.update();
  $("export-sampling").hidden = !trace || shapeEffect(vp.effect);
  $("encoding-quality").hidden = $("export-format").value === "image/png";
  showRange("export-quality", $("export-quality").value + "%");
}
$("export").onclick = () => {
  placement.pause();
  $("export-renderer").value = vp.trace ? "trace" : "preview";
  $("export-renderer").options[0].disabled = !vp.renderer;
  $("export-samples").value = vp.samples;
  $("export-status").textContent = "";
  exportFields();
  $("export-dialog").showModal();
  frameGuide.select("photo");
};
for (const id of ["export-size", "export-format", "export-renderer"]) $(id).onchange = exportFields;
$("export-quality").oninput = exportFields;
for (const id of ["export-width", "export-height"])
  $(id).oninput = () => {
    $("export-size").value = "custom";
    frameGuide.update();
  };
$("export-close").onclick = () => $("export-dialog").close();
function exportBusy(busy) {
  $("export-options").disabled = busy;
  $("save-image").disabled = busy;
  $("export-close").textContent = busy ? "Cancel" : "Close";
}
$("export-dialog").onclose = () => {
  exporting?.abort();
  exporting = null;
  exportBusy(false);
  frameGuide.update();
};
$("export-form").onsubmit = async (e) => {
  e.preventDefault();
  if (exporting) return;
  const job = new AbortController();
  exporting = job;
  exportBusy(true);
  const fmt = $("export-format").value;
  const name = (currentFile?.name.replace(/\.[^.]+$/, "") || "layout") + "-" + (custom ? "custom" : preset.id);
  $("export-status").textContent = "Rendering image…";
  try {
    const blob = await renderImage(
      vp,
      {
        width: Number($("export-width").value),
        height: Number($("export-height").value),
        trace: $("export-renderer").value === "trace",
        samples: Number($("export-samples").value),
        format: fmt,
        quality: Number($("export-quality").value) / 100,
      },
      job.signal,
      (percent) => {
        $("export-status").textContent = percent === 100 ? "Encoding image…" : "Rendering · " + percent + "%";
      }
    );
    job.signal.throwIfAborted();
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = name + "." + { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[blob.type];
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    $("export-dialog").close();
  } catch (error) {
    if (!job.signal.aborted) $("export-status").textContent = error.message || "Export failed.";
  } finally {
    if (exporting === job) {
      exporting = null;
      exportBusy(false);
    }
  }
};
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    dragDepth++;
    $("drop-overlay").hidden = false;
  }
});
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("Files")) e.preventDefault();
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $("drop-overlay").hidden = true;
  }
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  $("drop-overlay").hidden = true;
  if ($("project-dialog").open) return;
  const file = e.dataTransfer.files[0];
  if (file) loadFile(file);
});
function captureAppearance() {
  return {
    preset: preset.id,
    custom,
    layers: layers.map((l) => [l.key, l.visible, l.style.type, l.style.color, l.style.roughness, l.style.metalness, l.style.ior]),
    peeled: [...peeled],
    peReveal: [...peReveal],
    selected: layers[selected]?.key,
    colorMode: activeColorMode,
    palette: { ...paletteOffsets },
    exposure: vp.exposure,
    effect: vp.effect,
    profile: { ...vp.profile },
    heatmap: vp.heatmap,
    drawing: { ...vp.drawing },
    cut: { ...vp.cut },
    finish: { ...vp.finish },
    scan: { ...vp.scan, phase: vp.scanPosition() },
    grid: { ...vp.grids },
    surfaces: structuredClone(vp.surfaces),
    view: $("view").value,
    environment: vp.environment,
    cube: { ...vp.cube },
    sky: skyState(vp.sky),
    water: vp.water === defaultWater ? defaultWater : structuredClone(vp.water),
  };
}
function sceneState() {
  return {
    ...captureAppearance(),
    version: 1,
    filename: currentFile.name,
    cell: currentCell,
    movie: movie.state(),
    placementFrame: placement.frame,
    signals: signals.shared(),
    spacing: vp.spacing,
    trace: !!vp.trace,
    samples: vp.samples,
    denoise: vp.denoise,
    fov: vp.camera.fov,
    position: vp.camera.position.toArray(),
    target: vp.controls.target.toArray(),
    aspect: vp.camera.aspect,
  };
}
const sameFields = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
function applyAppearance(s) {
  preset = presets.find((p) => p.id === s.preset);
  custom = s.custom;
  const ocean = s.environment === "ocean";
  const sky = sharedSky(...s.sky);
  if (ocean) vp.setSky(sky);
  else vp.sky = sky;
  if (vp.water !== s.water) vp.setWater(s.water);
  if (!sameFields(s.cube, vp.cube)) vp.setCube(s.cube);
  vp.setEnvironment(s.environment);
  let materialsChanged = false,
    materialTypesChanged = false,
    visibilityChanged = false;
  for (const [i, l] of layers.entries()) {
    const [, visible, type, color, roughness, metalness, ior] = s.layers[i];
    const style = { type, color, roughness, metalness, ior };
    if (!sameFields(style, l.style)) {
      if (l.style.type !== type) materialTypesChanged = true;
      l.style = style;
      materialsChanged = true;
    }
    if (l.visible !== visible) {
      l.visible = visible;
      visibilityChanged = true;
    }
  }
  const mode = s.colorMode === "pe" && $("pe-option").disabled ? "layer" : s.colorMode;
  const colorsChanged = activeColorMode !== mode || paletteOffsets[mode] !== s.palette[mode];
  Object.assign(paletteOffsets, s.palette);
  if (colorsChanged) setColorMode(mode);
  else if (materialsChanged) vp.apply(materialTypesChanged);
  else if (visibilityChanged) vp.applyVisibility();
  if (!sameFields(s.cut, vp.cut)) vp.setCut(s.cut);
  if (!sameFields(s.finish, vp.finish)) vp.setFinish(s.finish);
  const { phase, ...scan } = s.scan;
  vp.setScan(scan, phase);
  vp.setGround(s.grid, s.surfaces);
  vp.setProfile(s.profile);
  vp.setDisplay(s.exposure, vp.denoise, s.effect, s.heatmap, s.drawing);
}
function showAppearance(s) {
  environment.cancel();
  peeled = [...s.peeled];
  const revealed = new Set(s.peReveal);
  peReveal = $("pe-option").disabled
    ? []
    : upperLayers()
        .map((layer) => layer.key)
        .filter((key) => revealed.has(key));
  const i = layers.findIndex((l) => l.key === s.selected);
  if (i >= 0) selected = i;
  $("view").value = s.view;
  $("exposure").value = vp.exposure;
  updateSceneInputs();
  syncLighting();
  syncCut();
  syncMaterial();
  showColorMode();
  environment.show();
  renderPresets();
  renderLayers();
}
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
function restoreScene(s) {
  if (["auto", "cpu"].includes(s.traceDevice)) $("trace-device").value = vp.traceDevice = s.traceDevice;
  const appearance = readAppearance(s, captureAppearance());
  if (inRange(s.spacing, 0, 100)) vp.setSpacing(s.spacing);
  if ([4, 16, 64, 256].includes(s.samples)) $("samples").value = vp.samples = s.samples;
  $("denoise").value = s.denoise === true ? "bilateral" : "off";
  applyAppearance(appearance);
  showAppearance(appearance);
  movie.restore(s.movie, appearance);
  vp.setView($("view").value);
  if (inRange(s.fov, 1, 120)) {
    vp.camera.fov = s.fov;
    vp.camera.updateProjectionMatrix();
  }
  if ([s.position, s.target].every((v) => Array.isArray(v) && v.length === 3 && v.every((n) => inRange(n, -1e5, 1e5)))) {
    vp.controls.target.fromArray(s.target);
    vp.camera.position.fromArray(s.position);
    if (inRange(s.aspect, 0.01, 100) && s.aspect !== vp.camera.aspect) {
      vp.camera.position
        .sub(vp.controls.target)
        .multiplyScalar(vp.fitDistance(vp.camera.aspect) / vp.fitDistance(s.aspect))
        .add(vp.controls.target);
    }
    vp.controls.update();
  }
  vp.trace = s.trace === true || !vp.renderer;
  vp.traceBackend = null;
  updateDisplay();
  vp.update();
  showMode();
  syncMaterial();
  renderLayers();
  renderPresets();
  ready(vp.trace ? "Preparing ray trace" : "Ready");
}

let shareRequest = 0;
async function prepareShare() {
  const ticket = ++shareRequest,
    file = currentFile,
    state = sceneState();
  const address = $("hosted-url").value.trim();
  $("copy-view").disabled = true;
  $("view-url").value = "";
  $("share-status").textContent = "Preparing link…";
  try {
    if (address && address !== file.modelURL && address !== file.hostedCopy) {
      const remote = await remoteFile(address);
      if (remote.size !== file.size) throw new Error("The hosted file differs from the open layout.");
      const chunk = 1024 * 1024;
      for (let offset = 0; offset < file.size; offset += chunk) {
        if (ticket !== shareRequest) return;
        const [a, b] = await Promise.all([remote, file].map(async (blob) => new Uint8Array(await blob.slice(offset, offset + chunk).arrayBuffer())));
        if (!a.every((v, i) => v === b[i])) throw new Error("The hosted file differs from the open layout.");
      }
    }
    const url = await viewLink(location.href, state, file, address);
    if (ticket !== shareRequest) return;
    if (!file.sample && !file.modelURL) file.hostedCopy = address;
    $("view-url").value = url;
    $("copy-view").disabled = false;
    $("share-status").textContent =
      !file.sample && !address
        ? "Includes the layout bytes. Anyone with this link can open the chip." + (url.length > 8000 ? " A hosted URL makes a shorter link." : "")
        : "Includes the camera, materials, visibility and scene settings.";
    $("share-status").textContent += signals.shareNote();
  } catch (error) {
    if (ticket === shareRequest)
      $("share-status").textContent =
        error instanceof TypeError ? "Could not read that URL. Use a direct layout URL that allows browser access." : error.message;
  }
}
$("share").onclick = () => {
  placement.pause();
  const local = !currentFile.sample && !currentFile.modelURL;
  $("hosted-source").hidden = !local;
  $("hosted-url").value = currentFile.modelURL || currentFile.hostedCopy || "";
  $("share-source").textContent = local
    ? "Share a copy of " + currentFile.name + " in the link, or use a hosted copy of the same file."
    : currentFile.name;
  $("share-dialog").showModal();
  prepareShare();
};
$("use-url").onclick = prepareShare;
$("hosted-url").onkeydown = (e) => {
  if (e.key === "Enter") prepareShare();
};
$("hosted-url").oninput = () => {
  shareRequest++;
  $("view-url").value = "";
  $("copy-view").disabled = true;
  $("share-status").textContent = "Choose Use URL to update the link.";
};
$("share-dialog").onclose = () => {
  shareRequest++;
};
$("copy-view").onclick = async () => {
  const input = $("view-url");
  try {
    await navigator.clipboard.writeText(input.value);
    $("share-status").textContent = "Link copied.";
  } catch {
    input.focus();
    input.select();
    $("share-status").textContent = "Link selected. Use your browser’s Copy command.";
  }
};
function prepareSkies(state, id) {
  const skies = new Map();
  const keys = Array.isArray(state.movie?.keys) ? state.movie.keys : [];
  for (const scene of [state, ...keys.map((key) => key?.scene)]) {
    if (readEnvironment(scene, readEnvironment(state)) !== "ocean") continue;
    const saved = scene?.sky ?? state.sky;
    const sky = sharedSky(...(Array.isArray(saved) ? saved.slice(0, 3) : []));
    if (!vp.panoramas?.get(skyKey(sky))?.data) skies.set(skyKey(sky), sky);
  }
  const unique = [...skies.values()];
  if (!unique.length) return;
  return (async () => {
    for (let i = 0; i < unique.length && request === id; i += 2) await Promise.all(unique.slice(i, i + 2).map((sky) => vp.prepareOcean(sky)));
  })();
}
function editingState() {
  const s = sceneState();
  s.traceDevice = vp.traceDevice;
  return s;
}
function historySnapshot() {
  if (!currentFile || importing || vp.movieActive || exporting) return null;
  const s = editingState();
  delete s.signals;
  delete s.placementFrame;
  // A running scan and a resized viewport must not create edits.
  s.scan.phase = vp.phase;
  const scale = vp.fitDistance(1) / vp.fitDistance(s.aspect);
  s.aspect = 1;
  s.position = s.position.map((v, i) => Number((s.target[i] + (v - s.target[i]) * scale).toFixed(10)));
  s.target = s.target.map((v) => Number(v.toFixed(10)));
  return JSON.stringify(s);
}
async function restoreEdit(state, previous) {
  const id = request;
  environment.cancel();
  const cellChange = state.cell !== currentCell;
  const waiting = cellChange ? loadFile(currentFile, state.cell, state) : prepareSkies(state, id);
  if (waiting) {
    const controls = document.querySelectorAll(".workspace, .topbar, #movie-options, #drawing-menu, #ground-menu");
    for (const panel of controls) panel.inert = true;
    try {
      if (cellChange) return await waiting;
      await waiting;
      if (id !== request) return false;
    } finally {
      for (const panel of controls) panel.inert = false;
    }
  }
  const { movie: shot, ...visual } = state;
  const { movie: previousShot, ...previousVisual } = previous;
  if (JSON.stringify(visual) === JSON.stringify(previousVisual)) {
    movie.restore(shot);
    frameGuide.update();
  } else restoreScene(state);
  return true;
}
const edits = editHistory(historySnapshot, restoreEdit, (undo, redo) => {
  $("undo").disabled = !undo;
  $("redo").disabled = !redo;
});
async function travel(direction) {
  if (importing || vp.movieActive || exporting) return;
  try {
    await edits.step(direction);
  } catch (error) {
    notice("Could not restore the edit. " + error.message);
  }
}
$("undo").onclick = () => travel(-1);
$("redo").onclick = () => travel(1);
bindEditHistory(edits.record, travel);
async function openProject(project) {
  const file = project.file;
  file.sample = project.sample;
  file.modelURL = project.source;
  file.hostedCopy = project.hostedCopy;
  if (!(await loadFile(file, project.scene.cell, project.scene, project)))
    throw new Error("Could not open the saved layout. " + $("notice").textContent);
}
const projects = projectLibrary({
  open: openProject,
  filename: () => (importing || vp.movieActive || exporting ? null : currentFile?.name),
  capture() {
    if (!currentFile || importing || vp.movieActive || exporting || environment.pending())
      throw new Error("Wait for the scene to finish loading, then save again.");
    return {
      file: currentFile,
      source: currentFile.modelURL,
      hostedCopy: currentFile.hostedCopy,
      sample: !!currentFile.sample,
      scene: editingState(),
      signalSession: signals.projectState(),
    };
  },
  notice,
});
async function openInitial() {
  const id = beginImport(),
    url = new URL(location.href);
  try {
    await movie.stop();
    if (request !== id) return;
    if (url.searchParams.has("project")) {
      const project = await readProject(url.searchParams.get("project"));
      if (request !== id) return;
      if (!project) throw new Error("This project is no longer saved in this browser. Open another project or layout.");
      await openProject(project);
      return;
    }
    const { state, file: linkedFile } = await readView(url);
    const file =
      linkedFile ??
      (!state && url.searchParams.get("example") === "design02" ? await remoteFile(new URL("./assets/design02.oas", location.href).href) : null);
    if (request !== id) return;
    const p = presets.find((p) => p.id === (state?.preset || url.searchParams.get("preset")));
    if (p) selectPreset(p);
    const env = readEnvironment(state ?? { environment: url.searchParams.get("environment"), preset: p?.id });
    if (!state && p?.id === "bryce" && env === "ocean") vp.spacing = 42;
    const initialSky = state?.sky;
    await environment.choose(
      env,
      sharedSky(...(Array.isArray(initialSky) ? initialSky.slice(0, 3) : [url.searchParams.get("sky")])),
      () => request === id
    );
    if (request !== id) return;
    const surface = url.searchParams.get("surface");
    if (!state && surfacePresets.some((p) => p.id === surface)) {
      vp.setGround({ ...vp.grids, [env]: true }, { ...vp.surfaces, [env]: surfaceStyle(surface) });
      environment.show();
    }
    if (!state) {
      const kinds = (url.searchParams.get("profile") ?? "").split(",");
      vp.setProfile(readProfile({ taper: kinds.includes("taper"), rake: kinds.includes("rake") }));
      vp.setDisplay(vp.exposure, vp.denoise, readEffect(url.searchParams.get("effect")), readHeatmap(url.searchParams.get("heatmap")));
      updateSceneInputs();
    }
    if (!state) {
      vp.setCut({ ...defaultCut, enabled: url.searchParams.get("cut") === "1" });
      vp.setFinish({ ...defaultFinish, allMetals: url.searchParams.get("film") === "1" });
      vp.setScan({ ...defaultScan, enabled: url.searchParams.get("scan") === "1" }, 0.32);
      syncLighting();
    }
    const opened = file ? await loadFile(file, state?.cell, state) : await demo(state?.cell, state);
    if (!opened) return;
    if (!state && url.searchParams.get("color") === "pe" && !$("pe-option").disabled && (file ? currentFile === file : currentFile?.sample)) {
      $("color-mode").value = "pe";
      updateColorMode();
      switchTab("cells");
      $("cell-colors").open = true;
      if (!vp.cut.enabled) revealPE();
    }
    const signalMode = state?.signals?.mode ?? (!state && url.searchParams.get("signals"));
    if (["live", "replay"].includes(signalMode) && (file ? currentFile === file : currentFile?.sample)) {
      switchTab("signals");
      $("signal-settings").open = true;
      signals.select(signalMode, Number.isSafeInteger(state?.signals?.time) ? state.signals.time : 0);
    }
    if (!state && vp.cut.enabled && url.searchParams.get("focus") === "via" && currentFile && (file ? currentFile === file : currentFile.sample))
      focusVia();
    if (file ? currentFile === file : currentFile?.sample) edits.reset();
  } catch (error) {
    if (id === request) {
      notice(
        (url.searchParams.has("project") ? "Could not open project. " : "Could not open shared view. ") +
          (error instanceof TypeError ? "Check that the layout URL allows browser access." : error.message)
      );
      ready(url.searchParams.has("project") ? "Project unavailable" : "Shared view unavailable");
    }
  } finally {
    if (request === id) importing = false;
  }
}
updateSceneInputs();
switchTab("material");
showMode();
renderPresets();
window.addEventListener("hashchange", openInitial);
openInitial();
