import { hatchPatterns, penMappings, penGroups } from "./pen-hatches.js";
export { hatchPatterns };
export const paperModes = ["default", "solid", "fade", "radial"];
export const defaultDrawing = Object.freeze({
  mapping: "combined",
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
  if (typeof value.mapping === "string" && Object.hasOwn(penMappings, value.mapping)) d.mapping = value.mapping;
  else if (typeof value.pattern === "string" && Object.hasOwn(hatchPatterns, value.pattern)) d.mapping = "uniform";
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
  if (typeof value.pattern === "string" && Object.hasOwn(hatchPatterns, value.pattern)) d.pattern = value.pattern;
  if (paperModes.includes(value.paper)) d.paper = value.paper;
  for (const [k, min, max] of [
    ["angle", -90, 90],
    ["spacing", 3, 24],
    ["weight", 0.5, 3],
  ]) {
    if (Number.isFinite(value[k]) && value[k] >= min && value[k] <= max) d[k] = value[k];
  }
  for (const k of ["ink", "first", "second"]) if (typeof value[k] === "string" && /^#[0-9a-f]{6}$/i.test(value[k])) d[k] = value[k].toLowerCase();
  return d;
}
export function rgbBytes(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
