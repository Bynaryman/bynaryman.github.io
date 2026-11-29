import { addNightLight } from "./night-sky.js";

// World-space units and directions shared by the raster and CPU renderers.
export const waterLevel = -0.045;
// The first four skies retain the original photographic panoramas. All skies
// have an editable atmosphere; a saved recipe is independent of its rotation.
export const skies = [
  { name: "Sunset", file: "bryce-sky", elevation: 6, light: 0xffdcc5 },
  { name: "Daybreak", file: "bryce-daybreak", elevation: 9, light: 0xffbc91 },
  { name: "Trade winds", file: "bryce-trade-winds", elevation: 28, light: 0xfff5e7 },
  { name: "Squall", file: "bryce-squall", elevation: 14, light: 0xd7deeb },
  { name: "Fair-weather cumulus", elevation: 38, light: 0xfff3dc, clouds: [0.63, 0.12], haze: 0.2 },
  { name: "Cirrus veil", elevation: 18, light: 0xffe1c5, clouds: [0.08, 0.78], haze: 0.14 },
  { name: "Apricot dusk", elevation: 3, light: 0xffb08a, clouds: [0.38, 0.54], haze: 0.57 },
  { name: "Blue hour", elevation: 2, light: 0xabbbe9, clouds: [0.34, 0.44], haze: 0.56, night: 0.65 },
  { name: "Moonlit banks", elevation: 6, light: 0xa7c6ff, clouds: [0.63, 0.16], haze: 0.24, night: 1 },
  { name: "Deep star field", elevation: 31, light: 0x869adc, clouds: [0.05, 0.19], haze: 0.08, night: 1 },
];
export const defaultSky = { ...skies[0], turn: 0 };
const unit = (n, base) => (Number.isFinite(n) && n >= 0 && n <= 1 ? n : base);
export function atmosphere(sky) {
  const base = skies.find((s) => s.name === sky.name) ?? skies[0];
  return (
    sky.lab ?? {
      seed: 1123 + skies.indexOf(base) * 103,
      low: base.clouds?.[0] ?? 0.46,
      high: base.clouds?.[1] ?? 0.28,
      haze: base.haze ?? 0.28,
      night: base.night ?? 0,
      stars: base.night ? 0.85 : 0.45,
      moon: !!base.night,
      elevation: base.elevation,
    }
  );
}
export function sharedSky(name, turn = 0, recipe) {
  const base = skies.find((s) => s.name === name) ?? skies[0];
  const angle = unit(turn, 0);
  if (base === skies[0] && !angle && !recipe) return defaultSky;
  const sky = { ...base, turn: angle };
  if (!recipe && base.file) return sky;
  const lab = atmosphere(sky);
  if (recipe && typeof recipe === "object") {
    for (const key of ["low", "high", "haze", "night", "stars"]) lab[key] = unit(recipe[key], lab[key]);
    if (Number.isInteger(recipe.seed)) lab.seed = recipe.seed >>> 0;
    if (typeof recipe.moon === "boolean") lab.moon = recipe.moon;
    if (Number.isFinite(recipe.elevation)) lab.elevation = Math.min(80, Math.max(1, recipe.elevation));
  }
  sky.lab = lab;
  sky.elevation = lab.elevation;
  const warm = 1 - Math.min(1, lab.elevation / 25);
  sky.light =
    (Math.round(255 - 99 * lab.night) << 16) |
    (Math.round(246 - 61 * warm - 53 * lab.night) << 8) |
    Math.round(228 - 82 * warm + (27 + 82 * warm) * lab.night);
  return sky;
}
export const skyKey = (sky) => (sky.lab ? sky.name + JSON.stringify(sky.lab) : sky.file);
export const skyState = (sky) => (sky.lab ? [sky.name, sky.turn, { ...sky.lab }] : [sky.name, sky.turn]);
function pickDifferent(choices, name) {
  const available = choices.filter((choice) => choice.name !== name);
  return available[Math.floor(Math.random() * available.length)];
}
export function randomSky(previous) {
  const base = pickDifferent(skies, previous.name),
    rand = Math.random;
  const night = Math.min(1, Math.max(0, (base.night ?? 0) + (rand() - 0.4) * 0.38));
  return sharedSky(base.name, rand(), {
    seed: Math.floor(rand() * 0xffffffff),
    low: rand() * 0.92,
    high: rand() * 0.92,
    haze: rand() * 0.8,
    night,
    moon: night > 0.35 && rand() > 0.17,
    stars: rand(),
    elevation: 2 + rand() * 48,
  });
}
export function sunDirection(sky) {
  const yaw = (0.179 - 0.5 + sky.turn) * 2 * Math.PI,
    elevation = (sky.elevation * Math.PI) / 180;
  return [Math.cos(yaw) * Math.cos(elevation), Math.sin(elevation), Math.sin(yaw) * Math.cos(elevation)];
}

// Each band describes two crossed swells. Distant ripples fade into the horizon.
const swellBands = [
  { x: 0.67, z: 1.34, amplitude: 0.036, phase: 1.6 },
  { x: -2.4, z: 3.82, amplitude: 0.032, phase: 0.7 },
  { x: 4.78, z: 8.95, amplitude: 0.029, phase: 2.4 },
  { x: -8.25, z: 17.82, amplitude: 0.017, phase: 4.9 },
];
export const defaultWater = { name: "Sunset ripples", color: [0.045, 0.15, 0.21], bands: swellBands };
export const seas = [
  { name: defaultWater.name, color: defaultWater.color, amplitude: 1, frequency: 1 },
  { name: "Glass lagoon", color: [0.028, 0.23, 0.2], amplitude: 0.35, frequency: 0.77 },
  { name: "Open swell", color: [0.014, 0.075, 0.18], amplitude: 1.45, frequency: 0.58 },
  { name: "Wind chop", color: [0.024, 0.14, 0.17], amplitude: 1.7, frequency: 1.58 },
  { name: "Silver tide", color: [0.16, 0.21, 0.26], amplitude: 0.72, frequency: 0.95 },
  { name: "Glacial melt", color: [0.035, 0.29, 0.36], amplitude: 0.58, frequency: 1.35 },
  { name: "Black fjord", color: [0.014, 0.033, 0.058], amplitude: 0.64, frequency: 0.62 },
  { name: "Sargasso", color: [0.055, 0.17, 0.075], amplitude: 1.13, frequency: 0.92 },
  { name: "Coral shallows", color: [0.025, 0.34, 0.31], amplitude: 0.48, frequency: 1.7 },
];
export function sharedWater(value) {
  const sea = seas.find((s) => s.name === value?.name);
  if (!sea || !Array.isArray(value.bands) || value.bands.length !== 4) return defaultWater;
  const bands = value.bands.map((b) => {
    if (!b || !["x", "z", "amplitude", "phase"].every((k) => Number.isFinite(b[k]) && Math.abs(b[k]) < 64) || Math.hypot(b.x, b.z) < 0.001)
      return null;
    return { x: b.x, z: b.z, amplitude: b.amplitude, phase: b.phase };
  });
  if (bands.includes(null)) return defaultWater;
  const color = Array.isArray(value.color) && value.color.length === 3 ? sea.color.map((v, i) => unit(value.color[i], v)) : sea.color;
  return { name: sea.name, color, bands };
}
export function waterPreset(name) {
  const sea = seas.find((s) => s.name === name);
  if (!sea || sea.name === defaultWater.name) return defaultWater;
  return {
    name: sea.name,
    color: [...sea.color],
    bands: swellBands.map((b) => ({ ...b, x: b.x * sea.frequency, z: b.z * sea.frequency, amplitude: b.amplitude * sea.amplitude })),
  };
}
export function randomWater(previous) {
  const sea = pickDifferent(seas, previous.name);
  const angle = Math.random() * Math.PI * 2,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const bands = swellBands.map((b) => {
    const scale = sea.frequency * (0.75 + Math.random() * 0.5);
    return {
      x: (b.x * cos - b.z * sin) * scale,
      z: (b.x * sin + b.z * cos) * scale,
      amplitude: b.amplitude * sea.amplitude * (0.75 + Math.random() * 0.5),
      phase: b.phase * (0.7 + Math.random() * 0.6),
    };
  });
  return { name: sea.name, color: sea.color.map((c) => Math.min(1, c * (0.55 + Math.random() * 1.1))), bands };
}
export function waterNormal(x, z, distance, normal, bands, waveTime = 0) {
  const warp = 1.8 * Math.sin(0.42 * x + 0.19 * z) + 0.65 * Math.sin(0.73 * z - 0.17 * x);
  let dx = 0,
    dz = 0;
  for (const [i, band] of bands.entries()) {
    const wave =
      (band.amplitude * Math.cos(band.x * x + band.z * z + band.phase * warp + waveTime * (i + 1))) /
      (1 + distance * Math.hypot(band.x, band.z) * 0.0008);
    const k = Math.hypot(band.x, band.z);
    dx += (wave * band.x) / k;
    dz += (wave * band.z) / k;
  }
  return normal.set(-dx, 1, -dz).normalize();
}
const linear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
// Equirectangular, bilinear sky sampling, with a wrapped longitude and clamped poles.
export function sampleSky({ width, height, pixels, night }, d, skyTurn = 0, pixel = 0.001) {
  const u = Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5 + skyTurn;
  const lat = Math.asin(Math.min(1, Math.max(-1, d.y)));
  const x = u * width - 0.5;
  const y = Math.max(0, Math.min(height - 1, (0.5 - lat / Math.PI) * height - 0.5));
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const x0 = ((ix % width) + width) % width,
    x1 = (x0 + 1) % width,
    y1 = Math.min(iy + 1, height - 1);
  const a = (iy * width + x0) * 4,
    b = (iy * width + x1) * 4,
    c = (y1 * width + x0) * 4,
    e = (y1 * width + x1) * 4;
  const rgb = [0, 1, 2].map(
    (k) =>
      (1 - fy) * ((1 - fx) * linear[pixels[a + k]] + fx * linear[pixels[b + k]]) +
      fy * ((1 - fx) * linear[pixels[c + k]] + fx * linear[pixels[e + k]])
  );
  if (!night) return rgb;
  const transmission = ((1 - fy) * ((1 - fx) * pixels[a + 3] + fx * pixels[b + 3]) + fy * ((1 - fx) * pixels[c + 3] + fx * pixels[e + 3])) / 255;
  return addNightLight(rgb, night, u, lat, pixel, transmission);
}
