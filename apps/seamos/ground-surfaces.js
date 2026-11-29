// Surface colors are stored as sRGB hex; renderers mix the two inks in linear light.
export const surfaceSize = [18, 11.25];
export const surfacePresets = [
  { id: "grid", name: "Open grid", group: "Guide", pattern: "grid", base: "#3d5769", ink: "#99d1d6" },
  { id: "cutting-green", name: "Forest cutting mat", group: "Cutting mats", pattern: "cutting", base: "#12574a", ink: "#eaf0ce" },
  { id: "cutting-graphite", name: "Graphite cutting mat", group: "Cutting mats", pattern: "cutting", base: "#333940", ink: "#edcf83" },
  { id: "blueprint-blue", name: "Blue / white", group: "Blueprints", pattern: "blueprint", base: "#12407b", ink: "#f4f5ec" },
  { id: "blueprint-green", name: "Green / white", group: "Blueprints", pattern: "blueprint", base: "#195648", ink: "#f2f5e9" },
  { id: "blueprint-black", name: "Black / white", group: "Blueprints", pattern: "blueprint", base: "#202125", ink: "#faf8ee" },
  { id: "soldering-mat", name: "Silicone soldering mat", group: "Workbench", pattern: "silicone", base: "#227899", ink: "#a3dfdb" },
  { id: "esd-mat", name: "ESD rubber mat", group: "Workbench", pattern: "esd", base: "#303638", ink: "#f7c960" },
  { id: "beech", name: "Beech benchtop", group: "Workbench", pattern: "wood", base: "#d6ad79", ink: "#784a2f" },
  { id: "walnut", name: "Walnut benchtop", group: "Workbench", pattern: "wood", base: "#8b5c43", ink: "#3e2923" },
];
const byId = new Map(surfacePresets.map((p) => [p.id, p]));
export function surfaceDefinition(id) {
  return byId.get(id) ?? surfacePresets[0];
}
export function surfaceStyle(id) {
  const preset = surfaceDefinition(id);
  return { preset: preset.id, base: preset.base, ink: preset.ink };
}
export const defaultSurface = surfaceStyle("grid");
export function readSurfaces(value) {
  const styles = {};
  for (const env of ["studio", "ocean", "cube", "none"]) {
    const entry = value?.[env];
    if (!byId.has(entry?.preset)) continue;
    const style = surfaceStyle(entry.preset);
    for (const key of ["base", "ink"])
      if (typeof entry[key] === "string" && /^#[0-9a-f]{6}$/i.test(entry[key])) style[key] = entry[key].toLowerCase();
    styles[env] = style;
  }
  return styles;
}
export function sameSurface(a, b) {
  return a.preset === b.preset && a.base === b.base && a.ink === b.ink;
}

// Sample the same top-down mask as a bilinear GPU texture. Red is the fraction
// of marking ink; green carries small variations in the material's brightness.
export function sampleSurface(mask, x, z, base, ink) {
  const { width, height, data } = mask;
  const u = Math.max(0, Math.min(width - 1, (x / surfaceSize[0] + 0.5) * width - 0.5));
  const v = Math.max(0, Math.min(height - 1, (z / surfaceSize[1] + 0.5) * height - 0.5));
  const x0 = Math.floor(u),
    y0 = Math.floor(v),
    fx = u - x0,
    fy = v - y0;
  const a = 4 * (y0 * width + x0),
    b = a + (x0 + 1 < width ? 4 : 0),
    c = a + (y0 + 1 < height ? 4 * width : 0),
    d = b + c - a;
  function channel(k) {
    return ((1 - fy) * ((1 - fx) * data[a + k] + fx * data[b + k]) + fy * ((1 - fx) * data[c + k] + fx * data[d + k])) / 255;
  }
  const t = channel(0),
    light = channel(1) * 1.25;
  return base.map((v, i) => (v + (ink[i] - v) * t) * light);
}
