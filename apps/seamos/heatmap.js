// A sequential ramp with a prescribed relative luminance at each height.
// All RGB mixing here is in linear light. Renderers and the legend share the bytes.
export const heatmaps = {
  terrain: { name: "Terrain", colors: ["#15516d", "#338d83", "#98b374", "#d6a067", "#f3dfb7"] },
  ember: { name: "Ember", colors: ["#302045", "#8d2452", "#d75635", "#f5a433", "#fff2ac"] },
  lagoon: { name: "Lagoon", colors: ["#22235c", "#195483", "#117e92", "#59bbaf", "#e3f5c4"] },
  orchid: { name: "Orchid", colors: ["#302056", "#633c93", "#aa63b3", "#da99bd", "#ffe9d1"] },
  graphite: { name: "Graphite", colors: ["#232c34", "#a2a8a7", "#eeeae1"] },
};
export const defaultHeatmap = "terrain";
export function readHeatmap(id) {
  return typeof id === "string" && (Object.hasOwn(heatmaps, id) || /^random-[0-9a-f]{8}$/.test(id)) ? id : defaultHeatmap;
}
export function randomHeatmap(previous) {
  let seed = Math.floor(Math.random() * 0x100000000) >>> 0;
  if (previous === "random-" + seed.toString(16).padStart(8, "0")) seed = (seed + 1) >>> 0;
  return "random-" + seed.toString(16).padStart(8, "0");
}
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toByte = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function randomStops(id) {
  let state = parseInt(id.slice(7), 16);
  function rand() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const hue = rand(),
    swing = (rand() < 0.5 ? -1 : 1) * (0.14 + 0.48 * rand()),
    bend = (rand() - 0.5) * 0.16,
    saturation = 0.65 + 0.3 * rand();
  return Array.from({ length: 7 }, (_, i) => {
    const t = i / 6,
      h = (hue + swing * t + bend * Math.sin(t * Math.PI) + 2) % 1;
    return [0, 4, 2].map((offset) => {
      const k = (h * 6 + offset) % 6;
      return toLinear(1 - saturation * Math.max(0, Math.min(1, k, 4 - k)));
    });
  });
}
let lastId, lastRamp;
export function heatmapBytes(id) {
  id = readHeatmap(id);
  if (id === lastId) return lastRamp;
  const stops = heatmaps[id]?.colors.map((hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255))) ?? randomStops(id);
  const bytes = new Uint8Array(256 * 4);
  let previous = -1;
  for (let h = 1; h <= 255; h++) {
    const t = (h - 1) / 254,
      f = t * (stops.length - 1),
      a = stops[Math.floor(f)],
      b = stops[Math.ceil(f)];
    const rgb = a.map((v, k) => v + (b[k] - v) * (f % 1));
    const y = luminance(rgb),
      target = toLinear(0.24 + 0.66 * t);
    const color = rgb.map((v) => toByte(y > target ? (v * target) / y : v + ((1 - v) * (target - y)) / (1 - y)));
    // Quantization can otherwise reverse neighboring heights on saturated ramps.
    const quantized = () => luminance(color.map((v) => toLinear(v / 255)));
    while (quantized() <= previous) {
      const k = color[1] < 255 ? 1 : color[0] < 255 ? 0 : 2;
      color[k]++;
    }
    previous = quantized();
    bytes.set([...color, 255], 4 * h);
  }
  bytes.set(bytes.subarray(4, 8), 0);
  lastId = id;
  lastRamp = bytes;
  return bytes;
}
