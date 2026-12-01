import { defaultDrawing, rgbBytes } from "./drawing.js";
import { effectSettings } from "./view-effects.js";
import { defaultHeatmap, heatmapBytes } from "./heatmap.js";
// A small bilateral filter in display space. Color distance suppresses mixing
// across mask edges. Spatial weights [1, 2, 1] favor the center of each pixel.
const rangeWeight = Float32Array.from({ length: 3 * 255 ** 2 + 1 }, (_, squared) => Math.exp(-squared / (2 * 32 ** 2)));

export function denoiseFrame(raw, width, height) {
  const out = new Uint8ClampedArray(raw.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      let red = 0,
        green = 0,
        blue = 0,
        total = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const j = 4 * (yy * width + xx);
          const delta = (raw[j] - raw[i]) ** 2 + (raw[j + 1] - raw[i + 1]) ** 2 + (raw[j + 2] - raw[i + 2]) ** 2;
          const weight = rangeWeight[delta] * (xx === x ? 2 : 1) * (yy === y ? 2 : 1);
          total += weight;
          red += weight * raw[j];
          green += weight * raw[j + 1];
          blue += weight * raw[j + 2];
        }
      }
      out[i] = red / total;
      out[i + 1] = green / total;
      out[i + 2] = blue / total;
      out[i + 3] = raw[i + 3];
    }
  }
  return out;
}

const copperShadows = [19, 25, 61],
  copperLights = [255, 189, 117];
export function styleFrame(raw, width, height, effect, heights, tile, heatmap = defaultHeatmap, drawing = defaultDrawing) {
  const { color, relief, technical, ink } = effectSettings(effect);
  const customPaper = drawing.paper !== "default" && !!heights;
  if (color === "off" && !ink && !customPaper) return raw;
  const ramp = color === "topography" ? heatmapBytes(heatmap) : null;
  const first = rgbBytes(drawing.first),
    second = rgbBytes(drawing.second);
  const fullW = tile?.fullWidth ?? width,
    fullH = tile?.fullHeight ?? height;
  const shaped = relief || technical;
  const out = new Uint8ClampedArray(raw.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * width + x,
        i = p * 4;
      if (customPaper && !heights[p]) {
        const v = (y + (tile?.y ?? 0) + 0.5) / fullH;
        let t = 0;
        if (drawing.paper === "fade") t = v;
        if (drawing.paper === "radial") {
          const u = (x + (tile?.x ?? 0) + 0.5) / fullW;
          t = Math.min(1, (2 * Math.hypot((u - 0.5) * fullW, (v - 0.5) * fullH)) / Math.min(fullW, fullH));
        }
        for (let k = 0; k < 3; k++) out[i + k] = first[k] + t * (second[k] - first[k]);
        out[i + 3] = raw[i + 3];
        continue;
      }
      const l = x ? p - 1 : p,
        r = x + 1 < width ? p + 1 : p,
        u = y ? p - width : p,
        d = y + 1 < height ? p + width : p;
      const light = (0.2126 * raw[i] + 0.7152 * raw[i + 1] + 0.0722 * raw[i + 2]) / 255;
      let edge = 0;
      if (ink || color === "blueprint") {
        let grad = 0;
        for (let k = 0; k < 3; k++) grad = Math.max(grad, Math.abs(raw[r * 4 + k] - raw[l * 4 + k]), Math.abs(raw[d * 4 + k] - raw[u * 4 + k]));
        const t = Math.max(0, Math.min(1, (grad / 255 - 0.045) / 0.335));
        edge = t * t * (3 - 2 * t);
      }
      if (color === "duotone") {
        const v = light * light * (3 - 2 * light);
        for (let k = 0; k < 3; k++) out[i + k] = copperShadows[k] + (copperLights[k] - copperShadows[k]) * v;
      } else if (color === "off") {
        for (let k = 0; k < 3; k++) out[i + k] = raw[i + k];
      } else {
        const h = heights?.[p] || 0;
        const boundary = heights ? Math.min(1, Math.max(Math.abs(heights[r] - heights[l]), Math.abs(heights[d] - heights[u])) / 12) : 0;
        if (ink) edge = Math.max(edge, boundary);
        if (color === "blueprint") {
          const neighbor = heights ? Math.min(heights[l], heights[u]) : 0;
          const contour = Math.min(1, Math.max(0, ((h - neighbor) * 6.5) / 255)) * (neighbor === 0 ? 0.95 : 0.72);
          const line = heights ? Math.max(edge * (h ? 0.34 : 0.26), contour) : edge;
          const paper = (x + (tile?.x ?? 0)) % 20 === 0 || (y + (tile?.y ?? 0)) % 20 === 0 ? 7 : 0;
          const fill = (h / 255) * 34 + paper + 18 * light;
          out[i] = (7 + 0.3 * fill) * (1 - line) + 156 * line;
          out[i + 1] = (27 + 0.75 * fill) * (1 - line) + 235 * line;
          out[i + 2] = (58 + fill) * (1 - line) + 255 * line;
        } else {
          const shade = (shaped ? 0.3 + 0.7 * light : 0.88 + 0.12 * light) * (1 - 0.18 * boundary);
          for (let k = 0; k < 3; k++) out[i + k] = h ? ramp[4 * h + k] * shade : 15 + k * 6 + 26 * light;
        }
      }
      if (ink) for (let k = 0; k < 3; k++) out[i + k] *= 1 - 0.85 * edge;
      out[i + 3] = raw[i + 3];
    }
  return out;
}
