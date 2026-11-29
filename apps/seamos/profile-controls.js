import { heatmaps, heatmapBytes, randomHeatmap } from "./heatmap.js";

import { effectSettings } from "./view-effects.js";

export function profileControls(vp, showRange) {
  const $ = (id) => document.getElementById(id),
    picker = $("heatmap");
  const kinds = ["taper", "rake"];
  for (const [id, p] of Object.entries(heatmaps)) picker.add(new Option(p.name, id));
  const generated = new Option("Generated gradient", "custom");
  generated.disabled = true;
  picker.add(generated);
  let shownRamp;
  function sync() {
    const active = effectSettings(vp.effect).color === "topography";
    $("heatmap-controls").hidden = !active;
    if (active && shownRamp !== vp.heatmap) {
      shownRamp = vp.heatmap;
      generated.hidden = !!heatmaps[vp.heatmap];
      picker.value = generated.hidden ? vp.heatmap : "custom";
      const ramp = heatmapBytes(vp.heatmap);
      $("heatmap-key")
        .getContext("2d")
        .putImageData(new ImageData(new Uint8ClampedArray(ramp.buffer, 4, 255 * 4), 255, 1), 0, 0);
    }
    for (const kind of kinds) {
      $("profile-" + kind).checked = vp.profile[kind];
      $(kind + "-strength-row").hidden = !vp.profile[kind];
      const id = kind + "-strength";
      $(id).value = Math.round(100 * vp.profile[kind + "Strength"]);
      showRange(id, $(id).value + "%");
    }
  }
  function palette(id) {
    vp.setDisplay(vp.exposure, vp.denoise, vp.effect, id);
    sync();
  }
  picker.onchange = () => palette(picker.value);
  $("shuffle-heatmap").onclick = () => palette(randomHeatmap(vp.heatmap));
  let pendingFrame = 0;
  function applyProfiles() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    vp.setProfile({
      taper: $("profile-taper").checked,
      rake: $("profile-rake").checked,
      taperStrength: Number($("taper-strength").value) / 100,
      rakeStrength: Number($("rake-strength").value) / 100,
    });
    sync();
  }
  for (const kind of kinds) {
    $("profile-" + kind).onchange = applyProfiles;
    const id = kind + "-strength";
    $(id).oninput = () => {
      showRange(id, $(id).value + "%");
      if (!pendingFrame) pendingFrame = requestAnimationFrame(applyProfiles);
    };
    $(id).onchange = applyProfiles;
  }
  return sync;
}
