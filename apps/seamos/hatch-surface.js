// Layouts are normalized to ten units across. Four bytes carry the actual finish,
// dominant layout plane and two 14-bit local coordinates. The wall origin rides
// with its layer when the stack separates. No float render target is needed.
export const hatchScale = 40;
const quantize = (v) => Math.max(0, Math.min(16383, Math.round(v * 1024) + 8192));
export function writeHatchSurface(bytes, i, material, normal, x, localY, z) {
  const nx = Math.abs(normal.x),
    ny = Math.abs(normal.y),
    nz = Math.abs(normal.z);
  // Break ties consistently on diagonal walls as the camera moves.
  const dominant = Math.max(nx, ny, nz) * 0.999;
  const face = ny >= dominant ? 0 : nx >= dominant ? 1 : 2;
  const u = quantize(face === 1 ? z : x),
    v = quantize(face === 0 ? z : -localY);
  bytes[i] = u >> 6;
  bytes[i + 1] = v >> 6;
  bytes[i + 2] = ((u & 63) << 2) | material;
  bytes[i + 3] = ((v & 63) << 2) | face;
}
export const hatchSurfaceGLSL = `
vec4 hatchSurface(vec3 point,vec3 normal,int material){
  vec3 n=abs(normal);
  float dominant=max(n.y,max(n.x,n.z))*.999;
  int face=n.y>=dominant?0:n.x>=dominant?1:2;
  vec2 uv=face==0?point.xz:vec2(face==1?point.z:point.x,-point.y);
  ivec2 q=ivec2(clamp(floor(uv*1024.+.5)+8192.,0.,16383.));
  return vec4(q.x>>6,q.y>>6,((q.x&63)<<2)|material,((q.y&63)<<2)|face);
}`;
