// One ID and one width per original mask polygon, shared by its roof, bevels
// and walls. Area/perimeter also gives a useful width for diagonal or bent wires.
export function polygonHatches(part, layer, partIndex) {
  const { positions: p, spans } = part,
    codes = new Uint16Array(p.length / 3);
  for (let j = 0, start = 0; j < spans.length; j += 3) {
    const end = spans[j];
    let last = start;
    while (last + 1 < end && p[(last + 1) * 3 + 1] === 0) last++;
    let area = 0,
      perimeter = 0,
      previous = last * 3;
    for (let v = start; v <= last; v++) {
      const i = v * 3;
      area += p[previous] * p[i + 2] - p[i] * p[previous + 2];
      perimeter += Math.hypot(p[i] - p[previous], p[i + 2] - p[previous + 2]);
      previous = i;
    }
    const width = Math.abs(area) / perimeter || 10;
    const size = Math.max(0, Math.min(255, Math.round(12 * Math.log2(10 / width))));
    const key = (Math.imul(j / 3, 109) + Math.imul(layer, 59) + Math.imul(partIndex, 151)) & 255;
    codes.fill(size * 256 + key, start, end);
    start = end;
  }
  return codes;
}
export function placedHatch(code, instance, scale) {
  const size = Math.max(0, Math.min(255, (code >> 8) - Math.round(12 * Math.log2(scale))));
  return 256 * size + ((code + 73 * instance) & 255);
}
export const placedHatchGLSL = `
int placedHatch(int code,int instance,float scale){
  int size=clamp((code>>8)-int(floor(12.*log2(scale)+.5)),0,255);
  return size*256+((code+73*(instance&255))&255);
}`;
