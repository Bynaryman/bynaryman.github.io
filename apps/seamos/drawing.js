import { hatchPatterns, penMappings, penGroups } from "./pen-hatches.js";
export { hatchPatterns };
export const paperModes = ["default", "solid", "fade", "radial"];
export const defaultDrawing = Object.freeze({
  mapping: "combined",
  fitPen: true,
  varyPen: true,
  penSeed: 0,
  rules: Object.freeze({}),
  pattern: "shadow",
  angle: -27,
  spacing: 4,
  weight: 1,
  ink: "#253d47",
  paper: "default",
  first: "#eef0e7",
  second: "#748da0",
});
export function readDrawing(value) {
  const d = { ...defaultDrawing };
  if (!value) return d;
  const savedPattern = typeof value.pattern === "string" && Object.hasOwn(hatchPatterns, value.pattern);
  if (typeof value.mapping === "string" && Object.hasOwn(penMappings, value.mapping)) d.mapping = value.mapping;
  else if (savedPattern) d.mapping = "uniform";
  // Preserve the fixed scale and continuous hatching in older shared drawings.
  for (const key of ["fitPen", "varyPen"]) d[key] = typeof value[key] === "boolean" ? value[key] : !savedPattern;
  if (Number.isInteger(value.penSeed) && value.penSeed >= 0 && value.penSeed <= 255) d.penSeed = value.penSeed;
  const rules = {};
  if (value.rules && typeof value.rules === "object") {
    for (const mode of ["material", "face", "combined"])
      for (const { key } of penGroups(mode)) {
        const r = value.rules[key];
        if (r && typeof r.pattern === "string" && Object.hasOwn(hatchPatterns, r.pattern) && Number.isFinite(r.angle) && Math.abs(r.angle) <= 90)
          rules[key] = { pattern: r.pattern, angle: r.angle };
      }
  }
  d.rules = rules;
  if (savedPattern) d.pattern = value.pattern;
  if (paperModes.includes(value.paper)) d.paper = value.paper;
  for (const [k, min, max] of [
    ["angle", -90, 90],
    ["spacing", 1, 24],
    ["weight", 0.1, 3],
  ]) {
    if (Number.isFinite(value[k]) && value[k] >= min && value[k] <= max) d[k] = value[k];
  }
  for (const k of ["ink", "first", "second"]) if (typeof value[k] === "string" && /^#[0-9a-f]{6}$/i.test(value[k])) d[k] = value[k].toLowerCase();
  return d;
}
export function rgbBytes(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
