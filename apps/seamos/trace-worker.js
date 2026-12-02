import { placedHatch } from "./pen-polygons.js";
import { writeHatchSurface } from "./hatch-surface.js";
import { penMaterials } from "./pen-hatches.js";
import { shapeEffect } from "./view-effects.js";
import { drawShape } from "./shape-effects.js";
import { sampleSurface, surfaceSize, defaultSurface, surfaceDefinition } from "./ground-surfaces.js";
import { gridBand, gridLift } from "./ground-grid.js";
import { cubeFinishes, frameBars, caustic } from "./enclosure.js";
import { boxHit, silicaIOR } from "./cutaway.js";
import { coated, metalSurface, heightByte, defaultFinish } from "./surface-effects.js";
// Whitted-style rays with jittered camera / area light samples. Layer transforms
// live outside each BVH so material, visibility and spacing edits reuse the trees.
import { Color, DoubleSide, Ray, Vector3 } from "./lib/intersections.js";
import { GpuTracer } from "./gpu-tracer.js";
import { layerTree } from "./placement-tree.js";
import { denoiseFrame, styleFrame } from "./postprocess.js";
import { sampleSky, waterLevel, waterNormal } from "./bryce.js";
let panorama,
  colors = [];
let frame, display, displayTimer;
let gpu,
  gpuFailure,
  renderQueue = Promise.resolve();
let trees = [],
  current = 0;
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const testRay = new Ray(),
  sun = new Vector3(-0.45, 0.83, 0.34).normalize();
const epsilon = 0.000015;
const maxBounces = 4;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function hitHatch(tree, hit) {
  const mesh = hit.part === undefined ? tree : tree.trees[hit.part];
  const code = mesh.geometry.attributes.hatchInfo?.array[hit.face.a] ?? 0;
  if (hit.part === undefined) return code;
  const tr = tree.parts[hit.part].placements,
    at = 8 * hit.instance;
  return placedHatch(code, hit.instance, Math.hypot(tr[at], tr[at + 1]));
}
function nearest(origin, dir, scene, shadow = false, distanceLimit = Infinity) {
  const { layers, section } = scene;
  let near = epsilon,
    far = distanceLimit,
    cutT = -1;
  const axis = section?.axis === 0 ? "x" : "z";
  if (section) {
    const offset = section.cutAt - origin[axis],
      d = dir[axis];
    if (Math.abs(d) < 1e-15) {
      if (offset < 0) far = 0;
    } else {
      cutT = offset / d;
      if (d < 0) near = Math.max(near, cutT);
      else far = Math.min(far, cutT);
    }
  }
  let best = far,
    result = null;
  for (let i = 0; i < trees.length; i++) {
    const layer = layers[i];
    if (!layer.visible || (shadow && layer.style.type === "glass")) continue;
    if (cutT > epsilon && cutT <= best + epsilon) {
      const h = (origin.y + cutT * dir.y - layer.y) / layer.thickness;
      if (h >= 0 && h <= 1) {
        testRay.origin.set(origin.x + cutT * dir.x, 2, origin.z + cutT * dir.z);
        testRay.direction.set(0, -1, 0);
        const cap = trees[i].raycastFirst(testRay, DoubleSide, epsilon, Infinity);
        if (cap && 2 - cap.distance >= h) {
          if (shadow) return true;
          const normal = new Vector3();
          normal[axis] = 1;
          best = cutT;
          result = {
            layer,
            part: cap.part,
            vertex: cap.instance ?? cap.face.a,
            normal,
            distance: cutT,
            hatch: scene.shapeOnly ? hitHatch(trees[i], cap) : 0,
          };
        }
      }
    }
    if (best <= near) continue;
    const t0 = (layer.y - origin.y) / dir.y,
      t1 = (layer.y + layer.thickness - origin.y) / dir.y;
    if (Math.max(t0, t1) < near || Math.min(t0, t1) > best) continue;
    testRay.origin.set(origin.x, (origin.y - layer.y) / layer.thickness, origin.z);
    testRay.direction.set(dir.x, dir.y / layer.thickness, dir.z);
    const scale = testRay.direction.length();
    testRay.direction.multiplyScalar(1 / scale);
    const hit = trees[i].raycastFirst(testRay, DoubleSide, near * scale, best * scale);
    if (hit) {
      if (shadow) return true;
      best = hit.distance / scale;
      const normal = hit.face.normal.clone();
      normal.y /= layer.thickness;
      result = {
        layer,
        part: hit.part,
        vertex: hit.instance ?? hit.face.a,
        normal: normal.normalize(),
        distance: best,
        hatch: scene.shapeOnly ? hitHatch(trees[i], hit) : 0,
      };
    }
  }
  if (!result) best = Infinity;
  if (!shadow && section?.oxide) {
    const shell = boxHit(origin, dir, section.lo, section.hi, epsilon);
    if (shell && shell.distance + epsilon < best) {
      best = shell.distance;
      const normal = new Vector3();
      normal[shell.axis] = shell.sign;
      result = { normal, distance: best, oxide: true };
    }
  }
  if (!shadow && scene.cube) {
    for (const [lo, hi] of scene.cube.boxes) {
      const hit = boxHit(origin, dir, lo, hi, epsilon);
      if (hit && hit.distance < best) {
        best = hit.distance;
        const normal = new Vector3();
        normal[hit.axis] = hit.sign;
        result = { cube: true, normal, distance: best };
      }
    }
  }
  if (!shadow && scene.grid && dir.y < 0) {
    const t = (waterLevel + gridLift - origin.y) / dir.y;
    if (t > epsilon && t < best) {
      const x = origin.x + t * dir.x,
        z = origin.z + t * dir.z;
      if (scene.boardMask && Math.abs(x) <= surfaceSize[0] / 2 && Math.abs(z) <= surfaceSize[1] / 2) return { board: true, distance: t };
      const band = scene.boardMask ? 0 : gridBand(x, z);
      if (band) return { gridBand: band, distance: t };
    }
  }
  if (!shadow && scene.floor !== false && dir.y < 0) {
    const distance = (waterLevel - origin.y) / dir.y;
    if (distance > epsilon && distance < best) return { normal: new Vector3(0, 1, 0), distance };
  }
  return result;
}
function studio(d, scene) {
  const upper = 0.16 + 0.3 * Math.max(d.y, 0);
  const height = Math.max(0.01, d.y);
  const a = (scene.studioCos * d.x - scene.studioSin * d.z) / height,
    b = (scene.studioSin * d.x + scene.studioCos * d.z) / height;
  const panel = (x, z, w, h) => Math.max(0, 1 - Math.max(Math.abs(a - x) / w, Math.abs(b - z) / h));
  const warm = d.y > 0 ? 4.8 * Math.min(1, 5 * panel(-1.0, 0.85, 0.72, 1.0)) : 0;
  const cool = d.y > 0 ? 3.4 * Math.min(1, 6 * panel(1.4, -0.4, 0.28, 1.1)) : 0;
  return [upper + warm + 0.78 * cool, upper * 1.05 + 0.92 * warm + 0.9 * cool, upper * 1.13 + 0.82 * warm + cool];
}
function trace(origin, dir, scene, depth, heights, pixel) {
  const hit = nearest(origin, dir, scene);
  if (!hit) return scene.ocean ? sampleSky(panorama, dir, scene.skyTurn, scene.skyPixel) : studio(dir, scene);
  if (hit.gridBand) return hit.gridBand === 2 ? scene.groundInk : scene.groundBase;
  const point = origin.clone().addScaledVector(dir, hit.distance);
  if (hit.board) {
    const c = sampleSurface(scene.boardMask, point.x, point.z, scene.groundBase, scene.groundInk);
    point.y += epsilon * 3;
    const shade = nearest(point, scene.light, scene, true) ? 0.65 : 1;
    return c.map((v) => v * shade);
  }
  if (heights && hit.layer) heights[pixel] = heightByte(point.y, scene.range || [0, 1]);
  const limit = (scene.samples >= 256 ? 10 : maxBounces) + (scene.section?.oxide ? 2 : 0) + (scene.cube ? 2 : 0);
  if (hit.cube && scene.cube.finish === "wire") {
    const shade = 0.55 + 0.7 * Math.abs(hit.normal.dot(scene.light));
    return scene.cube.rgb.map((c) => c * shade);
  }
  if (hit.oxide || hit.cube) {
    const ior = hit.cube ? scene.cube.ior : silicaIOR / (scene.cube?.ior ?? 1);
    const entering = dir.dot(hit.normal) < 0,
      n = hit.normal.clone().multiplyScalar(entering ? 1 : -1);
    const cos = clamp(-dir.dot(n), 0, 1),
      eta = entering ? 1 / ior : ior;
    const k = 1 - eta * eta * (1 - cos * cos),
      f0 = ((ior - 1) / (ior + 1)) ** 2;
    const pass = k >= 0 && Math.random() > f0 + (1 - f0) * (1 - cos) ** 5;
    const next = pass
      ? dir
          .clone()
          .multiplyScalar(eta)
          .addScaledVector(n, eta * cos - Math.sqrt(k))
      : dir.clone().reflect(n);
    if (depth >= limit) return scene.ocean ? sampleSky(panorama, next, scene.skyTurn, scene.skyPixel) : studio(next, scene);
    const rgb = trace(point.addScaledVector(n, (pass ? -4 : 4) * epsilon), next, scene, depth + 1, pass ? heights : null, pixel);
    return pass && hit.cube ? rgb.map((v, i) => v * (1 - scene.cube.dye * (1 - scene.cube.rgb[i]))) : rgb;
  }
  if (scene.ocean && !hit.layer) {
    const normal = waterNormal(point.x, point.z, hit.distance, new Vector3(), scene.water.bands, scene.waveTime);
    const reflected = dir.clone().reflect(normal);
    reflected.y = Math.max(0.0001, reflected.y);
    reflected.normalize();
    const reflection =
      depth < limit
        ? trace(point.clone().addScaledVector(hit.normal, epsilon * 4), reflected, scene, depth + 1)
        : sampleSky(panorama, reflected, scene.skyTurn, scene.skyPixel);
    const fresnel = 0.17 + 0.83 * (1 - clamp(-dir.dot(normal), 0, 1)) ** 5;
    const haze = 1 - Math.exp(-hit.distance * 0.00085);
    const horizon = sampleSky(panorama, new Vector3(dir.x, 0.0001, dir.z).normalize(), scene.skyTurn, scene.skyPixel);
    return scene.water.color.map((base, i) => (base * (1 - fresnel) + reflection[i] * fresnel) * (1 - haze) + horizon[i] * haze);
  }
  const n = hit.normal.clone();
  const entering = n.dot(dir) < 0;
  if (!entering) n.negate();
  const start = point.clone().addScaledVector(n, epsilon * 3);
  const light = scene.light.clone();
  const spread = scene.ocean ? 0.035 : 0.34;
  light.x += (Math.random() - 0.5) * spread;
  light.z += (Math.random() - 0.5) * spread;
  light.normalize();
  const visibility = nearest(start, light, scene, true) ? 0.09 : 1;
  let ambient = 1;
  if (scene.samples >= 256 && hit.layer?.style.type !== "glass") {
    const phi = 2 * Math.PI * Math.random(),
      r = Math.sqrt(Math.random());
    const tangent = (Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).cross(n).normalize();
    const hemi = n
      .clone()
      .multiplyScalar(Math.sqrt(1 - r * r))
      .addScaledVector(tangent, r * Math.cos(phi))
      .addScaledVector(n.clone().cross(tangent), r * Math.sin(phi));
    const radius = hit.layer ? clamp(3 * hit.layer.thickness, 0.0012, 0.65) : 0.36;
    if (nearest(start, hemi, scene, true, radius)) ambient = 0.28;
  }
  if (!hit.layer) {
    const light = 0.32 * (0.6 * ambient + 0.4 * visibility);
    return [light * 0.76, light * 0.91, light * 1.12];
  }
  const { style: s } = hit.layer,
    bytes = hit.part === undefined ? hit.layer.colors : hit.layer.colors?.[hit.part],
    offset = hit.vertex * 3,
    base = bytes ? new Color(bytes[offset] / 255, bytes[offset + 1] / 255, bytes[offset + 2] / 255) : hit.layer.tint,
    metal = metalSurface(s.type) ? s.metalness : 0;
  const cos = clamp(-dir.dot(n), 0, 1);
  let c = base;
  if (coated(s.type, scene.finish?.allMetals)) {
    const a = 1 - cos;
    const tint = scene.filmFace.clone().lerp(scene.filmRim, a * a * (3 - 2 * a));
    c = base.clone().lerp(tint, 0.82);
  }
  if (scene.cube?.finish === "water") {
    const v = caustic(point.x, point.y, point.z) * scene.cube.caustics;
    c = c.clone();
    c.r += 0.4 * v;
    c.g += 0.75 * v;
    c.b += 0.8 * v;
  }
  const glass = s.type === "glass";
  const direct = Math.max(0, n.dot(light)) * visibility * 1.1;
  const diffuse = 0.26 * ambient + direct;
  const local = scene.ocean
    ? [c.r * (0.26 * ambient + direct * scene.tint.r), c.g * (0.26 * ambient + direct * scene.tint.g), c.b * (0.26 * ambient + direct * scene.tint.b)]
    : [c.r * diffuse, c.g * diffuse * 0.96, c.b * diffuse * 0.89];
  if (!glass && metal < 0.005) return local;
  let surrounding = scene.cube?.ior ?? 1;
  if (scene.section?.oxide) {
    const adjacent = point.clone().addScaledVector(hit.normal, 8 * epsilon);
    if (["x", "y", "z"].every((k, i) => adjacent[k] > scene.section.lo[i] && adjacent[k] < scene.section.hi[i])) surrounding = silicaIOR;
  }
  const relative = s.ior / surrounding;
  const f0 = ((1 - relative) / (1 + relative)) ** 2;
  const fresnel = f0 + (1 - f0) * (1 - cos) ** 5;
  const next = dir.clone();
  let transmit = false;
  if (glass) {
    const eta = entering ? 1 / relative : relative;
    const k = 1 - eta * eta * (1 - cos * cos);
    transmit = k >= 0 && Math.random() > fresnel;
    if (transmit) next.multiplyScalar(eta).addScaledVector(n, eta * cos - Math.sqrt(k));
  }
  if (!transmit) next.reflect(n);
  const jitter = Math.max(0.001, s.roughness * s.roughness) * 0.56;
  next.x += (Math.random() - 0.5) * jitter;
  next.y += (Math.random() - 0.5) * jitter;
  next.z += (Math.random() - 0.5) * jitter;
  next.normalize();
  const secondary =
    depth < limit
      ? trace(point.clone().addScaledVector(n, (transmit ? -1 : 1) * epsilon * 4), next, scene, depth + 1)
      : scene.ocean
        ? sampleSky(panorama, next, scene.skyTurn, scene.skyPixel)
        : studio(next, scene);
  const color = [c.r, c.g, c.b];
  if (glass) return secondary.map((x, i) => x * (transmit ? 0.68 + 0.32 * color[i] : 1));
  return secondary.map((x, i) => local[i] * (1 - metal * 0.85) + x * (metal * (0.12 + 0.88 * color[i]) + fresnel * (1 - metal)));
}
function channel(value) {
  const v = Math.max(0, value),
    linear = clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1);
  return 255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055);
}
function present() {
  clearTimeout(displayTimer);
  if (!frame) return;
  const { revision, width, height, sample, samples } = frame;
  const base = frame.shape
    ? drawShape(frame.shape, width, height, display.effect, frame.tile, display.drawing, frame.surfaces, frame.detail)
    : displayMaterial();
  const pixels = styleFrame(base, width, height, display.effect, frame.heights, frame.tile, display.heatmap, display.drawing);
  if (!frame.tile && sample === samples && cacheRevision !== undefined) completed.set(!!frame.shape, frame);
  postMessage({ revision, width, height, pixels, heights: frame.heights, sample, samples, displayRevision: display.displayRevision }, [
    pixels.buffer,
  ]);
}
function displayMaterial() {
  const { width, height, linear, sample, samples } = frame;
  const gain = display.exposure / Math.max(1, sample);
  const raw = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; i < linear.length; i += 3, j += 4) {
    raw[j] = channel(linear[i] * gain);
    raw[j + 1] = channel(linear[i + 1] * gain);
    raw[j + 2] = channel(linear[i + 2] * gain);
    raw[j + 3] = 255;
  }
  return display.denoise && sample === samples ? denoiseFrame(raw, width, height) : raw;
}

// Center rays produce a deterministic first-surface buffer for both shape styles.
async function renderShape(scene) {
  const { width, height, tile, revision, matrix: m } = scene,
    focus = scene.focusDistance ?? 20;
  const shape = new Uint8ClampedArray(4 * width * height),
    surfaces = new Uint8Array(shape.length),
    detail = new Uint8Array(shape.length),
    heights = new Uint8Array(width * height);
  const origin = new Vector3(m[12], m[13], m[14]),
    dir = new Vector3();
  const scale = Math.tan((scene.fov * Math.PI) / 360);
  for (let y = 0; y < height; y++) {
    if (y % 6 === 0) {
      await pause();
      if (current !== revision) return;
    }
    for (let x = 0; x < width; x++) {
      const u = ((2 * (x + (tile?.x ?? 0) + 0.5)) / (tile?.fullWidth ?? width) - 1) * scene.aspect * scale;
      const v = (1 - (2 * (y + (tile?.y ?? 0) + 0.5)) / (tile?.fullHeight ?? height)) * scale;
      dir.set(m[0] * u + m[4] * v - m[8], m[1] * u + m[5] * v - m[9], m[2] * u + m[6] * v - m[10]).normalize();
      const hit = nearest(origin, dir, scene);
      if (!hit) continue;
      const { normal: n, distance } = hit,
        pixel = y * width + x,
        i = pixel * 4;
      writeHatchSurface(
        surfaces,
        i,
        hit.layer.penMaterial,
        n,
        origin.x + distance * dir.x,
        origin.y + distance * dir.y - hit.layer.y,
        origin.z + distance * dir.z,
        detail,
        hit.hatch
      );
      if (n.dot(dir) > 0) n.negate();
      const depth = -distance * (dir.x * m[8] + dir.y * m[9] + dir.z * m[10]);
      shape[i] = heights[pixel] = heightByte(origin.y + distance * dir.y, scene.range);
      shape[i + 1] = 255 * (0.5 + 0.5 * (n.x * m[0] + n.y * m[1] + n.z * m[2]));
      shape[i + 2] = 255 * (0.5 + 0.5 * (n.x * m[4] + n.y * m[5] + n.z * m[6]));
      shape[i + 3] = (255 * focus) / (focus + depth);
    }
  }
  frame = { tile, revision, width, height, shape, surfaces, detail, heights, sample: 1, samples: 1, backend: scene.backend };
  present();
}
async function render(scene) {
  const revision = scene.revision,
    m = scene.matrix;
  const angle = 2 * Math.PI * (scene.skyTurn ?? 0);
  scene.studioCos = Math.cos(angle);
  scene.studioSin = Math.sin(angle);
  const lightDirection = scene.motionSunDirection ?? (scene.ocean ? scene.sunDirection : null);
  scene.light = lightDirection ? new Vector3(...lightDirection).normalize() : sun;
  if (scene.cube) {
    const c = scene.cube;
    c.boxes = c.finish === "wire" ? frameBars(c.lo, c.hi) : [[c.lo, c.hi]];
    c.ior = cubeFinishes[c.finish].ior;
    c.dye = c.finish === "epoxy" ? 0.48 : 0.15;
    c.rgb = new Color(c.tint).toArray();
  }
  scene.tint = new Color(scene.sunlight);
  scene.filmFace = new Color(scene.finish?.face || defaultFinish.face);
  scene.filmRim = new Color(scene.finish?.rim || defaultFinish.rim);
  for (const [i, layer] of scene.layers.entries()) {
    layer.tint = new Color(layer.style.color);
    layer.colors = colors[i];
  }
  const origin = new Vector3(m[12], m[13], m[14]),
    direction = new Vector3();
  const tan = Math.tan((scene.fov * Math.PI) / 360),
    samples = scene.samples;
  let accum, heights;
  for (let sample = scene.tile ? 1 : 0; sample <= samples; sample++) {
    const scale = sample === 0 ? Math.min(1, 240 / scene.width) : 1;
    const width = Math.max(1, Math.round(scene.width * scale)),
      height = Math.max(1, Math.round(scene.height * scale));
    if (sample <= 1) {
      accum = new Float32Array(width * height * 3);
      heights = new Uint8Array(width * height);
    }
    scene.skyPixel = (2 * tan) / (scene.tile?.fullHeight ?? height);
    for (let y = 0; y < height; y++) {
      if (y % 6 === 0) {
        await pause();
        if (current !== revision) return;
      }
      for (let x = 0; x < width; x++) {
        const u = (((x + (scene.tile?.x ?? 0) + Math.random()) / (scene.tile?.fullWidth ?? width)) * 2 - 1) * scene.aspect * tan;
        const v = (1 - ((y + (scene.tile?.y ?? 0) + Math.random()) / (scene.tile?.fullHeight ?? height)) * 2) * tan;
        direction.set(m[0] * u + m[4] * v - m[8], m[1] * u + m[5] * v - m[9], m[2] * u + m[6] * v - m[10]).normalize();
        const pixel = y * width + x;
        const rgb = trace(origin, direction, scene, 0, sample <= 1 ? heights : null, pixel);
        for (let k = 0; k < 3; k++) accum[3 * pixel + k] += rgb[k];
      }
    }
    // Keep the last complete pass available while the next pass is accumulating.
    if ((scene.tile || (samples >= 256 && sample > 1 && sample % 8 !== 0)) && sample !== samples) continue;
    frame = {
      tile: scene.tile,
      revision,
      width,
      height,
      heights,
      backend: scene.backend,
      linear: sample === samples ? accum : accum.slice(),
      sample,
      samples,
    };
    present();
  }
}
const surfaceMasks = new Map();
// A fixed camera can keep one finished material frame and one geometry buffer.
const completed = new Map();
let cacheRevision;

async function traceScene(scene) {
  const active = () => current === scene.revision;
  if (!active()) return;
  if (scene.tile || cacheRevision !== scene.sceneRevision) completed.clear();
  cacheRevision = scene.tile ? undefined : scene.sceneRevision;
  scene.shapeOnly = shapeEffect(scene.effect);
  const cached = completed.get(scene.shapeOnly);
  if (cached) {
    frame = { ...cached, revision: scene.revision };
    postMessage({ revision: scene.revision, ...frame.backend });
    present();
    return;
  }
  if (scene.shapeOnly) {
    for (const layer of scene.layers) layer.penMaterial = penMaterials.indexOf(layer.style.type);
    scene.samples = 1;
    scene.cube = null;
    scene.grid = scene.floor = scene.ocean = false;
    if (scene.section) scene.section = { ...scene.section, oxide: false };
  }
  const style = scene.surface ?? defaultSurface,
    pattern = surfaceDefinition(style.preset).pattern;
  scene.boardMask = scene.grid && pattern !== "grid" ? surfaceMasks.get(pattern) : null;
  if (scene.grid && pattern !== "grid" && !scene.boardMask) throw new Error("Ground surface artwork is missing.");
  scene.groundBase = new Color(style.base).toArray();
  scene.groundInk = new Color(style.ink).toArray();
  if (scene.device !== "cpu" && !gpuFailure) {
    try {
      gpu ??= await GpuTracer.create(trees);
      if (!active()) return;
      gpu.configure(scene, colors, panorama);
      const backend = { backend: scene.shapeOnly ? "GPU · first-surface geometry" : "GPU · WebGL2 ray tracing", adapter: gpu.adapterName };
      postMessage({ revision: scene.revision, ...backend });
      for (let sample = scene.tile || scene.shapeOnly ? 1 : 0; sample <= scene.samples; sample++) {
        const scale = sample === 0 ? Math.min(1, 240 / scene.width) : 1;
        const width = Math.max(1, Math.round(scene.width * scale)),
          height = Math.max(1, Math.round(scene.height * scale));
        const result = await gpu.pass(
          width,
          height,
          sample,
          active,
          (!scene.tile && (scene.samples < 256 || sample <= 1 || sample % 8 === 0)) || sample === scene.samples
        );
        if (!active()) return;
        if (!result) continue;
        frame = { tile: scene.tile, revision: scene.revision, width, height, ...result, sample, samples: scene.samples, backend };
        present();
      }
      return;
    } catch (error) {
      gpu?.dispose();
      gpu = null;
      gpuFailure = error.message || "GPU initialization failed";
      if (!active()) return;
    }
  }
  scene.backend = {
    backend: scene.shapeOnly ? "CPU · first-surface geometry" : scene.device === "cpu" ? "CPU ray tracing" : "CPU ray tracing · GPU fallback",
    reason: scene.device === "cpu" ? null : gpuFailure,
  };
  postMessage({ revision: scene.revision, ...scene.backend });
  if (scene.shapeOnly) await renderShape(scene);
  else await render(scene);
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "surface-mask") {
      surfaceMasks.set(data.pattern, data.mask);
      return;
    }
    if (data.type === "panorama") {
      panorama = data.sky;
      return;
    }
    if (data.type === "colors") {
      colors = data.colors;
      return;
    }
    if (data.type === "geometry") {
      completed.clear();
      gpu?.dispose();
      gpu = null;
      gpuFailure = null;
      trees = data.layers.map(layerTree);
      return;
    }
    if (data.type === "display") {
      if (current === data.revision) {
        display = data;
        clearTimeout(displayTimer);
        displayTimer = setTimeout(present, 0);
      }
      return;
    }
    current = data.revision;
    clearTimeout(displayTimer);
    frame = null;
    if (data.type === "render") {
      display = data;
      renderQueue = renderQueue.catch(() => {}).then(() => traceScene(data));
      await renderQueue;
    }
  } catch (error) {
    postMessage({ revision: current, error: error.message || "The ray tracer ran out of resources." });
  }
};
