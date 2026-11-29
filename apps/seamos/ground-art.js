// Two-channel print masks. Geometry and graphics stay fixed as the palette changes.
const W = 960,
  H = 600,
  masks = new Map(),
  sent = new WeakMap();
const pigment = (amount, light = 1) => `rgb(${Math.round(255 * amount)},${Math.round(204 * light)},0)`;
function lines(c, segments, weight, width = 1) {
  c.strokeStyle = pigment(weight);
  c.lineWidth = width;
  c.beginPath();
  for (const [x, y, u, v] of segments) {
    c.moveTo(x, y);
    c.lineTo(u, v);
  }
  c.stroke();
}
function rect(c, x, y, w, h, weight, width = 1) {
  c.strokeStyle = pigment(weight);
  c.lineWidth = width;
  c.strokeRect(x, y, w, h);
}
function label(c, text, x, y, size = 12, weight = 0.95) {
  c.font = `600 ${size}px monospace`;
  c.fillStyle = pigment(weight);
  c.fillText(text, x, y);
}
function lattice(c, x, y, w, h, step, weight, width) {
  const marks = [];
  for (let i = 0; i <= w; i += step) marks.push([x + i, y, x + i, y + h]);
  for (let j = 0; j <= h; j += step) marks.push([x, y + j, x + w, y + j]);
  lines(c, marks, weight, width);
}
function cutting(c) {
  const x = 32,
    y = 28,
    w = 896,
    h = 544,
    step = 32;
  lattice(c, x, y, w, h, step / 2, 0.18, 0.68);
  lattice(c, x, y, w, h, step, 0.48, 1);
  rect(c, x, y, w, h, 0.88, 1.6);
  const ticks = [];
  for (let i = 0; i <= w; i += 4) {
    const len = i % 32 === 0 ? 8 : i % 16 === 0 ? 5 : 3;
    ticks.push([x + i, y - len, x + i, y], [x + i, y + h, x + i, y + h + len]);
  }
  for (let i = 0; i <= h; i += 4) {
    const len = i % 32 === 0 ? 8 : i % 16 === 0 ? 5 : 3;
    ticks.push([x - len, y + i, x, y + i], [x + w, y + i, x + w + len, y + i]);
  }
  lines(c, ticks, 0.78, 0.8);
  for (let i = 0; i <= 28; i += 2) {
    label(c, String(i), x + i * step - 4, y - 10, 10);
    label(c, String(i), x + i * step - 4, H - 8, 10);
  }
  for (let i = 0; i <= 16; i += 2) label(c, String(i), 5, y + (17 - i) * step + 3, 10);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  for (const angle of [30, 45, 60]) {
    const radians = (angle * Math.PI) / 180,
      dx = h / Math.tan(radians);
    lines(
      c,
      [
        [x, y + h, x + dx, y],
        [x + w, y + h, x + w - dx, y],
      ],
      0.67,
      1.35
    );
    const radius = angle === 45 ? 106 : 78;
    c.beginPath();
    c.arc(x, y + h, radius, -radians, 0);
    c.strokeStyle = pigment(0.6);
    c.lineWidth = 1;
    c.stroke();
    label(c, angle + "°", x + 130 * Math.cos(radians), y + h - 130 * Math.sin(radians) - 4, 13);
  }
  c.restore();
}
function blueprint(c) {
  const x = 25,
    y = 24,
    w = 910,
    h = 552;
  lattice(c, x, y, w, h, 24, 0.105, 0.65);
  rect(c, x, y, w, h, 0.94, 2.1);
  rect(c, x + 7, y + 7, w - 14, h - 14, 0.5, 0.9);
  const ticks = [];
  for (let i = 0; i < 8; i++) {
    const px = x + (i * w) / 8;
    ticks.push([px, y, px, y + 12], [px, y + h - 12, px, y + h]);
    label(c, String(i + 1), px + w / 16 - 4, 17, 11);
    label(c, String(i + 1), px + w / 16 - 4, H - 8, 11);
  }
  for (let i = 0; i < 4; i++) {
    const py = y + (i * h) / 4;
    ticks.push([x, py, x + 13, py], [x + w - 13, py, x + w, py]);
    label(c, "ABCD"[i], 9, py + h / 8, 12);
    label(c, "ABCD"[i], W - 17, py + h / 8, 12);
  }
  lines(c, ticks, 0.86, 1.3);
  const bx = 659,
    by = 503;
  c.fillStyle = pigment(0);
  c.fillRect(bx, by, 269, 66);
  rect(c, bx, by, 269, 66, 0.9, 1.5);
  lines(
    c,
    [
      [bx, by + 37, 928, by + 37],
      [835, 540, 835, 569],
    ],
    0.78,
    1
  );
  label(c, "LAYOUT PLAN", bx + 11, by + 25, 21);
  label(c, "SeaMOS", bx + 11, by + 56, 13);
  label(c, "SHEET 01", 845, by + 56, 12);
  // Registration targets at the edges of the drawing sheet.
  for (const [cx, cy] of [
    [65, 64],
    [895, 64],
    [65, 536],
  ]) {
    c.strokeStyle = pigment(0.85);
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(cx, cy, 7, 0, 2 * Math.PI);
    c.stroke();
    lines(
      c,
      [
        [cx - 13, cy, cx + 13, cy],
        [cx, cy - 13, cx, cy + 13],
      ],
      0.8
    );
  }
}
function pocket(c, x, y, w, h, r) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = pigment(0.01, 0.7);
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = pigment(0.07, 1.12);
  c.stroke();
  const shade = c.createLinearGradient(x, y, x, y + Math.min(h / 2, 12));
  shade.addColorStop(0, pigment(0.01, 0.59));
  shade.addColorStop(1, pigment(0.02, 0.89));
  c.beginPath();
  c.roundRect(x + 3, y + 3, w - 6, h - 6, Math.max(2, r - 2));
  c.fillStyle = shade;
  c.fill();
}
function silicone(c) {
  pocket(c, 13, 13, 934, 574, 16);
  pocket(c, 26, 103, 794, 461, 11);
  for (let i = 0; i < 6; i++) pocket(c, 28 + i * 131, 27, 120, 60, 7);
  for (let j = 0; j < 10; j++) for (let i = 0; i < 2; i++) pocket(c, 839 + 45 * i, 34 + 43 * j, 36, 34, 6);
  for (let j = 0; j < 7; j++) lines(c, [[839, 481 + j * 12, 925, 481 + j * 12]], 0.2, 3);
  for (let i = 0; i < 6; i++) label(c, String(i + 1).padStart(2, "0"), 35 + i * 131, 78, 12, 0.48);
}
function esd(c) {
  c.fillStyle = pigment(0.005, 0.84);
  for (let y = 5; y < H; y += 7)
    for (let x = 3 + (y % 2) * 3; x < W; x += 7) {
      c.fillRect(x, y, 1.4, 1.4);
    }
  rect(c, 17, 17, W - 34, H - 34, 0.18, 1.2);
  const x = 862,
    y = 60;
  c.fillStyle = pigment(0.85);
  c.beginPath();
  c.arc(x, y, 9, 0, 2 * Math.PI);
  c.fill();
  c.strokeStyle = pigment(0.75);
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 15, 0, 2 * Math.PI);
  c.stroke();
  lines(
    c,
    [
      [x, y + 16, x, y + 30],
      [x - 10, y + 30, x + 10, y + 30],
      [x - 7, y + 35, x + 7, y + 35],
      [x - 3, y + 40, x + 3, y + 40],
    ],
    0.9,
    2
  );
  label(c, "ESD", 32, 559, 28);
  label(c, "GROUND POINT", 805, 119, 13, 0.75);
}
function wood(c) {
  let seed = 73;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const boards = 5,
    span = H / boards;
  for (let j = 0; j < boards; j++) {
    const top = j * span,
      offset = random() * 9,
      knot = 125 + random() * 715;
    c.save();
    c.beginPath();
    c.rect(0, top, W, span);
    c.clip();
    c.fillStyle = pigment(0.06 + random() * 0.17);
    c.fillRect(0, top, W, span);
    for (let y = -12; y < span + 18; y += 1.8 + random() * 2.5) {
      c.strokeStyle = pigment(0.14 + random() * 0.37);
      c.lineWidth = 0.4 + random() * 1.4;
      c.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const bend =
          9 * Math.sin(x / 113 + offset + y * 0.008) +
          3 * Math.sin(x / 58 + offset) +
          18 * Math.exp(-((x - knot) ** 2) / 4000) * Math.tanh((y - span / 2) / 9);
        if (x === 0) c.moveTo(x, top + y + bend);
        else c.lineTo(x, top + y + bend);
      }
      c.stroke();
    }
    lines(c, [[0, top, W, top]], 0.67, 1.8);
    c.restore();
  }
}
const painters = { cutting, blueprint, silicone, esd, wood };
export function surfaceMask(pattern) {
  if (!masks.has(pattern)) {
    const canvas = document.createElement("canvas");
    canvas.width = 1536;
    canvas.height = 960;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.scale(canvas.width / W, canvas.height / H);
    ctx.fillStyle = pigment(0);
    ctx.fillRect(0, 0, W, H);
    painters[pattern](ctx);
    masks.set(pattern, { canvas, ctx });
  }
  return masks.get(pattern);
}
export function sendSurfaceMask(worker, pattern) {
  if (pattern === "grid") return;
  let known = sent.get(worker);
  if (!known) {
    known = new Set();
    sent.set(worker, known);
  }
  if (known.has(pattern)) return;
  const mask = surfaceMask(pattern),
    { canvas, ctx } = mask;
  mask.pixels ??= ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  worker.postMessage({ type: "surface-mask", pattern, mask: { width: canvas.width, height: canvas.height, data: mask.pixels } });
  known.add(pattern);
}
