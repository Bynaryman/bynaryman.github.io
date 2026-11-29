import { atmosphere, randomSky, randomWater, seas, sharedSky, skies, skyKey, waterPreset, defaultWater } from "./bryce.js";
import { cubeFinishes } from "./enclosure.js";
import { Color } from "./lib/graphics.js";

export function environmentPanel(vp, movie, notice, showRange) {
  const $ = (id) => document.getElementById(id);
  const amounts = ["low", "high", "haze", "night", "stars"];
  let revision = 0,
    pending;
  for (const [id, options] of [
    ["sky-name", skies],
    ["water-name", seas],
  ])
    $(id).replaceChildren(...options.map(({ name }) => new Option(name, name)));
  const waveStrength = (w) => w.bands.reduce((sum, b) => sum + Math.abs(b.amplitude), 0);
  function range(id, v, unit) {
    $(id).value = v;
    showRange(id, $(id).value + unit);
  }
  function selectRecipe(id, name, custom) {
    const select = $(id);
    select.querySelector('[value="custom"]')?.remove();
    if (custom) {
      const current = new Option(name + " · variation", "custom");
      current.disabled = true;
      select.add(current, 0);
    }
    select.value = custom ? "custom" : name;
  }
  function showGrid() {
    const on = vp.grid.visible;
    $("grid").setAttribute("aria-pressed", String(on));
    $("grid").title = on ? "Hide ground grid" : "Show ground grid";
  }
  $("grid").onclick = () => {
    vp.setGrids({ ...vp.grids, [vp.environment]: !vp.grid.visible });
    showGrid();
  };
  function show() {
    movie.sync();
    const env = vp.environment,
      sky = pending ?? vp.sky,
      lab = atmosphere(sky),
      c = vp.cube;
    $("environment").value = env;
    $("bryce-variations").hidden = env !== "ocean";
    $("cube-settings").hidden = env !== "cube";
    $("fit").title = env === "cube" ? "Fit cube (F)" : "Fit layout (F)";
    $("fit").setAttribute("aria-label", env === "cube" ? "Fit cube" : "Fit layout");
    showGrid();
    $("cube-finish").value = c.finish;
    $("cube-tint").value = c.tint;
    range("cube-size", Math.round(c.size * 100), "%");
    range("cube-caustics", Math.round(c.caustics * 100), "%");
    $("cube-caustics").parentElement.hidden = c.finish !== "water";
    selectRecipe("sky-name", sky.name, !!sky.turn || skyKey(sky) !== skyKey(sharedSky(sky.name)));
    selectRecipe("water-name", vp.water.name, JSON.stringify(vp.water) !== JSON.stringify(waterPreset(vp.water.name)));
    $("photo-atmosphere").hidden = !sky.file || !!sky.lab;
    range("sky-turn", Math.round(sky.turn * 360), "°");
    range("sky-elevation", Math.round(lab.elevation), "°");
    for (const k of amounts) range("sky-" + k, Math.round(lab[k] * 100), "%");
    $("sky-moon").checked = lab.moon;
    $("water-tint").value = "#" + new Color(...vp.water.color).getHexString();
    range("water-height", Math.round((100 * waveStrength(vp.water)) / waveStrength(defaultWater)), "%");
  }
  function trim() {
    const cache = vp.panoramas;
    if (!cache || cache.size < 6) return;
    const keep = new Set([skyKey(vp.sky), ...Array.from(cache.keys()).slice(-3)]);
    for (const key of movie.state().keys) if (key.scene?.environment === "ocean") keep.add(skyKey(sharedSky(...key.scene.sky)));
    for (const [k, v] of cache) if (v.data && !keep.has(k)) cache.delete(k);
  }
  function cancel() {
    revision++;
    pending = null;
    $("bryce-variations").removeAttribute("aria-busy");
  }
  async function choose(env, sky = vp.sky, active = () => true) {
    cancel();
    const ticket = revision;
    try {
      if (env === "ocean") {
        pending = sky;
        $("bryce-variations").setAttribute("aria-busy", "true");
        const panorama = await vp.prepareOcean(sky);
        if (ticket !== revision || !active() || vp.movieActive) return;
        vp.setSky(sky, panorama);
      }
      if (active() && !vp.movieActive) vp.setEnvironment(env);
    } catch (error) {
      if (ticket === revision) notice("Could not load this sky. " + error.message);
    } finally {
      if (ticket === revision) {
        cancel();
        show();
        trim();
      }
    }
  }
  $("environment").onchange = (e) => choose(e.target.value);
  $("sky-name").onchange = (e) => choose("ocean", sharedSky(e.target.value));
  $("shuffle-sky").onclick = () => choose("ocean", randomSky(pending ?? vp.sky));
  function editSky(k, value) {
    const sky = pending ?? vp.sky;
    const next = k === "turn" ? sharedSky(sky.name, value, sky.lab) : sharedSky(sky.name, sky.turn, { ...atmosphere(sky), [k]: value });
    choose("ocean", next);
  }
  for (const k of [...amounts, "turn", "elevation"]) {
    const id = "sky-" + k,
      unit = amounts.includes(k) ? "%" : "°";
    $(id).oninput = (e) => showRange(id, e.target.value + unit);
    $(id).onchange = (e) => editSky(k, Number(e.target.value) / (k === "turn" ? 360 : amounts.includes(k) ? 100 : 1));
  }
  $("sky-moon").onchange = (e) => editSky("moon", e.target.checked);
  function water(next) {
    vp.setWater(next);
    show();
  }
  $("water-name").onchange = (e) => water(waterPreset(e.target.value));
  $("shuffle-water").onclick = () => water(randomWater(vp.water));
  $("water-tint").oninput = (e) => water({ ...vp.water, color: new Color(e.target.value).toArray() });
  $("water-height").oninput = (e) => {
    const base = waveStrength(vp.water) > 0 ? vp.water : waterPreset(vp.water.name);
    const ratio = (Number(e.target.value) * waveStrength(defaultWater)) / (100 * waveStrength(base));
    water({ ...vp.water, bands: base.bands.map((b) => ({ ...b, amplitude: b.amplitude * ratio })) });
  };
  function cube(patch) {
    vp.setCube({ ...vp.cube, ...patch });
    show();
  }
  $("cube-finish").onchange = (e) => cube({ finish: e.target.value, tint: cubeFinishes[e.target.value].color });
  $("cube-tint").oninput = (e) => cube({ tint: e.target.value });
  for (const k of ["size", "caustics"]) $("cube-" + k).oninput = (e) => cube({ [k]: Number(e.target.value) / 100 });
  return { show, choose, cancel };
}
