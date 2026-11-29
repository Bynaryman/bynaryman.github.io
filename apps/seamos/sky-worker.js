import { nightCatalog } from "./night-sky.js";
import { sampleSky } from "./bryce.js";

// Sample a seeded atmosphere on the sphere. Projecting the clouds onto two
// horizontal decks makes their scale diminish towards the ocean horizon.
const clamp = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
function hash(x, y, seed) {
  let n = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ seed;
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, seed) {
  const i = Math.floor(x),
    j = Math.floor(y);
  let a = x - i,
    b = y - j;
  a *= a * (3 - 2 * a);
  b *= b * (3 - 2 * b);
  return lerp(lerp(hash(i, j, seed), hash(i + 1, j, seed), a), lerp(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), a), b);
}
function cloud(x, z, s) {
  return 0.53 * noise(x, z, s) + 0.27 * noise(2 * x + 3, 2 * z - 5, s) + 0.14 * noise(4.2 * x, 4.2 * z, s) + 0.06 * noise(9 * x, 9 * z, s);
}
export function paintSky(lab, width = 1024, height = 512) {
  const data = new Uint8ClampedArray(width * height * 4);
  const yaw = (0.179 - 0.5) * 2 * Math.PI,
    elev = (lab.elevation * Math.PI) / 180,
    seed = lab.seed;
  const night = lab.night,
    warm = Math.exp(-lab.elevation / 15);
  const sunX = Math.cos(yaw) * Math.cos(elev),
    sunY = Math.sin(elev),
    sunZ = Math.sin(yaw) * Math.cos(elev);
  const xs = [],
    zs = [];
  for (let x = 0; x < width; x++) {
    const a = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
    xs.push(Math.cos(a));
    zs.push(Math.sin(a));
  }
  for (let y = 0; y < height; y++) {
    const lat = (0.5 - (y + 0.5) / height) * Math.PI,
      dy = Math.sin(lat),
      h = Math.max(0, dy),
      radius = Math.cos(lat);
    const horizon = Math.exp(-h * (4.6 - 3 * lab.haze)),
      depth = 1 / (0.055 + h);
    for (let x = 0; x < width; x++) {
      const dx = xs[x] * radius,
        dz = zs[x] * radius,
        dot = Math.min(1, dx * sunX + dy * sunY + dz * sunZ);
      const glow = Math.exp(-(1 - dot) * 8) * warm,
        disc = Math.exp(-(1 - dot) * 13000);
      let r = lerp(51 - 20 * h, 191 + 55 * warm, horizon) + 65 * glow;
      let g = lerp(115 - 45 * h, 211 - 69 * warm, horizon) + 22 * glow;
      let b = lerp(182 - 32 * h, 219 - 117 * warm, horizon);
      r = lerp(r, 8 + 37 * horizon, night);
      g = lerp(g, 13 + 39 * horizon, night);
      b = lerp(b, 34 + 45 * horizon, night);
      let transmission = 0;
      if (dy > 0) {
        const lamp = (1 - night) * (75 * Math.exp(-(1 - dot) * 150) + 160 * disc) + (lab.moon ? night * 13 * Math.exp(-(1 - dot) * 380) : 0);
        r += lamp;
        g += lamp;
        b += lamp * (0.74 + night * 0.26);
        const px = dx * depth,
          pz = dz * depth;
        const veil = lab.high
          ? clamp((cloud(px * 1.1 + pz * 2.7, pz * 0.66 + 0.65 * Math.sin(px * 0.9), seed + 91) - 0.73 + lab.high * 0.53) * 2.6) * lab.high
          : 0;
        const density = lab.low ? cloud(px * 1.8, pz * 1.8, seed) : 0;
        const bank = clamp((density - 0.79 + lab.low * 0.55) * 6) * clamp(h * 15);
        transmission = (1 - veil * 0.66) * (1 - bank) * (1 - lab.haze * horizon * 0.55);
        const shade = bank ? clamp((density - cloud(px * 1.8 - 0.16, pz * 1.8 + 0.11, seed)) * 4 + 0.52) : 0;
        const cr = lerp(168 + 83 * shade + 18 * warm, 22 + 39 * shade, night);
        const cg = lerp(172 + 78 * shade - 35 * warm, 29 + 40 * shade, night);
        const cb = lerp(188 + 61 * shade - 57 * warm, 49 + 43 * shade, night);
        r = lerp(lerp(r, lerp(246, 83, night), veil * 0.66), cr, bank);
        g = lerp(lerp(g, lerp(237, 92, night), veil * 0.66), cg, bank);
        b = lerp(lerp(b, lerp(226, 111, night), veil * 0.66), cb, bank);
      }
      const i = 4 * (y * width + x);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255 * transmission;
    }
  }
  return data;
}
// Three.js prefilters an equirectangular texture for reflections on the chip.
// The directly visible sky and the ocean use the angular catalog at output resolution.
function reflectionPanorama(sky) {
  const width = 768,
    height = width / 2;
  const data = new Uint8ClampedArray(4 * width * height);
  const pixel = Math.PI / height;
  const direction = { x: 0, y: 0, z: 0 };
  for (let y = 0; y < height; y++) {
    const lat = (0.5 - (y + 0.5) / height) * Math.PI;
    direction.y = Math.sin(lat);
    const c = Math.cos(lat);
    for (let x = 0; x < width; x++) {
      const lon = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      direction.x = c * Math.cos(lon);
      direction.z = c * Math.sin(lon);
      const color = sampleSky(sky, direction, 0, pixel),
        i = 4 * (y * width + x);
      for (let k = 0; k < 3; k++) {
        const v = color[k];
        data[i + k] = 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
      }
      data[i + 3] = 255;
    }
  }
  return new ImageData(data, width, height);
}

if (typeof self !== "undefined" && typeof document === "undefined")
  self.onmessage = ({ data: { lab, moon } }) => {
    const width = 1536,
      height = width / 2,
      pixels = paintSky(lab, width, height);
    const night = nightCatalog(lab, moon);
    const sky = { pixels, width, height, night };
    const lighting = night ? reflectionPanorama(sky) : null;
    const transfer = [pixels.buffer];
    if (night) transfer.push(night.data.buffer, lighting.data.buffer);
    self.postMessage({ ...sky, lighting }, transfer);
  };
