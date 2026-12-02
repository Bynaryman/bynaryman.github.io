import { hatchPatterns, penMappings, penGroups, penFaces, shuffleHatches, hatchMark } from "./pen-hatches.js";
import { paperModes, rgbBytes } from "./drawing.js";
import { effectSettings } from "./view-effects.js";
import { randomBaseColor, randomEffectColors } from "./materials.js";

export function drawingControls(vp, showRange) {
  const $ = (id) => document.getElementById(id);
  const fields = {
    mapping: "pen-mapping",
    spacing: "pen-spacing",
    weight: "pen-weight",
    ink: "pen-ink",
    paper: "paper-mode",
    first: "paper-a",
    second: "paper-b",
  };
  for (const [id, label] of Object.entries(hatchPatterns)) $("pen-pattern").add(new Option(label, id));
  for (const [id, label] of Object.entries(penMappings)) $("pen-mapping").add(new Option(label, id));
  let selection = 0,
    rendered;
  const groupBox = $("pen-groups");
  function paintSwatch(canvas, rule, d) {
    const { width: w, height: h } = canvas,
      ctx = canvas.getContext("2d"),
      image = ctx.createImageData(w, h);
    const a = (rule.angle * Math.PI) / 180,
      cs = Math.cos(a),
      sn = Math.sin(a),
      ink = rgbBytes(d.ink),
      paper = [247, 245, 234];
    for (let i = 0; i < w * h; i++) {
      const x = i % w,
        y = Math.floor(i / w),
        along = x * cs + y * sn,
        across = y * cs - x * sn;
      const pattern = rule.pattern === "adaptive" ? (x < w / 3 ? "dots" : x < (2 * w) / 3 ? "dashes" : "lines") : rule.pattern;
      const mark = hatchMark(pattern, across, along, d.spacing, d.weight) * (pattern === "shadow" ? 0.35 : 0.85);
      for (let k = 0; k < 3; k++) image.data[4 * i + k] = paper[k] + (ink[k] - paper[k]) * mark;
      image.data[4 * i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  function showGroups(d, groups) {
    groupBox.hidden = !groups.length;
    const previous = rendered;
    if (!previous || d.mapping !== previous.mapping) {
      groupBox.replaceChildren();
      selection = 0;
      const matrix = d.mapping === "combined";
      groupBox.dataset.matrix = String(matrix);
      groupBox.style.setProperty("--pen-columns", groups.length.toString());
      function heading(text, material = false) {
        const label = document.createElement("span");
        label.textContent = text;
        if (material) label.className = "pen-material";
        groupBox.append(label);
      }
      if (matrix) {
        heading("");
        for (const face of penFaces) heading(face);
      } else for (const g of groups) heading(g.label);
      for (const [i, g] of groups.entries()) {
        if (matrix && i % 3 === 0) heading(g.label.split(" · ")[0], true);
        const button = document.createElement("button"),
          canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 20;
        canvas.setAttribute("aria-hidden", "true");
        button.append(canvas);
        button.onclick = () => {
          selection = i;
          sync();
        };
        groupBox.append(button);
      }
    }
    const redraw = !previous || ["mapping", "rules", "ink", "weight", "spacing"].some((k) => previous[k] !== d[k]);
    for (const [i, button] of [...groupBox.querySelectorAll("button")].entries()) {
      const g = groups[i],
        rule = d.rules[g.key] ?? g;
      button.setAttribute("aria-pressed", String(selection === i));
      if (redraw) {
        button.title = g.label + " · " + hatchPatterns[rule.pattern] + " · " + Math.round(rule.angle) + "°";
        button.setAttribute("aria-label", button.title);
        paintSwatch(button.firstChild, rule, d);
      }
    }
    rendered = d;
    return groups[selection];
  }
  function sync() {
    const { technical, ink, relief, color } = effectSettings(vp.effect);
    const d = vp.drawing;
    for (const [field, id] of Object.entries(fields)) $(id).value = d[field];
    const g = showGroups(d, penGroups(d.mapping));
    $("pen-polygon-options").hidden = !g;
    $("pen-fit").checked = d.fitPen;
    $("pen-vary").checked = d.varyPen;
    const rule = g ? d.rules[g.key] ?? g : d;
    $("pen-pattern").value = rule.pattern;
    $("pen-angle").value = rule.angle;
    $("pen-pattern-label").textContent = g ? "Hatch for " + g.label : "Hatching";
    $("shuffle-pen").querySelector("span").textContent = g ? "Shuffle hatches" : "Shuffle pen";
    showRange("pen-angle", Math.round(rule.angle) + "°");
    for (const [field, unit] of [
      ["spacing", " px"],
      ["weight", " px"],
    ])
      showRange(
        fields[field],
        g && d.fitPen
          ? field === "weight"
            ? Math.max(3.5, d.weight * 13).toFixed(1) + "% of spacing"
            : "≤ " + Number((d.spacing * 6.5).toFixed(1)) + "% of part width"
          : g
            ? Number((d[field] / 4).toFixed(2)) + "% of long edge"
            : $(fields[field]).value + unit
      );
    $("effect-hint").textContent =
      technical && rule.pattern === "adaptive"
        ? "Narrow features use dots, medium features use dashes, and wide faces use lines. Width is measured in the current view."
        : technical && g
          ? "Select a swatch to edit its pattern and angle. Spacing and stroke width apply to all surfaces."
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
  $("pen-fit").onchange = () => apply({ fitPen: $("pen-fit").checked });
  $("pen-vary").onchange = () => apply({ varyPen: $("pen-vary").checked });
  function changeRule() {
    const rule = { pattern: $("pen-pattern").value, angle: $("pen-angle").valueAsNumber };
    const group = penGroups(vp.drawing.mapping)[selection];
    apply(group ? { rules: { ...vp.drawing.rules, [group.key]: rule } } : rule);
  }
  $("pen-pattern").onchange = changeRule;
  $("pen-angle").oninput = changeRule;
  const pick = (options) => options[Math.floor(Math.random() * options.length)];
  $("shuffle-pen").onclick = () => {
    if (vp.drawing.mapping !== "uniform")
      return apply({ rules: shuffleHatches(vp.drawing), penSeed: (vp.drawing.penSeed + 1 + Math.floor(Math.random() * 255)) & 255 });
    apply({
      pattern: pick(Object.keys(hatchPatterns).filter((p) => p !== vp.drawing.pattern && p !== "shadow")),
      angle: pick([-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75]),
      spacing: pick([4, 6, 8, 10, 12, 16]),
      weight: pick([0.75, 1, 1.25, 1.5, 2]),
      ink: randomBaseColor({ color: vp.drawing.ink, type: "metal" }),
    });
  };
  $("shuffle-paper").onclick = () => {
    const [first, second] = randomEffectColors(vp.drawing.first);
    apply({ paper: vp.drawing.paper === "default" ? pick(paperModes.slice(1)) : vp.drawing.paper, first, second });
  };
  return sync;
}
