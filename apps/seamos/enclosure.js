export const cubeFinishes = {
  wire: { ior: 1, color: "#81b6cd" },
  glass: { ior: 1.51, color: "#bcdfea" },
  epoxy: { ior: 1.56, color: "#d9a058" },
  water: { ior: 1.333, color: "#78d2d7" },
};
export const defaultCube = { finish: "wire", size: 1.16, tint: cubeFinishes.wire.color, caustics: 0.65 };
export function readCube(value, base = defaultCube) {
  return {
    finish: Object.hasOwn(cubeFinishes, value?.finish) ? value.finish : base.finish,
    size: Number.isFinite(value?.size) && value.size >= 1.02 && value.size <= 2 ? value.size : base.size,
    tint: typeof value?.tint === "string" && /^#[0-9a-f]{6}$/i.test(value.tint) ? value.tint : base.tint,
    caustics: Number.isFinite(value?.caustics) && value.caustics >= 0 && value.caustics <= 1 ? value.caustics : base.caustics,
  };
}
export function enclosureBounds(footprint, height, size) {
  const side = Math.max(...footprint, height || 0) * size,
    half = side / 2,
    y = (height || 0) / 2;
  return { lo: [-half, y - half, -half], hi: [half, y + half, half], side, y };
}
export function frameBars(lo, hi) {
  const width = (hi[0] - lo[0]) * 0.003,
    bars = [];
  for (let axis = 0; axis < 3; axis++)
    for (let i = 0; i < 4; i++) {
      const a = [...lo],
        b = [...hi];
      for (let j = 1; j <= 2; j++) {
        const k = (axis + j) % 3,
          center = i & (1 << (j - 1)) ? hi[k] : lo[k];
        a[k] = center - width;
        b[k] = center + width;
      }
      bars.push([a, b]);
    }
  return bars;
}
// A projected ripple pattern approximates focused light on the chip.
export function caustic(x, y, z) {
  const u = x * 2.8 + 0.42 * y,
    v = z * 2.8 - 0.31 * y;
  const d = Math.abs(Math.sin(u + 0.8 * Math.sin(v)) + 0.78 * Math.sin(v + 0.7 * Math.cos(u * 1.17)));
  return Math.exp(-8 * d);
}
export const causticGLSL = `float caustic(vec3 p){
  vec2 q=p.xz*2.8+p.y*vec2(.42,-.31);
  return exp(-8.*abs(sin(q.x+.8*sin(q.y))+.78*sin(q.y+.7*cos(q.x*1.17))));
}`;
