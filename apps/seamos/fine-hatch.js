// Filter a periodic pulse over the projected width of one pixel. In a close-up
// this gives the nib a crisp edge. Distant, subpixel marks average into a tint.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function pulse(t, width, span) {
  t = t - Math.floor(t) + width * 0.5;
  const f = Math.max(0.001, span),
    lo = t - f * 0.5,
    hi = t + f * 0.5;
  return ((Math.floor(hi) - Math.floor(lo)) * width + Math.min(width, hi - Math.floor(hi)) - Math.min(width, lo - Math.floor(lo))) / f;
}
function filteredMark(pattern, across, along, da, db, pitch, weight, phaseX, phaseY) {
  const u = across / pitch + phaseX,
    v = along / pitch + phaseY,
    du = da / pitch,
    dv = db / pitch;
  const line = pulse(u, weight, du);
  if (pattern === "cross") return line + (1 - line) * pulse(v, weight, dv);
  if (pattern === "dots") return line * pulse(v * 1.6, weight * 1.6, dv * 1.6);
  if (pattern === "dashes") return line * pulse(v * 0.5, 0.53, dv * 0.5);
  if (pattern === "dashdot") return line * (pulse(v * 0.5, 0.36, dv * 0.5) + pulse(v * 0.5 - 0.5, weight * 0.5, dv * 0.5));
  return line;
}
export function fineMark(pattern, across, along, da, db, pitch, weight, spacing, phaseX, phaseY) {
  const duty = clamp(weight * 0.13, 0.035, 0.42);
  if (da + db === 0) return filteredMark(pattern, 0, 0, pitch * 16, pitch * 16, pitch, duty, 0, 0);
  // Add subdivisions as a wire fills the frame. Blend neighboring levels so
  // the existing surface-anchored marks stay put during zooms and movie shots.
  const pixel = Math.max(da, 0.16 * db, 0.000001);
  const lod = clamp(Math.log2(pitch / (pixel * (4 + spacing))), 0, 18),
    level = Math.floor(lod);
  const p = pitch / 2 ** level;
  const a = filteredMark(pattern, across, along, da, db, p, duty, phaseX, phaseY);
  if (level === lod) return a;
  const b = filteredMark(pattern, across, along, da, db, p * 0.5, duty, phaseX, phaseY);
  const t = lod - level;
  return a + (b - a) * t * t * (3 - 2 * t);
}
export const fineHatchGLSL = `
float hatchPulse(float t,float width,float span){
  t=fract(t)+width*.5;
  float f=max(.001,span),lo=t-f*.5,hi=t+f*.5;
  return ((floor(hi)-floor(lo))*width+min(width,fract(hi))-min(width,fract(lo)))/f;
}
float filteredMark(int mode,vec2 pos,vec2 dp,float pitch,float weight,vec2 phase){
  vec2 q=pos/pitch+phase,f=dp/pitch;
  float line=hatchPulse(q.x,weight,f.x);
  if(mode==PEN_CROSS)return line+(1.-line)*hatchPulse(q.y,weight,f.y);
  if(mode==PEN_DOTS)return line*hatchPulse(q.y*1.6,weight*1.6,f.y*1.6);
  if(mode==PEN_DASHES)return line*hatchPulse(q.y*.5,.53,f.y*.5);
  if(mode==PEN_DASHDOT)return line*(hatchPulse(q.y*.5,.36,f.y*.5)+hatchPulse(q.y*.5-.5,weight*.5,f.y*.5));
  return line;
}
float fineMark(int mode,vec2 pos,vec2 dp,float pitch,vec2 phase){
  float duty=clamp(penWeight*.13,.035,.42);
  if(dp.x+dp.y==0.)return filteredMark(mode,vec2(0),vec2(pitch*16.),pitch,duty,vec2(0));
  float pixel=max(max(dp.x,.16*dp.y),.000001);
  float lod=clamp(log2(pitch/(pixel*(4.+penSpacing))),0.,18.), p=pitch*exp2(-floor(lod));
  float a=filteredMark(mode,pos,dp,p,duty,phase);
  if(fract(lod)==0.)return a;
  return mix(a,filteredMark(mode,pos,dp,p*.5,duty,phase),smoothstep(0.,1.,fract(lod)));
}`;
