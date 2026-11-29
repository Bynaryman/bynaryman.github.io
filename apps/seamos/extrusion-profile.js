export const defaultProfile = { kind: "original", amount: 0.75 };
export function readProfile(value) {
  const kind = ["original", "taper", "rake"].includes(value?.kind) ? value.kind : "original";
  const amount = Number.isFinite(value?.amount) ? Math.min(1, Math.max(0, value.amount)) : defaultProfile.amount;
  return { kind, amount };
}

// The importer stores each polygon as matching rings, from bottom to top.
// Change only vertex positions so ownership, triangulation and instancing survive.
export function profilePositions(source, spans, { kind, amount }) {
  if (!amount || kind === "original") return source;
  const out = source.slice();
  for (let j = 0, start = 0; j < spans.length; j += 3) {
    const end = spans[j];
    let n = 0,
      sx = 0,
      sz = 0,
      minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    while (start + n < end && source[3 * (start + n) + 1] === 0) {
      const i = 3 * (start + n++),
        x = source[i],
        z = source[i + 2];
      sx += x;
      sz += z;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const cx = sx / n,
      cz = sz / n,
      w = maxX - minX,
      d = maxZ - minZ;
    if (n < 3 || w <= 0 || d <= 0) {
      start = end;
      continue;
    }
    let convex = true,
      sign = 0;
    if (kind === "taper")
      for (let k = 0; k < n; k++) {
        const a = 3 * (start + k),
          b = 3 * (start + ((k + 1) % n)),
          c = 3 * (start + ((k + 2) % n));
        const turn = (source[b] - source[a]) * (source[c + 2] - source[b + 2]) - (source[b + 2] - source[a + 2]) * (source[c] - source[b]);
        if (turn && sign && Math.sign(turn) !== sign) {
          convex = false;
          break;
        }
        if (turn) sign = Math.sign(turn);
      }
    for (let v = start + n; v < end; v++) {
      const i = 3 * v,
        x = source[i],
        h = source[i + 1],
        z = source[i + 2];
      if (kind === "rake") {
        const slope = w < d ? (x - minX) / w : (z - minZ) / d;
        out[i + 1] = h * (1 - 0.84 * amount * (1 - slope));
      } else if (convex) {
        // Homothetic rings remain nested in any convex footprint.
        const shrink = amount * 0.76 * h;
        out[i] = x + (cx - x) * shrink;
        out[i + 2] = z + (cz - z) * shrink;
      }
    }
    start = end;
  }
  return out;
}
