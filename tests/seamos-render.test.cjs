const { test } = require("node:test");
const assert = require("node:assert/strict");

test("ASAP7 cells retain metal thickness in micrometres across die views and hide boundary masks", async () => {
  const { makeLayers, stackLayers } = await import("../apps/seamos/materials.js");
  const masks = [100, 19, 21, 20, 31, 235].map((layer) => ({ layer, datatype: 0 }));
  masks.push({ layer: 19, datatype: 251 });
  const layers = makeLayers({ cellNames: ["TARAN", "BUFx2_ASAP7_75t_R"], layers: masks }, false);
  const m1 = layers.find((l) => l.key === "19/0");
  const via = layers.find((l) => l.key === "21/0");
  const m2 = layers.find((l) => l.key === "20/0");
  for (const width of [429.123, 0.27]) {
    const scale = 10 / width;
    stackLayers(layers, 0, scale);
    assert.ok(Math.abs(m1.thickness / scale - 0.036) < 1e-10);
    assert.ok(Math.abs(m1.y + m1.thickness - via.y) < 1e-10);
    assert.ok(Math.abs(via.y + via.thickness - m2.y) < 1e-10);
    const base = m2.y;
    stackLayers(layers, 100, scale);
    assert.ok(m2.y > base);
    assert.ok(Math.abs(m1.thickness / scale - 0.036) < 1e-10);
  }
  assert.equal(m1.name, "Metal 1 · 19/0");
  assert.deepEqual(
    layers.filter((l) => l.visible).map((l) => l.key),
    ["19/0", "21/0", "20/0"]
  );
  const generic = makeLayers({ cellNames: ["other"], layers: masks }, false);
  assert.ok(generic.every((l) => l.visible && !l.asap7));
});

test("scan follows visible stack height and leaves the sky and the original trace untouched", async () => {
  const { stackRange, heightByte, paintScan, scanPhase, coated } = await import("../apps/seamos/surface-effects.js");
  const range = stackRange([
    { y: 0, thickness: 1, visible: false },
    { y: 2, thickness: 1, visible: true },
    { y: 3, thickness: 1, visible: true },
  ]);
  const mask = new Uint8Array([0, heightByte(2, range), heightByte(3, range), heightByte(4, range)]);
  assert.deepEqual([...mask], [0, 1, 128, 255]);
  const source = new Uint8ClampedArray(16).fill(32),
    scan = { enabled: true, band: "#ffffff", trail: "#ff0088" };
  const frame = paintScan(source, mask, scan, (0.5 + 0.09) / 1.32);
  assert.deepEqual([...frame.slice(0, 8)], [...source.slice(0, 8)]);
  assert.ok(frame[8] > 210);
  assert.equal(frame[12], 32);
  assert.equal(source[8], 32);
  assert.equal(scanPhase(0.25, 0, 6000), 0.25);
  assert.equal(scanPhase(0.25, 2, 1500), 0.75);
  assert.equal(coated("iridescent", false), true);
  assert.equal(coated("metal", true), true);
  assert.equal(coated("glass", true), false);
});

test("export tiles cover every output pixel once and include neighboring pixels for both image filters", async () => {
  const { imageTiles } = await import("../apps/seamos/image-export.js");
  const w = 19,
    h = 17,
    pad = 2,
    covered = new Uint8Array(w * h);
  for (const t of imageTiles(w, h, pad, 8)) {
    assert.equal(t.x, Math.max(0, t.left - pad));
    assert.equal(t.y, Math.max(0, t.top - pad));
    assert.equal(t.x + t.width, Math.min(w, t.left + t.w + pad));
    assert.equal(t.y + t.height, Math.min(h, t.top + t.h + pad));
    for (let y = t.top; y < t.top + t.h; y++) for (let x = t.left; x < t.left + t.w; x++) covered[y * w + x]++;
  }
  assert.ok(covered.every((n) => n === 1));
});

test("renderer diagnostics identify the active adapter and respect masked hardware names", async () => {
  const { webglAdapter } = await import("../apps/seamos/webgl-adapter.js");
  const read = (model, standard = "WebKit WebGL") =>
    webglAdapter({
      RENDERER: 1,
      getExtension: () => (model ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
      getParameter: (id) => (id === 2 ? model : standard),
    });
  const rtx = "ANGLE (NVIDIA Corporation, NVIDIA RTX 2000 Ada Generation Laptop GPU/PCIe/SSE2, OpenGL 4.5.0)";
  assert.deepEqual(read(rtx), { name: rtx, software: false });
  assert.equal(read("NVIDIA GeForce 8800 GTX, or similar").name, "NVIDIA (exact model hidden by browser)");
  assert.equal(read(null).name, "Adapter model hidden by browser");
  assert.equal(read(null, "llvmpipe (LLVM 19.1.0)").software, true);
});

test("shared views round-trip local file bytes and reference hosted layouts without embedding them", async () => {
  const { viewLink, readView, modelURL } = await import("../apps/seamos/share-view.js");
  const bytes = Uint8Array.from([0, 1, 128, 254, 255]);
  const file = new File([bytes], "μchip.oas");
  const state = { version: 1, cell: "CHIP", filename: file.name, layers: [], effect: "ink", peeled: ["2/1"] };
  const base = "https://example.org/apps/seamos/?preset=bryce#old";
  const url = new URL(await viewLink(base, state, file));
  assert.equal(url.search, "");
  const restored = await readView(url);
  assert.equal(restored.file.name, file.name);
  assert.deepEqual(new Uint8Array(await restored.file.arrayBuffer()), bytes);
  assert.deepEqual(restored.state, state);
  const source = "https://example.org/layouts/chip.oas";
  const hosted = new URL(await viewLink(base, state, file, source));
  assert.equal(hosted.searchParams.get("model"), source);
  assert.equal(new URLSearchParams(hosted.hash.slice(1)).has("file"), false);
  assert.throws(() => modelURL("file:///tmp/chip.oas"));
  await assert.rejects(readView(new URL(base + "&view=oops")));
});

test("ink and blueprint highlight a color boundary without changing the source frame", async () => {
  const { styleFrame } = await import("../apps/seamos/postprocess.js");
  const raw = Uint8ClampedArray.from([80, 80, 80, 230, 230].flatMap((v) => [v, v, v, 255]));
  const ink = styleFrame(raw, 5, 1, "ink"),
    blue = styleFrame(raw, 5, 1, "blueprint");
  assert.equal(ink[0], 80);
  assert.ok(ink[8] < 80);
  assert.ok(blue[10] > blue[2]);
  assert.equal(raw[8], 80);
  assert.equal(styleFrame(raw, 5, 1, "off"), raw);
});

test("topography gradients increase in luminance at every height and reproduce generated palettes", async () => {
  const { heatmaps, heatmapBytes, readHeatmap, randomHeatmap } = await import("../apps/seamos/heatmap.js");
  const random = randomHeatmap();
  assert.match(random, /^random-[0-9a-f]{8}$/);
  assert.equal(readHeatmap("constructor"), "terrain");
  for (const id of [...Object.keys(heatmaps), random, "random-00000000", "random-ffffffff"]) {
    const data = heatmapBytes(id);
    let previous = -1;
    for (let h = 1; h <= 255; h++) {
      const y = [0.2126, 0.7152, 0.0722].reduce((sum, w, k) => {
        const v = data[4 * h + k] / 255;
        return sum + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);
      assert.ok(y > previous, id + " at height " + h);
      previous = y;
    }
  }
  const a = heatmapBytes(random);
  assert.notDeepEqual(a, heatmapBytes(randomHeatmap(random)));
  assert.deepEqual(heatmapBytes(random), a);
});

test("extrusion profiles move actual top vertices, preserve bases and generate matching sloped cut faces", async () => {
  const { profilePositions, readProfile } = await import("../apps/seamos/extrusion-profile.js");
  const { cutFaces } = await import("../apps/seamos/cut-faces.js");
  const ring = [
    [-2, -1],
    [2, -1],
    [2, 1],
    [-2, 1],
  ];
  const source = Float32Array.from([0, 1].flatMap((y) => ring.flatMap(([x, z]) => [x, y, z])));
  const spans = new Uint32Array([8, 0, 0]);
  const taper = profilePositions(source, spans, { kind: "taper", amount: 1 });
  assert.deepEqual(taper.subarray(0, 12), source.subarray(0, 12));
  assert.ok(taper[12] > -1 && taper[14] > -0.5);
  const positions = profilePositions(source, spans, { kind: "rake", amount: 1 });
  assert.ok(Math.abs(positions[13] - 0.16) < 0.00001);
  assert.equal(positions[19], 1);
  assert.equal(source[13], 1);
  assert.equal(profilePositions(source, spans, { kind: "rake", amount: 0 }), source);
  const both = profilePositions(source, spans, { taper: true, rake: true, taperStrength: 1, rakeStrength: 1 });
  for (let i = 0; i < source.length; i++) assert.equal(both[i], i % 3 === 1 ? positions[i] : taper[i]);
  assert.deepEqual(readProfile({ kind: "rake", amount: 0.42 }), { taper: false, rake: true, taperStrength: 0.75, rakeStrength: 0.42 });
  const layer = { spans, positions, indices: [4, 6, 5, 4, 7, 6], profiled: true };
  const cap = cutFaces(layer, { axis: 0, cutAt: 0 });
  assert.ok(cap.positions.length);
  for (let k = 0; k < cap.positions.length; k += 3) {
    const [x, h, z] = cap.positions.subarray(k, k + 3);
    assert.equal(x, 0);
    if (h > 0) assert.ok(Math.abs(h - (0.58 + 0.42 * z)) < 0.000001);
  }
});

test("shape views distinguish coplanar creases and tile their cavity shading and hatching without seams", async () => {
  const { drawShape, shapeReach } = await import("../apps/seamos/shape-effects.js");
  const { imageTiles } = await import("../apps/seamos/image-export.js");
  const w = 31,
    h = 19,
    packed = new Uint8Array(w * h * 4);
  for (let y = 2; y < h - 1; y++)
    for (let x = 2; x < w - 1; x++) {
      const wall = x > 12,
        close = y > 8;
      packed.set([112, wall ? 225 : 128, wall ? 55 : 215, close ? 145 : 120], 4 * (y * w + x));
    }
  const { styleFrame } = await import("../apps/seamos/postprocess.js");
  const heights = (src) => Uint8Array.from({ length: src.length / 4 }, (_, i) => src[4 * i]);
  const looks = new Set();
  for (const style of ["relief", "technical", "relief,technical", "relief,technical,topography", "relief,technical,topography,ink"]) {
    const full = styleFrame(drawShape(packed, w, h, style), w, h, style, heights(packed));
    looks.add(Buffer.from(full).toString("base64"));
    const at = (x, y) => full[4 * (y * w + x)];
    assert.notEqual(at(12, 5), at(7, 5));
    assert.notEqual(at(11, 8), at(11, 10));
    for (const tile of imageTiles(w, h, shapeReach + 1, 9)) {
      const part = new Uint8Array(tile.width * tile.height * 4);
      for (let y = 0; y < tile.height; y++) {
        const i = 4 * ((tile.y + y) * w + tile.x);
        part.set(packed.subarray(i, i + 4 * tile.width), y * tile.width * 4);
      }
      const drawn = styleFrame(drawShape(part, tile.width, tile.height, style, tile), tile.width, tile.height, style, heights(part), tile);
      for (let y = tile.top; y < tile.top + tile.h; y++)
        for (let x = tile.left; x < tile.left + tile.w; x++) {
          const i = 4 * (y * w + x),
            j = 4 * ((y - tile.y) * tile.width + x - tile.x);
          assert.deepEqual(drawn.subarray(j, j + 4), full.subarray(i, i + 4));
        }
    }
  }
  assert.equal(looks.size, 5);
});

test("shape-only CPU exports use a single geometry pass even with Ultra and a reflective environment", async (t) => {
  const messages = [];
  globalThis.self = {};
  globalThis.postMessage = (m) => messages.push(m);
  t.after(() => {
    delete globalThis.self;
    delete globalThis.postMessage;
  });
  await import("../apps/seamos/trace-worker.js?shape-pass");
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1];
  const scene = {
    type: "render",
    device: "cpu",
    revision: 1,
    sceneRevision: 7,
    effect: "relief",
    exposure: 1,
    samples: 256,
    width: 8,
    height: 6,
    aspect: 4 / 3,
    fov: 65,
    tile: { x: 0, y: 0, fullWidth: 8, fullHeight: 6 },
    focusDistance: 5,
    matrix,
    layers: [],
    range: [0, 1],
    grid: true,
    surface: { preset: "cutting-green" },
    ocean: true,
    section: null,
  };
  await self.onmessage({ data: scene });
  assert.match(messages[0].backend, /first-surface/);
  assert.equal(messages.length, 2);
  const frame = messages[1];
  assert.equal(frame.sample, 1);
  assert.equal(frame.samples, 1);
  assert.ok(frame.heights.every((h) => h === 0));
  assert.deepEqual([...frame.pixels.slice(0, 4)], [229, 223, 211, 255]);
});

test("denoising smooths small variations and preserves a contrasting single-pixel trace", async () => {
  const { denoiseFrame } = await import("../apps/seamos/postprocess.js");
  const raw = Uint8ClampedArray.from([70, 90, 74, 237, 75, 91, 71].flatMap((v) => [v, v, v, 255]));
  const filtered = denoiseFrame(raw, 7, 1);
  assert.ok(filtered[4] < raw[4] && filtered[4] > raw[0]);
  assert.equal(filtered[12], raw[12]);
  assert.equal(raw[4], 90);
  assert.equal(filtered[3], 255);
});

test("exposure and denoising redisplay the completed samples and can restore the exact raw frame", async (t) => {
  let latest;
  let receive;
  globalThis.self = {};
  globalThis.postMessage = (message) => {
    latest = message;
    receive?.(message);
  };
  t.after(() => {
    delete globalThis.self;
    delete globalThis.postMessage;
  });
  await import("../apps/seamos/trace-worker.js");
  const render = {
    type: "render",
    revision: 8,
    displayRevision: 0,
    exposure: 1,
    denoise: false,
    samples: 2,
    width: 24,
    height: 16,
    layers: [],
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1],
    aspect: 1.5,
    fov: 65,
    grid: true,
    sunlight: "#fff",
  };
  await self.onmessage({ data: render });
  const raw = latest.pixels;
  async function display(displayRevision, exposure, denoise) {
    const next = new Promise((resolve) => {
      receive = resolve;
    });
    await self.onmessage({ data: { type: "display", revision: 8, displayRevision, exposure, denoise } });
    const frame = await next;
    assert.equal(frame.sample, 2);
    assert.equal(frame.revision, 8);
    assert.equal(frame.displayRevision, displayRevision);
    return frame.pixels;
  }
  assert.notDeepEqual(await display(1, 0.55, false), raw);
  assert.notDeepEqual(await display(2, 1, true), raw);
  assert.deepEqual(await display(3, 1, false), raw);
});

test("ray intersections use a shared cell at its transformed placement", async () => {
  const { layerTree } = await import("../apps/seamos/placement-tree.js");
  const { Ray, Vector3, DoubleSide } = await import("../apps/seamos/lib/intersections.js");
  const positions = new Float32Array([0, 1, 0, 1, 1, 0, 0, 1, 1]);
  const indices = new Uint32Array([0, 2, 1]);
  // 90-degree rotation and 2x magnification, followed by translation.
  const placements = new Float32Array([1, 0, 0, 1, 0, 0, 0, 0, 0, 2, -2, 0, 8, 10, 0, 1]);
  const tree = layerTree({ parts: [{ positions, indices, placements }] });
  const down = (x, z) => new Ray(new Vector3(x, 4, z), new Vector3(0, -1, 0));
  const hit = tree.raycastFirst(down(7.6, 10.4), DoubleSide, 0, 10);
  assert.equal(hit.instance, 1);
  assert.equal(hit.distance, 3);
  assert.equal(hit.face.normal.y, 1);
  assert.equal(tree.raycastFirst(down(5, 5), DoubleSide, 0, 10), null);
});

test("GPU tables retain cell mesh reuse and the color of each placement", async () => {
  const { layerTree } = await import("../apps/seamos/placement-tree.js");
  const { packTrees, packColors } = await import("../apps/seamos/gpu-geometry.js");
  const positions = new Float32Array([0, 1, 0, 1, 1, 0, 0, 1, 1]);
  const indices = new Uint32Array([0, 2, 1]);
  const placements = new Float32Array(24 * 8);
  for (let i = 0; i < 24; i++) placements.set([1, 0, 0, 1, 23 - i, 0, i, 0], i * 8);
  const packed = packTrees([layerTree({ parts: [{ positions, indices, placements }] })], 4096);
  const root = packed.layers[0].root;
  assert.ok(packed.layers[0].shared);
  assert.equal(root, 1);
  const nodes = packed.nodes.data,
    end = nodes[8 * root + 3];
  assert.ok(end > root + 2);
  const seen = [];
  for (let n = root; n < end; n++) {
    const count = nodes[n * 8 + 7],
      first = nodes[n * 8 + 3];
    if (!count) {
      assert.ok(first > n + 1 && first <= end);
      continue;
    }
    for (let j = 0; j < count; j++) seen.push(packed.primitives.data[(first + j) * 4]);
  }
  assert.deepEqual(
    seen.sort((a, b) => a - b),
    Array.from({ length: 24 }, (_, i) => i)
  );
  const rgb = new Uint8Array(24 * 3);
  for (let i = 0; i < 24; i++) rgb.set([i, 30, 90], i * 3);
  packColors(packed, [[rgb]]);
  for (const i of seen) {
    const offset = i * 8;
    assert.equal(packed.instances.data[offset + 4], 23 - i);
    assert.equal(packed.instances.data[offset + 6], 0);
    const color = packed.instances.data[offset + 7];
    assert.deepEqual([...packed.tint.data.subarray(4 * color, 4 * color + 3)], [i, 30, 90]);
  }
});

test("shuffled category colors agree for instanced and flattened layouts", async () => {
  const { colorLayout, shuffleColorOffset } = await import("../apps/seamos/cell-colors.js");
  const cells = ["TOP", "ALU"],
    flat = [{ spans: [3, 0, 0, 6, 1, 1], positions: new Float32Array(18) }];
  const shared = [{ parts: [{ placements: [1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 2, 0, 1, 1] }] }];
  const shift = shuffleColorOffset();
  for (const mode of ["hierarchy", "logic"]) {
    const base = colorLayout(flat, mode, cells, "TOP");
    const shuffled = colorLayout(flat, mode, cells, "TOP", shift);
    const instanced = colorLayout(shared, mode, cells, "TOP", shift);
    assert.deepEqual(shuffled.legend, instanced.legend);
    assert.deepEqual([...instanced.colors[0][0]], [...shuffled.colors[0].slice(0, 3), ...shuffled.colors[0].slice(9, 12)]);
    assert.notDeepEqual(base.colors, shuffled.colors);
    assert.deepEqual(
      base.legend.map((x) => x.label),
      shuffled.legend.map((x) => x.label)
    );
  }
});

test("the SKY130 cut connects vias to both metal faces and confines oxide to the retained wiring", async () => {
  const { wireStack, cutVolume, defaultCut, boxHit } = await import("../apps/seamos/cutaway.js");
  const layers = ["64/20", "68/20", "68/44", "69/20"].map((key) => ({ key, visible: true }));
  wireStack(layers);
  const [well, m1, via, m2] = layers;
  assert.equal(well.thickness, 0);
  assert.ok(Math.abs(via.y - (m1.y + m1.thickness)) < 1e-12);
  assert.ok(Math.abs(m2.y - (via.y + via.thickness)) < 1e-12);
  assert.equal(cutVolume(defaultCut, [10, 5], layers), null);
  const { lo, hi } = cutVolume({ ...defaultCut, enabled: true, axis: "x", position: 30 }, [10, 5], layers);
  assert.deepEqual([lo[0], hi[0]], [-5, -2]);
  const ray = (x) => ({ x, y: via.y, z: 0 }),
    dir = { x: -1, y: 0, z: 0 };
  assert.deepEqual(boxHit(ray(1), dir, lo, hi, 1e-5), { distance: 3, axis: "x", sign: 1 });
  assert.deepEqual(boxHit(ray(-3), dir, lo, hi, 1e-5), { distance: 2, axis: "x", sign: -1 });
  assert.equal(boxHit({ ...ray(0), z: 3 }, dir, lo, hi, 1e-5), null);
  assert.equal(cutVolume({ ...defaultCut, enabled: true, position: 0 }, [10, 5], layers).oxide, false);
  const empty = cutVolume({ ...defaultCut, enabled: true }, [10, 5], []);
  assert.equal(empty.oxide, false);
  assert.ok([...empty.lo, ...empty.hi].every(Number.isFinite));
});

test("a cut through a concave footprint leaves its gap open and keeps the placed instance color", async () => {
  const { cutFaces, nearestVia } = await import("../apps/seamos/cut-faces.js");
  const ring = [
    [-2, 0],
    [2, 0],
    [2, 2],
    [1, 2],
    [1, 1],
    [-1, 1],
    [-1, 2],
    [-2, 2],
  ];
  const positions = new Float32Array([0, 1].flatMap((h) => ring.flatMap(([x, z]) => [x, h, z])));
  const part = { positions, spans: new Uint32Array([16, 0, 0]), placements: new Float32Array([0, 1, -1, 0, 4, 5, 0, 0, 0, 1, -1, 0, 12, 3, 0, 0]) };
  const layer = { parts: [part] };
  const { positions: cut, colors } = cutFaces(layer, { axis: 0, cutAt: 2.5 }, [new Uint8Array([8, 15, 42, 250, 0, 0])]);
  assert.equal(cut.length, 36);
  for (let i = 0; i < cut.length; i += 3) {
    assert.equal(cut[i], 2.5);
    assert.ok(cut[i + 2] <= 4 || cut[i + 2] >= 6);
    assert.deepEqual([...colors.slice(i, i + 3)], [8, 15, 42]);
  }
  assert.deepEqual(nearestVia(layer, { x: 15, z: 4 }), { x: 11, z: 3, width: 4 });
});

test("movie keyframes take the short orbit across the angle boundary and interpolate the target and zoom", async () => {
  const { cameraBetween } = await import("../apps/seamos/movie.js");
  const key = (yaw, radius, x, fov) => ({
    position: [x + radius * Math.sin(yaw), 0, radius * Math.cos(yaw)],
    target: [x, 0, 0],
    fov,
  });
  const a = key(Math.PI * 0.95, 2, 0, 50),
    b = key(-Math.PI * 0.95, 8, 4, 30);
  for (const [t, expected] of [
    [0, a],
    [0.5, { position: [2, 0, -4], target: [2, 0, 0], fov: 40 }],
    [1, b],
  ]) {
    const frame = cameraBetween(a, b, t);
    assert.deepEqual(frame.target, expected.target);
    assert.equal(frame.fov, expected.fov);
    frame.position.forEach((v, i) => assert.ok(Math.abs(v - expected.position[i]) < 1e-9));
  }
});

test("PE colors follow placed instances and leave shared cells neutral when shuffled", async () => {
  const { colorLayout } = await import("../apps/seamos/cell-colors.js");
  const layers = [{ parts: [{ placements: new Float32Array(6 * 8), pe: Uint8Array.of(4, 2, 0, 3, 1, 2) }] }];
  const color = (shift) => colorLayout(layers, "pe", ["TOP"], "TOP", shift);
  const base = color(null),
    shuffled = color(0.341);
  assert.equal(base.legend.length, 5);
  const original = base.colors[0][0],
    tints = shuffled.colors[0][0];
  assert.deepEqual(tints.slice(6, 9), original.slice(6, 9));
  assert.deepEqual(tints.slice(3, 6), tints.slice(15));
  assert.notDeepEqual(tints.slice(0, 3), original.slice(0, 3));
  assert.notDeepEqual(tints.slice(3, 6), tints.slice(0, 3));
});

test("Ultra completes all 256 samples in the CPU worker for an exported tile", async (t) => {
  const messages = [];
  globalThis.self = {};
  globalThis.postMessage = (m) => messages.push(m);
  t.after(() => {
    delete globalThis.self;
    delete globalThis.postMessage;
  });
  await import("../apps/seamos/trace-worker.js?cpu-ultra");
  await self.onmessage({
    data: {
      type: "render",
      device: "cpu",
      revision: 1,
      samples: 256,
      width: 8,
      height: 6,
      aspect: 4 / 3,
      tile: { x: 0, y: 0, fullWidth: 8, fullHeight: 6 },
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.6, 0, 1],
      layers: [],
      fov: 65,
      grid: true,
      exposure: 1,
      sunlight: "#ffffff",
    },
  });
  assert.match(messages[0].backend, /CPU ray tracing/);
  const image = messages.at(-1);
  assert.equal(image.sample, 256);
  assert.equal(image.pixels.length, 8 * 6 * 4);
  assert.ok(image.pixels.some((v, i) => i % 4 === 0 && v > 0 && v < 255));
});

test("camera paths visit each saved view in sequence, including the intermediate views", async () => {
  const { cameraAt } = await import("../apps/seamos/movie.js");
  const keys = [1, 3, -2, 4].map((n, i) => ({ target: [n, i, 0], position: [n, i + 2, 4], fov: 30 + i }));
  for (const [i, k] of keys.entries()) {
    const pose = cameraAt(keys, i / (keys.length - 1));
    assert.deepEqual(pose.target, k.target);
    assert.equal(pose.fov, k.fov);
    pose.position.forEach((v, j) => assert.ok(Math.abs(v - k.position[j]) < 1e-9));
  }
  assert.deepEqual(cameraAt(keys, 0.5).target, [0.5, 1.5, 0]);
});

test("old start/end links and combined motion settings restore without losing camera order", async () => {
  const { readShot } = await import("../apps/seamos/movie.js");
  const start = { position: [0, 0, 3], target: [0, 0, 0], fov: 28 },
    end = { ...start, fov: 40 };
  const legacy = readShot({ preset: "keys", start, end, size: 1080 });
  assert.deepEqual(legacy.keys, [start, end]);
  assert.deepEqual(legacy.effects, ["keys"]);
  assert.equal(legacy.size, 1080);
  const combined = readShot({
    ...legacy,
    keys: [start, {}, end, start],
    effects: ["sun", "sea", "keys", "unknown"],
    renderer: "trace",
    samples: 256,
    fps: 30,
    denoise: false,
  });
  assert.deepEqual(combined.keys, [start, end, start]);
  assert.deepEqual(combined.effects, ["sun", "sea", "keys"]);
  assert.equal(combined.samples, 256);
  assert.equal(combined.denoise, false);
  assert.deepEqual(readShot(combined), combined);
  assert.deepEqual(readShot({ effects: [] }).effects, []);
});

test("camera guide bounds reproduce export rays for a portrait photo and a widescreen movie", async () => {
  const { fitExportFrame, movieSize } = await import("../apps/seamos/export-frame.js");
  for (const [width, height, outW, outH] of [
    [900, 400, 300, 400],
    [360, 410, ...movieSize(720)],
    [640, 360, ...movieSize(360)],
  ]) {
    const frame = fitExportFrame(width, height, outW, outH);
    assert.ok(Math.abs(frame.width - width) < 1e-9 || Math.abs(frame.height - height) < 1e-9);
    assert.ok(frame.width <= width && frame.height <= height);
    // At the frame's top-right corner both cameras must have the same ray
    // direction, expressed here in units of the export's vertical half-FOV tangent.
    assert.ok(Math.abs(frame.height / height / frame.zoom - 1) < 1e-9);
    assert.ok(Math.abs(((frame.width / width) * (width / height)) / frame.zoom - outW / outH) < 1e-9);
  }
});

test("each camera interval follows its saved timing curve and legacy intervals retain smooth easing", async () => {
  const { cameraAt, readShot } = await import("../apps/seamos/movie.js");
  const keys = [0, 1, 2].map((x) => ({ position: [x, 0, 3], target: [x, 0, 0], fov: 28 }));
  keys[0].curve = [0.2, 0.1, 0.7, 0.6];
  keys[1].curve = [0, 0, 1, 1];
  keys[2].curve = [1, 0, -1, 1];
  const shot = readShot({ keys, duration: 43.5 });
  assert.equal(shot.duration, 43.5);
  assert.deepEqual(shot.keys[0].curve, keys[0].curve);
  assert.equal(shot.keys[2].curve, undefined);
  assert.deepEqual(readShot(shot), shot);
  // Evaluate the first Bézier at parameter 1/2, then look up that time in the path.
  const time = (1 + 3 * (0.2 + 0.7)) / 8;
  const progress = (1 + 3 * (0.1 + 0.6)) / 8;
  assert.ok(Math.abs(cameraAt(shot.keys, time / 2).target[0] - progress) < 1e-7);
  assert.equal(cameraAt(shot.keys, 0.625).target[0], 1.25);
  delete shot.keys[1].curve;
  assert.equal(cameraAt(shot.keys, 0.625).target[0], 1.15625);
});

test("a stationary camera can open and close the layer stack with different timing curves", async () => {
  const { cameraAt, readShot } = await import("../apps/seamos/movie.js");
  const camera = { target: [0, 0, 0], position: [0, 0, 4], fov: 29 };
  const keys = [
    { ...camera, spacing: 0 },
    { ...camera, spacing: 100, curve: [0, 0, 1, 1] },
    { ...camera, spacing: 20 },
  ];
  const shot = readShot({ keys }, 51);
  assert.deepEqual(readShot(shot, 82).keys, keys);
  for (const [time, spacing] of [
    [0, 0],
    [0.125, 15.625],
    [0.5, 100],
    [0.625, 80],
    [1, 20],
  ]) {
    const view = cameraAt(shot.keys, time);
    assert.equal(view.spacing, spacing);
    assert.deepEqual(view.target, camera.target);
    assert.equal(view.fov, camera.fov);
  }
  const legacy = readShot({ start: camera, end: { ...camera, spacing: 200 } }, 37);
  assert.deepEqual(
    legacy.keys.map((key) => key.spacing),
    [37, 37]
  );
  assert.equal(cameraAt(legacy.keys, 0.5).spacing, 37);
});

test("Bryce wave phase and panorama rotation animate the CPU ray scene and loop back", async () => {
  const { waterNormal, defaultWater, sampleSky } = await import("../apps/seamos/bryce.js");
  const { Vector3 } = await import("../apps/seamos/lib/intersections.js");
  const water = (t) => waterNormal(2, 3, 4, new Vector3(), defaultWater.bands, t);
  assert.ok(water(0).distanceTo(water(1)) > 0.01);
  assert.ok(water(0).distanceTo(water(2 * Math.PI)) < 1e-12);
  const sky = { width: 4, height: 1, pixels: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255) };
  const d = new Vector3(1, 0, 0);
  assert.deepEqual(sampleSky(sky, d, 1), sampleSky(sky, d));
  assert.notDeepEqual(sampleSky(sky, d, 0.25), sampleSky(sky, d));
});

test("scene keys share complete visual states and sample continuous and stepped properties in either direction", async () => {
  const { defaultFinish, defaultScan } = await import("../apps/seamos/surface-effects.js");
  const { defaultCut } = await import("../apps/seamos/cutaway.js");
  const { defaultWater } = await import("../apps/seamos/bryce.js");
  const { readShot, cameraAt } = await import("../apps/seamos/movie.js");
  const { defaultCube } = await import("../apps/seamos/enclosure.js");
  const layout = {
    environment: "studio",
    cube: defaultCube,
    preset: "chrome",
    custom: false,
    view: "front",
    exposure: 0.5,
    effect: "off",
    profile: { taper: false, rake: false, taperStrength: 0.75, rakeStrength: 0.75 },
    heatmap: "terrain",
    drawing: (await import("../apps/seamos/drawing.js")).defaultDrawing,
    grid: { studio: true, ocean: false, cube: false, none: false },
    surfaces: {},
    layers: [
      ["1/0", true, "metal", "#000000", 0.2, 0.8, 1.4],
      ["2/0", true, "glass", "#224466", 0.2, 0, 1.4],
    ],
    selected: "1/0",
    peeled: [],
    peReveal: [],
    colorMode: "layer",
    palette: { logic: null, hierarchy: null, pe: null },
    cut: defaultCut,
    finish: defaultFinish,
    scan: { ...defaultScan, phase: 0, speed: 0 },
    sky: ["Sunset", 0.9],
    water: defaultWater,
  };
  const camera = { target: [0, 0, 0], position: [0, 1, 4], fov: 30 };
  const scene = {
    ...layout,
    preset: "ultraviolet",
    environment: "ocean",
    exposure: 1.5,
    drawing: {
      ...layout.drawing,
      paper: "fade",
      first: "#000000",
      angle: 45,
      pattern: "dashdot",
      rules: { metal0: { angle: 70, pattern: "cross" } },
    },
    effect: "ink,topography,technical,relief",
    profile: { taper: true, rake: true, taperStrength: 0.3, rakeStrength: 0.9 },
    grid: false,
    layers: [
      ["2/0", false, "glass", "#224466", 0.2, 0, 1.4],
      ["1/0", true, "matte", "#ffffff", 0.8, 0.2, 2],
    ],
    peeled: ["2/0"],
    cut: { ...layout.cut, enabled: true, position: 80 },
    scan: { ...layout.scan, phase: 0.98 },
    sky: ["Daybreak", 0.1],
  };
  const shot = readShot(
    {
      keys: [
        { ...camera, curve: [0, 0, 1, 1] },
        { ...camera, scene },
      ],
    },
    42,
    layout
  );
  const [a, b] = shot.keys;
  assert.deepEqual(a.scene, layout);
  assert.deepEqual(readShot(JSON.parse(JSON.stringify(shot)), 42, layout), shot);
  assert.deepEqual(cameraAt(shot.keys, 1).scene, b.scene);
  const mid = cameraAt(shot.keys, 0.5).scene;
  assert.equal(mid.exposure, 1);
  assert.deepEqual(b.scene.drawing, scene.drawing);
  assert.equal(mid.drawing.pattern, "shadow");
  assert.equal(mid.drawing.angle, 9);
  assert.deepEqual(mid.drawing.rules.metal0, { angle: 20, pattern: "lines" });
  assert.deepEqual(mid.layers[0], ["1/0", true, "metal", "#808080", 0.5, 0.5, 1.7]);
  assert.equal(mid.layers[1][1], true);
  assert.deepEqual(mid.grid, layout.grid);
  assert.deepEqual(b.scene.grid, { studio: false, ocean: false, cube: false, none: false });
  assert.equal(b.scene.effect, "relief,technical,topography,ink");
  assert.deepEqual(b.scene.profile, scene.profile);
  assert.equal(mid.cut.enabled, false);
  assert.equal(mid.cut.position, 65);
  assert.equal(mid.scan.phase, 0.49);
  assert.ok(mid.sky[1] < 1e-12 || 1 - mid.sky[1] < 1e-12);
  assert.equal(b.scene.layers[1][1], false);
  assert.deepEqual(cameraAt(shot.keys, 0).scene, layout);
});

test("environments migrate from old links and stay independent of the material preset", async () => {
  const { readEnvironment } = await import("../apps/seamos/scene-state.js");
  const { readShot } = await import("../apps/seamos/movie.js");
  assert.equal(readEnvironment({ preset: "bryce" }), "ocean");
  assert.equal(readEnvironment({ preset: "chrome" }), "studio");
  for (const env of ["studio", "ocean", "none", "cube"]) assert.equal(readEnvironment({ preset: "ultraviolet", environment: env }), env);
  assert.equal(readShot().sunSpeed, 3);
  assert.equal(readShot({ duration: 4, effects: ["sun"] }).sunSpeed, 90);
  assert.equal(readShot({ duration: 4, effects: ["sun"], sunSpeed: 0 }).sunSpeed, 0);
});

test("sky and water recipes reproduce a shuffled look from a shared view", async () => {
  const { sharedSky, skyState, skyKey, randomSky, waterPreset, randomWater, sharedWater, defaultWater } = await import("../apps/seamos/bryce.js");
  const { paintSky } = await import("../apps/seamos/sky-worker.js");
  const named = sharedSky("Moonlit banks"),
    variant = randomSky(named);
  assert.equal(named.lab.moon, true);
  assert.deepEqual(skyState(sharedSky(...skyState(variant))), skyState(variant));
  assert.equal(skyKey(named), skyKey(sharedSky(named.name, 0.5)));
  const pixels = paintSky(variant.lab, 96, 48);
  assert.deepEqual(pixels, paintSky(sharedSky(...skyState(variant)).lab, 96, 48));
  assert.notDeepEqual(pixels, paintSky({ ...variant.lab, seed: variant.lab.seed + 1, low: 0.7 }, 96, 48));
  const water = randomWater(defaultWater);
  assert.deepEqual(sharedWater(water), water);
  assert.notDeepEqual(water, waterPreset(water.name));
});

test("night-sky details keep their angular positions and respect density, pixel size and cloud cover", async () => {
  const { nightCatalog, addNightLight } = await import("../apps/seamos/night-sky.js");
  const { paintSky } = await import("../apps/seamos/sky-worker.js");
  const lab = { seed: 417, night: 1, stars: 1, moon: false, elevation: 15, low: 0, high: 0, haze: 0 };
  const catalog = nightCatalog(lab);
  assert.deepEqual(catalog.data, nightCatalog({ ...lab, stars: 0.5 }).data);
  assert.equal(nightCatalog({ ...lab, night: 0 }), null);
  assert.deepEqual(paintSky(lab, 96, 48), paintSky({ ...lab, stars: 0 }, 96, 48));
  const row = 18,
    cols = Math.round(192 * Math.cos(((row + 0.5) * Math.PI) / 96));
  let col = 0;
  while (col < cols && catalog.data[(row * catalog.width + col) * 4 + 2] > 20) col++;
  assert.ok(col < cols);
  const i = (row * catalog.width + col) * 4;
  const u = (col + 0.12 + (0.76 * catalog.data[i]) / 255) / cols,
    lat = ((row + 0.12 + (0.76 * catalog.data[i + 1]) / 255) * Math.PI) / 96;
  const light = (c, longitude, latitude, pixel, cover = 1) => addNightLight([0, 0, 0], c, longitude, latitude, pixel, cover)[0];
  const peak = light(catalog, u, lat, 0.0003);
  assert.ok(peak > 0.35 && light(catalog, u, lat, 0.003) < peak);
  assert.ok(Math.abs(light(catalog, u + 1, lat, 0.0003) - peak) < 1e-9);
  assert.ok(light(catalog, u, lat + 0.003, 0.0003) < peak * 0.001);
  assert.equal(light(catalog, u, lat, 0.0003, 0), 0);
  assert.equal(light(catalog, u, -lat, 0.0003), 0);
  const lunar = nightCatalog({ ...lab, stars: 0, moon: true }, new Uint8Array(256 * 256 * 4).fill(180));
  const elev = (lab.elevation * Math.PI) / 180,
    moon = light(lunar, 0.179, elev, 0.001);
  assert.ok(moon > 0.9);
  assert.equal(light(lunar, u, lat, 0.001), 0);
  assert.equal(light(lunar, 0.179, elev + 0.02, 0.001), 0);
  assert.ok(Math.abs(light(lunar, 0.179, elev, 0.001, 0.3) - moon * 0.3) < 1e-9);
  assert.equal(light(lunar, 0.179, elev, 0.003), moon);
});

test("cube frame encloses the chip and drafting paper lines align across export tiles", async () => {
  const { frameBars, enclosureBounds } = await import("../apps/seamos/enclosure.js");
  const { styleFrame } = await import("../apps/seamos/postprocess.js");
  const { lo, hi, side } = enclosureBounds([8, 5], 2, 1.25);
  assert.equal(side, 10);
  assert.deepEqual(lo, [-5, -4, -5]);
  assert.deepEqual(hi, [5, 6, 5]);
  assert.equal(frameBars(lo, hi).length, 12);
  const raw = new Uint8ClampedArray(41 * 4).fill(130),
    heights = new Uint8Array(41).fill(170);
  const full = styleFrame(raw, 41, 1, "blueprint", heights, { x: 0, y: 6 });
  const tile = styleFrame(raw.slice(40), 31, 1, "blueprint", heights.slice(10), { x: 10, y: 6 });
  assert.deepEqual(full.slice(40), tile);
  assert.notEqual(tile[0], tile[40]);
  assert.notDeepEqual(styleFrame(raw, 41, 1, "topography", heights), styleFrame(raw, 41, 1, "topography", new Uint8Array(41)));
});

test("ground grids remember each environment and older switches affect only the studio floor", async () => {
  const { defaultGrid, readGrid, gridBand } = await import("../apps/seamos/ground-grid.js");
  assert.deepEqual(readGrid(true), defaultGrid);
  const grids = { studio: false, ocean: true, none: false, cube: true };
  assert.deepEqual(readGrid(JSON.parse(JSON.stringify(grids))), grids);
  assert.deepEqual(readGrid({ ocean: "yes" }, defaultGrid), defaultGrid);
  assert.equal(gridBand(2, 0.4), 1);
  assert.equal(gridBand(5, -3), 2);
  assert.equal(gridBand(0.5, 0.5), 0);
  assert.equal(gridBand(-2, 15.001), 0);
});

test("CPU exports draw ground grid lines through empty space and leave their gaps transparent", async (t) => {
  let frame,
    revision = 0;
  globalThis.self = {};
  globalThis.postMessage = (m) => {
    if (m.pixels) frame = m;
  };
  t.after(() => {
    delete globalThis.self;
    delete globalThis.postMessage;
  });
  await import("../apps/seamos/trace-worker.js?cpu-ground-grid");
  async function pixel(x, grid) {
    await self.onmessage({
      data: {
        type: "render",
        device: "cpu",
        revision: ++revision,
        width: 1,
        height: 1,
        samples: 1,
        tile: { x: 0, y: 0, fullWidth: 1, fullHeight: 1 },
        layers: [],
        floor: false,
        grid,
        // A narrow ray straight down at (x, 0.4) on the layout plane.
        matrix: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, x, 1, 0.4, 1],
        aspect: 1,
        fov: 0.01,
        exposure: 1,
        sunlight: "#ffffff",
      },
    });
    return [...frame.pixels];
  }
  const background = await pixel(0, false),
    minor = await pixel(1, true),
    major = await pixel(0, true);
  assert.deepEqual(await pixel(0.5, true), background);
  assert.notDeepEqual(minor, background);
  assert.ok(major[1] > minor[1] + 40);
});

test("the surface mask puts ink at the same world coordinates as the GPU texture, including clamped edges", async () => {
  const { sampleSurface, surfaceSize, readSurfaces, surfaceStyle } = await import("../apps/seamos/ground-surfaces.js");
  const mask = { width: 2, height: 2, data: Uint8Array.from([0, 204, 0, 255, 255, 204, 0, 255, 255, 102, 0, 255, 0, 204, 0, 255]) };
  const base = [0.2, 0.1, 0.1],
    ink = [0.8, 0.9, 0.5],
    [w, h] = surfaceSize;
  assert.deepEqual(sampleSurface(mask, -w / 2, -h / 2, base, ink), base);
  const at = (x, z) => sampleSurface(mask, x, z, base, ink).map((v) => Number(v.toFixed(4)));
  assert.deepEqual(at(w / 2, -h / 2), ink);
  assert.deepEqual(at(-w / 2, h / 2), [0.4, 0.45, 0.25]);
  assert.deepEqual(at(0, 0), [0.4375, 0.4375, 0.2625]);
  const preset = surfaceStyle("blueprint-green");
  assert.deepEqual(readSurfaces({ studio: { ...preset, base: "#00CC88", ink: "bogus" }, ocean: { preset: "unknown" } }), {
    studio: { ...preset, base: "#00cc88" },
  });
  assert.deepEqual(readSurfaces(undefined), {});
});

test("drafting marks vary with feature width and stay registered across tiled paper fades", async () => {
  const { defaultDrawing, hatchPatterns, readDrawing } = await import("../apps/seamos/drawing.js");
  const { drawShape, shapeReach } = await import("../apps/seamos/shape-effects.js");
  const { styleFrame } = await import("../apps/seamos/postprocess.js");
  const { imageTiles } = await import("../apps/seamos/image-export.js");
  const w = 67,
    h = 59;
  function paint(drawing, tile = { x: 0, y: 0, width: w, height: h, fullWidth: w, fullHeight: h }) {
    const { width, height } = tile;
    const packed = new Uint8Array(width * height * 4),
      heights = new Uint8Array(width * height);
    for (let i = 0; i < heights.length; i++) {
      const px = tile.x + (i % width),
        py = tile.y + Math.floor(i / width);
      if (((px > 5 && px < 10) || (px > 16 && px < 25) || (px > 29 && px < 63)) && py > 2 && py < 53) {
        packed.set([85, 128, 160, 119], i * 4);
        heights[i] = 85;
      }
    }
    const base = drawShape(packed, width, height, "technical", tile, drawing);
    return styleFrame(base, width, height, "technical", heights, tile, undefined, drawing);
  }
  assert.deepEqual(readDrawing({ angle: null, spacing: -1, paper: "bad", ink: 42, pattern: "__proto__" }), defaultDrawing);
  const styles = new Set();
  for (const pattern of Object.keys(hatchPatterns)) {
    const drawing = { ...defaultDrawing, pattern, angle: 32, spacing: 6, paper: "radial", first: "#ff8800", second: "#12042d" };
    const full = paint(drawing);
    styles.add(Buffer.from(full).toString("base64"));
    for (const tile of imageTiles(w, h, shapeReach + 1, 19)) {
      const part = paint(drawing, tile);
      for (let y = tile.top; y < tile.top + tile.h; y++) {
        const i = 4 * ((y - tile.y) * tile.width + tile.left - tile.x),
          j = 4 * (y * w + tile.left);
        assert.deepEqual(part.subarray(i, i + 4 * tile.w), full.subarray(j, j + 4 * tile.w));
      }
    }
  }
  assert.equal(styles.size, Object.keys(hatchPatterns).length);
  const heights = Uint8Array.of(0, 100, 0, 100),
    raw = new Uint8ClampedArray(16).fill(255);
  const paper = { ...defaultDrawing, paper: "fade", first: "#000000", second: "#ffffff" };
  assert.deepEqual(
    [...styleFrame(raw, 2, 2, "off", heights, null, undefined, paper)],
    [64, 64, 64, 255, 255, 255, 255, 255, 191, 191, 191, 255, 255, 255, 255, 255]
  );
});

test("4K 60 fps survives a movie settings round trip", async () => {
  const { readShot } = await import("../apps/seamos/movie.js");
  const { movieSize } = await import("../apps/seamos/export-frame.js");
  const shot = readShot({ fps: 60, size: 2160, renderer: "trace", quality: "high" });
  assert.equal(shot.fps, 60);
  assert.deepEqual(movieSize(shot.size), [3840, 2160]);
  assert.deepEqual(readShot(JSON.parse(JSON.stringify(shot))), shot);
});

test("hatch assignments survive a shared view and select the hit finish and chip-local face", async () => {
  const { defaultDrawing, readDrawing } = await import("../apps/seamos/drawing.js");
  const { penTable, penGroups, shuffleHatches } = await import("../apps/seamos/pen-hatches.js");
  const { writeHatchSurface } = await import("../apps/seamos/hatch-surface.js");
  const { drawShape } = await import("../apps/seamos/shape-effects.js");
  const { mapping, rules, ...legacy } = defaultDrawing;
  assert.equal(readDrawing(legacy).mapping, "uniform");
  for (const [mode, count] of [
    ["material", 4],
    ["face", 3],
    ["combined", 12],
  ]) {
    const settings = { ...defaultDrawing, mapping: mode };
    const random = { ...settings, rules: shuffleHatches(settings) };
    assert.equal(Object.keys(random.rules).length, count);
    assert.deepEqual(readDrawing(JSON.parse(JSON.stringify(random))), random);
    assert.equal(penTable(random).length, 12);
    assert.equal(new Set(penGroups(mode).map((g) => g.key)).size, count);
  }
  const bytes = new Uint8Array(4),
    second = new Uint8Array(4);
  writeHatchSurface(bytes, 0, 2, { x: -1, y: 0, z: 0 }, 1, 0.16, -2);
  writeHatchSurface(second, 0, 2, { x: 1, y: 0, z: 0 }, -4, 0.16, -2);
  assert.deepEqual(bytes, second);
  assert.equal(bytes[2] & 3, 2);
  assert.equal(bytes[3] & 3, 1);

  const w = 32,
    h = 24,
    packed = new Uint8Array(w * h * 4);
  for (let i = 0; i < packed.length; i += 4) packed.set([81, 128, 160, 119], i);
  function faceDrawing(material, normal, origin, drawing) {
    const surfaces = new Uint8Array(packed.length);
    for (let i = 0; i < w * h; i++) {
      const u = (i % w) * 0.035,
        v = Math.floor(i / w) * 0.035;
      writeHatchSurface(surfaces, i * 4, material, normal, u, v, u + v);
    }
    return drawShape(packed, w, h, "technical", origin, drawing, surfaces);
  }
  const top = { x: 0, y: 1, z: 0 },
    wall = { x: 0, y: 0, z: 1 };
  const base = faceDrawing(0, top, null, defaultDrawing);
  assert.deepEqual(base, faceDrawing(0, top, { x: 65, y: 13 }, defaultDrawing));
  const changed = readDrawing({ ...defaultDrawing, rules: { metal0: { pattern: "dashdot", angle: 81 } } });
  assert.notDeepEqual(base, faceDrawing(0, top, null, changed));
  assert.notDeepEqual(base, faceDrawing(2, top, null, defaultDrawing));
  assert.deepEqual(faceDrawing(0, wall, null, defaultDrawing), faceDrawing(0, wall, null, changed));
  assert.deepEqual(faceDrawing(2, top, null, defaultDrawing), faceDrawing(2, top, null, changed));
});

test("fitted pen sizes come from the mask footprint and neighboring placed polygons get stable strokes", async () => {
  const { polygonHatches, placedHatch } = await import("../apps/seamos/pen-polygons.js");
  const { fineMark } = await import("../apps/seamos/fine-hatch.js");
  const { readDrawing, defaultDrawing } = await import("../apps/seamos/drawing.js");
  const { drawShape } = await import("../apps/seamos/shape-effects.js");
  const { writeHatchSurface } = await import("../apps/seamos/hatch-surface.js");
  // Two rectangular wires of different widths, each with a roof and a base.
  const positions = [];
  for (const z of [0.1, 0.025])
    for (const y of [0, 1])
      for (const [x, v] of [
        [0, 0],
        [1, 0],
        [1, z],
        [0, z],
      ])
        positions.push(x, y, v);
  const codes = polygonHatches({ positions, spans: [8, 0, 0, 16, 0, 0] }, 3, 0);
  assert.ok(codes.slice(0, 8).every((v) => v === codes[0]));
  assert.notEqual(codes[0] & 255, codes[8] & 255);
  assert.ok(codes[8] >> 8 > codes[0] >> 8);
  assert.equal(placedHatch(codes[0], 0, 1), codes[0]);
  assert.notEqual(placedHatch(codes[0], 1, 1) & 255, codes[0] & 255);
  assert.equal(placedHatch(codes[0], 1, 2) >> 8, (codes[0] >> 8) - 12);
  for (const scale of [1, 8, 64]) {
    const marks = Array.from({ length: 200 }, (_, i) => fineMark("lines", i / scale, 0, 1 / scale, 1 / scale, 8, 1, 4, 0, 0));
    // Zooming 64x still leaves fine, individually resolved strokes.
    assert.ok(marks.filter((m, i) => m > 0.3 && (marks[i - 1] ?? 0) <= 0.3).length >= 19);
    assert.ok(marks.reduce((sum, m) => sum + m, 0) / marks.length < 0.17);
  }
  const w = 30,
    h = 20,
    packed = new Uint8Array(w * h * 4),
    surf = new Uint8Array(packed.length);
  function paint(code, drawing, tile) {
    const detail = new Uint8Array(packed.length);
    for (let i = 0; i < packed.length; i += 4) {
      packed.set([83, 128, 160, 119], i);
      writeHatchSurface(surf, i, 0, { x: 0, y: 1, z: 0 }, ((i / 4) % w) * 0.001, 0, Math.floor(i / 4 / w) * 0.001, detail, code);
    }
    return drawShape(packed, w, h, "technical", tile, drawing, surf, detail);
  }
  const next = placedHatch(codes[0], 1, 1),
    d = readDrawing({ ...defaultDrawing, spacing: 1.75, weight: 0.35, penSeed: 17 });
  assert.deepEqual(readDrawing(JSON.parse(JSON.stringify(d))), d);
  assert.deepEqual(paint(next, d), paint(next, d, { x: 30, y: 16 }));
  assert.notDeepEqual(paint(codes[0], d), paint(next, d));
  const uniformParts = { ...d, varyPen: false };
  assert.deepEqual(paint(codes[0], uniformParts), paint(next, uniformParts));
  assert.notDeepEqual(paint(next, d), paint(next, { ...d, penSeed: 61 }));
  const legacy = readDrawing({ mapping: "combined", pattern: "lines" });
  assert.equal(legacy.fitPen, false);
  assert.equal(legacy.varyPen, false);
});

test("scene history groups repeated states, preserves movie edits and resets safely during a pending restore", async () => {
  const { editHistory } = await import("../apps/seamos/edit-history.js");
  let scene = { keys: [] },
    buttons,
    resume;
  const history = editHistory(
    () => JSON.stringify(scene),
    async (target) => {
      if (resume === null)
        return new Promise((resolve) => {
          resume = resolve;
        });
      scene = target;
      return true;
    },
    (undo, redo) => {
      buttons = [undo, redo];
    }
  );
  history.reset();
  scene.keys.push({ spacing: 10 });
  history.record();
  scene.keys[0].spacing = 75;
  history.record();
  history.record();
  await history.step(-1);
  assert.deepEqual(scene.keys, [{ spacing: 10 }]);
  assert.deepEqual(buttons, [true, true]);
  await history.step(1);
  assert.equal(scene.keys[0].spacing, 75);
  await history.step(-1);
  scene.keys.push({ spacing: 25 });
  history.record();
  assert.deepEqual(buttons, [true, false]);
  resume = null;
  const uncompleted = history.step(-1);
  scene = { keys: [] };
  history.reset();
  resume(false);
  await uncompleted;
  assert.deepEqual(buttons, [false, false]);
  scene.keys.push({ spacing: 50 });
  history.record();
  await history.step(-1);
  assert.deepEqual(scene.keys, []);
});
