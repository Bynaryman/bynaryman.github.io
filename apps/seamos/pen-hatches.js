export const hatchPatterns = {
  shadow: "Shadow hatch",
  lines: "Parallel lines",
  dots: "Dotted parallel",
  dashes: "Dashed parallel",
  dashdot: "Dash-dot parallel",
  cross: "Crosshatch",
  adaptive: "By feature width",
};

// The material index is shared with the ray tracer, where glass has index 2.
export const penMaterials = ["metal", "matte", "glass", "iridescent"];
export const penFaces = ["Layer face", "X wall", "Y wall"];
export const penMappings = { combined: "Material and face", material: "Material", face: "Face direction", uniform: "One hatch everywhere" };
const materialPatterns = ["lines", "dashes", "dots", "cross"];
const materialAngles = [-30, 45, 0, 60];
const facePatterns = ["lines", "dashes", "dashdot"];
const faceAngles = [-30, 60, -60];
const materialLabel = (m) => m[0].toUpperCase() + m.slice(1);

export function penGroups(mapping) {
  if (mapping === "uniform") return [];
  if (mapping === "material")
    return penMaterials.map((m, i) => ({ key: m, label: materialLabel(m), pattern: materialPatterns[i], angle: materialAngles[i] }));
  if (mapping === "face") return penFaces.map((label, i) => ({ key: "face" + i, label, pattern: facePatterns[i], angle: faceAngles[i] }));
  return penMaterials.flatMap((m, i) =>
    penFaces.map((f, j) => ({ key: m + j, label: materialLabel(m) + " · " + f, pattern: materialPatterns[i], angle: faceAngles[j] }))
  );
}
export function penTable(drawing) {
  const groups = penGroups(drawing.mapping);
  return Array.from({ length: 12 }, (_, i) => {
    const g = groups[drawing.mapping === "material" ? Math.floor(i / 3) : drawing.mapping === "face" ? i % 3 : i];
    const rule = g ? drawing.rules?.[g.key] ?? g : drawing;
    const rad = (rule.angle * Math.PI) / 180;
    return { pattern: rule.pattern, cos: Math.cos(rad), sin: Math.sin(rad) };
  });
}
function shuffled(values) {
  const pool = [...values];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}
export function shuffleHatches(drawing) {
  const groups = penGroups(drawing.mapping);
  const marks = shuffled(["lines", "dots", "dashes", "dashdot", "cross"]);
  const angles = shuffled([-75, -45, -15, 15, 45, 75]);
  const rules = { ...drawing.rules };
  for (const [i, g] of groups.entries()) {
    const material = Math.floor(i / 3),
      face = i % 3;
    rules[g.key] =
      drawing.mapping === "combined"
        ? { pattern: marks[material], angle: angles[(face + material) % angles.length] }
        : { pattern: marks[i], angle: angles[i] };
  }
  return rules;
}
const clamp = (v) => Math.max(0, Math.min(1, v));
const mod = (x, period) => x - period * Math.floor(x / period);
const stripe = (x, period, weight) => clamp(0.5 + weight / 2 - Math.abs(mod(x + period / 2, period) - period / 2));
export function hatchMark(pattern, across, along, spacing, weight) {
  const stroke = stripe(across, spacing, weight);
  if (pattern === "cross") return Math.max(stroke, stripe(along, spacing, weight));
  if (pattern === "dots") return stroke * stripe(along, Math.max(3, spacing * 0.6), weight);
  const dash = mod(along, 2 * spacing);
  if (pattern === "dashes") return stroke * clamp(spacing + 0.5 - dash);
  if (pattern === "dashdot") return stroke * Math.max(clamp(spacing * 0.85 + 0.5 - dash), clamp(0.5 + weight / 2 - Math.abs(dash - 1.45 * spacing)));
  return stroke;
}
