export const defaultProfile = { taper: false, rake: false, taperStrength: 0.75, rakeStrength: 0.75 };
const strength = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.75);
export function readProfile(value) {
  // Older views stored one kind and one strength.
  return {
    taper: value?.taper === true || value?.kind === "taper",
    rake: value?.rake === true || value?.kind === "rake",
    taperStrength: strength(value?.taperStrength ?? (value?.kind === "taper" ? value.amount : undefined)),
    rakeStrength: strength(value?.rakeStrength ?? (value?.kind === "rake" ? value.amount : undefined)),
  };
}
export const activeProfile = (p) => (p.taper && p.taperStrength > 0) || (p.rake && p.rakeStrength > 0);

// The importer stores each polygon as matching rings, from bottom to top.
// Change only vertex positions so ownership, triangulation and instancing survive.
export function profilePositions(source, spans, profile) {
  const { taper, rake, taperStrength, rakeStrength } = readProfile(profile);
  if (!(taper && taperStrength) && !(rake && rakeStrength)) return source;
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
    if (taper && taperStrength)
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
      if (rake) {
        const slope = w < d ? (x - minX) / w : (z - minZ) / d;
        out[i + 1] = h * (1 - 0.84 * rakeStrength * (1 - slope));
      }
      if (taper && convex) {
        // Homothetic rings remain nested in any convex footprint.
        const shrink = taperStrength * 0.76 * h;
        out[i] = x + (cx - x) * shrink;
        out[i + 2] = z + (cz - z) * shrink;
      }
    }
    start = end;
  }
  return out;
}
