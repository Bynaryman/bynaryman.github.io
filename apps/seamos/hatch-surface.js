import { placedHatchGLSL } from "./pen-polygons.js";
// Layouts are normalized to ten units across. The first attachment carries the
// finish, plane and coarse UV. The second carries subpixel UV, polygon ID and
// width. Wall coordinates move with their layer when the stack separates.
export const hatchScale = 40;
const quantize = (v) => Math.max(0, Math.min(16383, Math.round(v * 1024) + 8192));
export function writeHatchSurface(bytes, i, material, normal, x, localY, z, detail, code = 0) {
  const nx = Math.abs(normal.x),
    ny = Math.abs(normal.y),
    nz = Math.abs(normal.z);
  // Break ties consistently on diagonal walls as the camera moves.
  const dominant = Math.max(nx, ny, nz) * 0.999;
  const face = ny >= dominant ? 0 : nx >= dominant ? 1 : 2;
  const a = face === 1 ? z : x,
    b = face === 0 ? z : -localY;
  const u = quantize(a),
    v = quantize(b);
  if (detail) {
    detail[i] = Math.round(255 * (a * 1024 - Math.round(a * 1024) + 0.5));
    detail[i + 1] = Math.round(255 * (b * 1024 - Math.round(b * 1024) + 0.5));
    detail[i + 2] = code & 255;
    detail[i + 3] = code >> 8;
  }
  bytes[i] = u >> 6;
  bytes[i + 1] = v >> 6;
  bytes[i + 2] = ((u & 63) << 2) | material;
  bytes[i + 3] = ((v & 63) << 2) | face;
}
export const hatchSurfaceGLSL = `
${placedHatchGLSL}
vec4 hatchSurface(vec3 point,vec3 normal,int material,int code,out vec4 detail){
  vec3 n=abs(normal);
  float dominant=max(n.y,max(n.x,n.z))*.999;
  int face=n.y>=dominant?0:n.x>=dominant?1:2;
  vec2 uv=face==0?point.xz:vec2(face==1?point.z:point.x,-point.y);
  detail=vec4(floor(fract(uv*1024.+.5)*255.+.5),float(code&255),float(code>>8));
  ivec2 q=ivec2(clamp(floor(uv*1024.+.5)+8192.,0.,16383.));
  return vec4(q.x>>6,q.y>>6,((q.x&63)<<2)|material,((q.y&63)<<2)|face);
}`;
