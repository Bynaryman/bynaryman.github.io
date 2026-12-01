import { hatchPatterns, paperModes } from "./drawing.js";
import { effectSettings } from "./view-effects.js";
import { randomBaseColor, randomEffectColors } from "./materials.js";

export function drawingControls(vp, showRange) {
  const $ = (id) => document.getElementById(id);
  const fields = {
    pattern: "pen-pattern",
    angle: "pen-angle",
    spacing: "pen-spacing",
    weight: "pen-weight",
    ink: "pen-ink",
    paper: "paper-mode",
    first: "paper-a",
    second: "paper-b",
  };
  for (const [id, label] of Object.entries(hatchPatterns)) $("pen-pattern").add(new Option(label, id));
  function sync() {
    const { technical, ink, relief, color } = effectSettings(vp.effect);
    const d = vp.drawing;
    for (const [field, id] of Object.entries(fields)) $(id).value = d[field];
    for (const [field, unit] of [
      ["angle", "°"],
      ["spacing", " px"],
      ["weight", " px"],
    ])
      showRange(fields[field], $(fields[field]).value + unit);
    $("effect-hint").textContent =
      technical && d.pattern === "adaptive"
        ? "Narrow features use dots, medium features use dashes, and wide faces use lines. Width is measured in the current view."
        : "Contours follow changes in height, depth and surface direction.";
    $("effect-hint").hidden = !technical && !relief;
    $("pen-controls").hidden = !technical;
    $("paper-first").hidden = d.paper === "default";
    $("paper-second").hidden = !["fade", "radial"].includes(d.paper);
    $("paper-first").querySelector("span").textContent = { solid: "Color", fade: "Top", radial: "Center" }[d.paper] || "First color";
    $("paper-second").querySelector("span").textContent = d.paper === "radial" ? "Edge" : "Bottom";
    const active = [
      relief && "Clay",
      technical && "Pen",
      color !== "off" && $("effect-color").selectedOptions[0].text,
      ink && "Ink",
      d.paper !== "default" && "Paper",
    ].filter(Boolean);
    $("drawing-summary").textContent = active.join(" · ") || "Off";
  }
  function apply(changes) {
    vp.setDisplay(vp.exposure, vp.denoise, vp.effect, vp.heatmap, { ...vp.drawing, ...changes });
    sync();
  }
  for (const [field, id] of Object.entries(fields)) {
    const el = $(id);
    el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => apply({ [field]: el.type === "range" ? el.valueAsNumber : el.value }));
  }
  const pick = (options) => options[Math.floor(Math.random() * options.length)];
  $("shuffle-pen").onclick = () =>
    apply({
      pattern: pick(Object.keys(hatchPatterns).filter((p) => p !== vp.drawing.pattern && p !== "shadow")),
      angle: pick([-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75]),
      spacing: pick([4, 6, 8, 10, 12, 16]),
      weight: pick([0.75, 1, 1.25, 1.5, 2]),
      ink: randomBaseColor({ color: vp.drawing.ink, type: "metal" }),
    });
  $("shuffle-paper").onclick = () => {
    const [first, second] = randomEffectColors(vp.drawing.first);
    apply({ paper: vp.drawing.paper === "default" ? pick(paperModes.slice(1)) : vp.drawing.paper, first, second });
  };
  return sync;
}
