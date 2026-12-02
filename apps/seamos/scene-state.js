import { penGroups } from "./pen-hatches.js";
import { readDrawing, defaultDrawing } from "./drawing.js";
import { readProfile, defaultProfile } from "./extrusion-profile.js";
import { readHeatmap } from "./heatmap.js";
import { readSurfaces, defaultSurface, surfaceDefinition } from "./ground-surfaces.js";
import { readGrid } from "./ground-grid.js";
// The visual part of a shared view and of every movie keyframe uses the same
// layout-relative format. Geometry and computed vertex colors stay in the viewport.
import { sharedSky, sharedWater, skyState } from "./bryce.js";
import { defaultCube, readCube } from "./enclosure.js";
import { readEffect } from "./view-effects.js";
import { presets } from "./materials.js";

const within = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const number = (n, min, max, base) => (within(n, min, max) ? n : base);
const hex = (value, base) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : base);
const bool = (v, base) => (typeof v === "boolean" ? v : base);
const oneOf = (v, list, base) => (list.includes(v) ? v : base);
const types = ["metal", "glass", "matte", "iridescent"];
const presetNames = presets.map((p) => p.id);

export function readEnvironment(scene, base = "studio") {
  return oneOf(
    scene?.environment,
    ["studio", "none", "cube", "ocean"],
    presetNames.includes(scene?.preset) ? (scene.preset === "bryce" ? "ocean" : "studio") : base
  );
}
export function readAppearance(value, base) {
  if (!value || typeof value !== "object") return base;
  const rows = new Map((Array.isArray(value.layers) ? value.layers : []).filter(Array.isArray).map((row) => [row[0], row]));
  const layers = base.layers.map((row) => {
    const r = rows.get(row[0]);
    return r
      ? [
          row[0],
          bool(r[1], row[1]),
          oneOf(r[2], types, row[2]),
          hex(r[3], row[3]),
          number(r[4], 0, 1, row[4]),
          number(r[5], 0, 1, row[5]),
          number(r[6], 1, 2.5, row[6]),
        ]
      : row;
  });
  const hidden = new Set(layers.filter((row) => !row[1]).map((row) => row[0]));
  const peeled = [...new Set((Array.isArray(value.peeled) ? value.peeled : base.peeled).filter((key) => hidden.has(key)))];
  const sky = Array.isArray(value.sky) ? sharedSky(...value.sky.slice(0, 3)) : null;
  const cut = value.cut ?? {},
    finish = value.finish ?? {},
    scan = value.scan ?? {};
  return {
    preset: oneOf(value.preset, presetNames, base.preset),
    environment: readEnvironment(value, base.environment),
    cube: readCube(value.cube, base.cube ?? defaultCube),
    custom: bool(value.custom, base.custom),
    view: oneOf(value.view, ["perspective", "horizon", "front", "top", "cut"], base.view),
    layers,
    peeled,
    peReveal: (Array.isArray(value.peReveal) ? value.peReveal : base.peReveal).filter((key) => peeled.includes(key)),
    selected: layers.some((row) => row[0] === value.selected) ? value.selected : base.selected,
    colorMode: oneOf(value.colorMode, ["layer", "logic", "hierarchy", "pe"], base.colorMode),
    palette: Object.fromEntries(
      Object.entries(base.palette).map(([k, v]) => [k, value.palette?.[k] === null ? null : number(value.palette?.[k], 0, 1, v)])
    ),
    exposure: number(value.exposure, 0.35, 2, base.exposure),
    effect: readEffect(value.effect, base.effect),
    profile: readProfile(value.profile),
    heatmap: readHeatmap(value.heatmap),
    drawing: readDrawing(value.drawing ?? { mapping: "uniform" }),
    grid: readGrid(value.grid, base.grid),
    surfaces: readSurfaces(value.surfaces),
    cut: {
      enabled: bool(cut.enabled, base.cut.enabled),
      axis: oneOf(cut.axis, ["x", "y"], base.cut.axis),
      position: number(cut.position, 0, 100, base.cut.position),
      oxide: bool(cut.oxide, base.cut.oxide),
      trueScale: bool(cut.trueScale, base.cut.trueScale),
    },
    finish: {
      allMetals: bool(finish.allMetals, base.finish.allMetals),
      face: hex(finish.face, base.finish.face),
      rim: hex(finish.rim, base.finish.rim),
    },
    scan: {
      enabled: bool(scan.enabled, base.scan.enabled),
      speed: number(scan.speed, 0, 4, base.scan.speed),
      phase: number(scan.phase, 0, 1, base.scan.phase),
      band: hex(scan.band, base.scan.band),
      trail: hex(scan.trail, base.scan.trail),
    },
    sky: sky ? skyState(sky) : base.sky,
    water: value.water ? sharedWater(value.water) : base.water,
  };
}

const mix = (a, b, f) => a + (b - a) * f;
const wrap = (n) => ((n % 1) + 1) % 1;
const turnDelta = (a, b) => wrap(b - a + 0.5) - 0.5;
function color(a, b, f) {
  if (a === b) return a;
  const rgb = [1, 3, 5].map((i) => Math.round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), f)));
  return "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
}
function waterBetween(a, b, f) {
  if (a === b) return a;
  return {
    name: a.name,
    color: a.color.map((v, i) => mix(v, b.color[i], f)),
    bands: a.bands.map((p, i) => {
      const q = b.bands[i],
        angle = Math.atan2(p.z, p.x),
        delta = Math.atan2(q.z, q.x) - angle;
      const dir = angle + Math.atan2(Math.sin(delta), Math.cos(delta)) * f,
        freq = mix(Math.hypot(p.x, p.z), Math.hypot(q.x, q.z), f);
      return { x: Math.cos(dir) * freq, z: Math.sin(dir) * freq, amplitude: mix(p.amplitude, q.amplitude, f), phase: mix(p.phase, q.phase, f) };
    }),
  };
}

// Switches, material models and panorama images hold until the destination key.
// Layer rows have the loaded layout's canonical order after readAppearance.
export function appearanceBetween(a, b, f, seconds = 0) {
  if (f <= 0) return a;
  if (f >= 1) return b;
  const palette = { ...a.palette };
  const mode = a.colorMode;
  if (mode === b.colorMode && Number.isFinite(palette[mode]) && Number.isFinite(b.palette[mode]) && palette[mode] !== b.palette[mode])
    palette[mode] = wrap(palette[mode] + turnDelta(palette[mode], b.palette[mode]) * f);
  const surfaces = { ...a.surfaces };
  const env = a.environment;
  const from = a.surfaces?.[env] ?? defaultSurface,
    to = b.surfaces?.[env] ?? defaultSurface;
  if (
    env === b.environment &&
    surfaceDefinition(from.preset).pattern === surfaceDefinition(to.preset).pattern &&
    (from.base !== to.base || from.ink !== to.ink)
  )
    surfaces[env] = { preset: from.preset, base: color(from.base, to.base, f), ink: color(from.ink, to.ink, f) };
  const pa = a.profile ?? defaultProfile,
    pb = b.profile ?? defaultProfile;
  const profile = { ...pa };
  for (const kind of ["taper", "rake"]) {
    const key = kind + "Strength";
    if (pa[kind] && pb[kind]) profile[key] = mix(pa[key], pb[key], f);
  }
  const da = a.drawing ?? defaultDrawing,
    db = b.drawing ?? defaultDrawing;
  const drawing = { ...da };
  if (da.mapping === db.mapping && da.rules !== db.rules && (Object.keys(da.rules).length || Object.keys(db.rules).length)) {
    drawing.rules = { ...da.rules };
    for (const g of penGroups(da.mapping)) {
      const from = da.rules[g.key] ?? g,
        to = db.rules[g.key] ?? g;
      if (from.angle !== to.angle) drawing.rules[g.key] = { pattern: from.pattern, angle: mix(from.angle, to.angle, f) };
    }
  }
  for (const key of ["angle", "weight", "spacing"]) drawing[key] = mix(da[key], db[key], f);
  for (const key of ["ink", "first", "second"]) drawing[key] = color(da[key], db[key], f);
  const scanDelta = b.scan.phase - a.scan.phase;
  let phase = mix(a.scan.phase, b.scan.phase, f);
  if (a.scan.enabled && seconds > 0 && (a.scan.speed || b.scan.speed)) {
    const forward = wrap(scanDelta);
    const expectedTurns = (seconds * (a.scan.speed + b.scan.speed)) / 12;
    const turns = Math.max(forward === 0 ? 1 : 0, Math.round(expectedTurns - forward));
    phase = wrap(a.scan.phase + (forward + turns) * f);
  }
  return {
    ...a,
    drawing,
    profile,
    surfaces,
    palette,
    exposure: mix(a.exposure, b.exposure, f),
    layers: a.layers.map(([key, visible, type, c, r, m, ior], i) => {
      const q = b.layers[i];
      return [key, visible, type, color(c, q[3], f), mix(r, q[4], f), mix(m, q[5], f), mix(ior, q[6], f)];
    }),
    cut: { ...a.cut, position: mix(a.cut.position, b.cut.position, f) },
    finish: { ...a.finish, face: color(a.finish.face, b.finish.face, f), rim: color(a.finish.rim, b.finish.rim, f) },
    scan: {
      ...a.scan,
      band: color(a.scan.band, b.scan.band, f),
      trail: color(a.scan.trail, b.scan.trail, f),
      speed: mix(a.scan.speed, b.scan.speed, f),
      phase,
    },
    cube:
      a.cube && b.cube
        ? {
            ...a.cube,
            size: mix(a.cube.size, b.cube.size, f),
            tint: color(a.cube.tint, b.cube.tint, f),
            caustics: mix(a.cube.caustics, b.cube.caustics, f),
          }
        : a.cube,
    sky: [a.sky[0], wrap(a.sky[1] + turnDelta(a.sky[1], b.sky[1]) * f), ...a.sky.slice(2)],
    water: waterBetween(a.water, b.water, f),
  };
}
