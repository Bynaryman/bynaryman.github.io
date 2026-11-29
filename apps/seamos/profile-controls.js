import { heatmaps, heatmapBytes, randomHeatmap } from "./heatmap.js";

export function profileControls(vp, showRange) {
  const $ = (id) => document.getElementById(id),
    picker = $("heatmap"),
    strength = $("profile-strength");
  for (const [id, p] of Object.entries(heatmaps)) picker.add(new Option(p.name, id));
  const generated = new Option("Generated gradient", "custom");
  generated.disabled = true;
  picker.add(generated);
  let shownRamp;
  function sync() {
    const active = vp.effect === "topography";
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
    $("extrusion-profile").value = vp.profile.kind;
    $("profile-strength-row").hidden = vp.profile.kind === "original";
    strength.value = Math.round(vp.profile.amount * 100);
    showRange("profile-strength", strength.value + "%");
    const note = $("profile-note");
    note.hidden = vp.profile.kind === "original";
    note.textContent =
      vp.profile.kind === "taper"
        ? "Narrows the tops of convex features while keeping their bases fixed."
        : "Slopes each feature’s top across its shorter dimension.";
  }
  function palette(id) {
    vp.setDisplay(vp.exposure, vp.denoise, vp.effect, id);
    sync();
  }
  picker.onchange = () => palette(picker.value);
  $("shuffle-heatmap").onclick = () => palette(randomHeatmap(vp.heatmap));
  $("extrusion-profile").onchange = (e) => {
    vp.setProfile({ ...vp.profile, kind: e.target.value });
    sync();
  };
  let pendingFrame = 0;
  function applyStrength() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    vp.setProfile({ ...vp.profile, amount: Number(strength.value) / 100 });
    sync();
  }
  strength.oninput = () => {
    showRange("profile-strength", strength.value + "%");
    if (!pendingFrame) pendingFrame = requestAnimationFrame(applyStrength);
  };
  strength.onchange = applyStrength;
  return sync;
}
