// Layouts are normalized to ten world units along their longest edge.
export const gridExtent = 15;
export const gridLift = 0.002;
export const majorInterval = 5;
export const gridHalfWidths = [0.022, 0.045];
export const gridColors = [
  [0.046, 0.095, 0.14],
  [0.32, 0.64, 0.67],
];
export const defaultGrid = { studio: true, ocean: false, cube: false, none: false };

export function readGrid(value, base = defaultGrid) {
  // Older scenes stored the studio floor switch even while showing an ocean or cube.
  if (typeof value === "boolean") return { ...defaultGrid, studio: value };
  const defaults = typeof base === "boolean" ? { ...defaultGrid, studio: base } : base;
  return Object.fromEntries(Object.keys(defaultGrid).map((name) => [name, typeof value?.[name] === "boolean" ? value[name] : defaults[name]]));
}

export function gridBand(x, z) {
  if (Math.max(Math.abs(x), Math.abs(z)) > gridExtent) return 0;
  const dist = (v, step) => Math.abs(v - Math.round(v / step) * step);
  if (Math.min(dist(x, majorInterval), dist(z, majorInterval)) <= gridHalfWidths[1]) return 2;
  return Math.min(dist(x, 1), dist(z, 1)) <= gridHalfWidths[0] ? 1 : 0;
}

export const gridGLSL = `
const float gridLift = ${gridLift};
int gridBand(vec2 p) {
  if(max(abs(p.x),abs(p.y))>${gridExtent}.0)return 0;
  vec2 major=abs(p-round(p/${majorInterval}.0)*${majorInterval}.0);
  if(min(major.x,major.y)<=${gridHalfWidths[1]})return 2;
  vec2 minor=abs(p-round(p));
  return min(minor.x,minor.y)<=${gridHalfWidths[0]}?1:0;
}
vec3 gridColor(int band){return band==2?vec3(${gridColors[1]}):vec3(${gridColors[0]});}
`;
