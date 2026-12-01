import { defaultDrawing, hatchPatterns, rgbBytes } from "./drawing.js";
import { effectSettings } from "./view-effects.js";

// Each visible chip surface supplies stack height, camera-facing normal XY and
// inverse view depth. Zero height marks paper. Both renderers use the same bytes.
export const shapeReach = 8;
const palettes = {
  clayPaper: [229, 223, 211],
  clayShadow: [109, 78, 71],
  clayLight: [251, 226, 189],
  drawingPaper: [247, 245, 234],
};
const clamp = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a + (b - a) * t;

// Coordinates are in full-image pixels, with the origin at top left in both renderers.
const mod = (x, period) => x - period * Math.floor(x / period);
const stripe = (x, period, weight) => clamp(0.5 + weight / 2 - Math.abs(mod(x + period / 2, period) - period / 2));
function hatchMark(pattern, across, along, spacing, weight) {
  const stroke = stripe(across, spacing, weight);
  if (pattern === "cross") return Math.max(stroke, stripe(along, spacing, weight));
  if (pattern === "dots") return stroke * stripe(along, Math.max(3, spacing * 0.6), weight);
  const dash = mod(along, 2 * spacing);
  if (pattern === "dashes") return stroke * clamp(spacing + 0.5 - dash);
  if (pattern === "dashdot") return stroke * Math.max(clamp(spacing * 0.85 + 0.5 - dash), clamp(0.5 + weight / 2 - Math.abs(dash - 1.45 * spacing)));
  return stroke;
}
// Input is top-down RGBA, with normal Y pointing up in camera space.
export function drawShape(packed, width, height, style, tile, drawing = defaultDrawing) {
  const output = new Uint8ClampedArray(packed.length);
  const { relief, technical } = effectSettings(style);
  const paper = relief ? palettes.clayPaper : palettes.drawingPaper;
  const ink = rgbBytes(drawing.ink);
  const angle = (drawing.angle * Math.PI) / 180,
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const heightByte = packed[i],
        z = packed[i + 3] / 255;
      const nx = (packed[i + 1] * 2) / 255 - 1,
        ny = (packed[i + 2] * 2) / 255 - 1;
      const offset = (dx, dy) => 4 * (Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx)));
      let edge = 0,
        cavity = 0;
      for (const [dx, dy] of neighbors) {
        const j = offset(dx, dy);
        if (!packed[j]) {
          edge = 1;
          continue;
        }
        const crease = Math.hypot(packed[j + 1] - packed[i + 1], packed[j + 2] - packed[i + 2]) / 105;
        edge = Math.max(edge, clamp(crease), clamp(Math.abs(packed[j] - heightByte) / 45), clamp((Math.abs(packed[j + 3] / 255 - z) - 0.009) * 25));
      }
      for (const [dx, dy] of recessSamples) {
        const j = offset(dx, dy);
        if (packed[j]) cavity += clamp((packed[j + 3] / 255 - z) * 32 + (packed[j] - heightByte) / 95);
      }
      cavity /= recessSamples.length;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lit = clamp(0.47 - 0.36 * nx + 0.48 * ny + 0.31 * nz);
      let pen = 0;
      if (technical && heightByte) {
        let pattern = drawing.pattern;
        if (pattern === "adaptive") {
          const sameFace = (j) =>
            packed[j] !== 0 &&
            Math.abs(packed[j] - heightByte) <= 6 &&
            Math.abs(packed[j + 1] - packed[i + 1]) <= 24 &&
            Math.abs(packed[j + 2] - packed[i + 2]) <= 24 &&
            Math.abs(packed[j + 3] - packed[i + 3]) <= 6;
          const narrow = (r) => (!sameFace(offset(-r, 0)) && !sameFace(offset(r, 0))) || (!sameFace(offset(0, -r)) && !sameFace(offset(0, r)));
          pattern = narrow(3) ? "dots" : narrow(8) ? "dashes" : "lines";
        }
        const px = x + (tile?.x ?? 0),
          py = y + (tile?.y ?? 0);
        const hatch = hatchMark(pattern, py * cs - px * sn, px * cs + py * sn, drawing.spacing, drawing.weight);
        const strength = pattern === "shadow" ? 0.2 * clamp((0.74 - lit) * 3) : 0.58 + 0.24 * (1 - lit);
        pen = clamp(0.88 * edge + 0.15 * (1 - lit) + hatch * strength + 0.12 * cavity);
      }
      for (let k = 0; k < 3; k++) {
        const base = relief ? mix(palettes.clayShadow[k], palettes.clayLight[k], lit) * (1 - 0.33 * cavity - 0.075 * edge) : paper[k];
        output[i + k] = heightByte ? (technical ? mix(base, ink[k], pen) : base) : paper[k] * (1 - (relief ? 0.14 : 0.025) * cavity);
      }
      output[i + 3] = 255;
    }
  return output;
}
const neighbors = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const recessSamples = [
  [-2, -2],
  [-4, 0],
  [0, -4],
  [2, -2],
];
const glColor = (rgb) => "vec3(" + rgb.map((v) => v.toFixed(1)).join(",") + ")";
export const shapeGLSL = `
uniform int penMode;
uniform vec2 penDirection;
uniform float penSpacing, penWeight;
uniform vec3 penInk;
${Object.keys(hatchPatterns)
  .map((id, i) => `const int PEN_${id.toUpperCase()}=${i};`)
  .join("\n")}
float stripe(float x,float period){
  return clamp(.5+penWeight*.5-abs(mod(x+period*.5,period)-period*.5),0.,1.);
}
float hatchMark(int mode,vec2 p){
  float across=dot(p,vec2(-penDirection.y,penDirection.x)), along=dot(p,penDirection);
  float stroke=stripe(across,penSpacing);
  if(mode==PEN_CROSS)return max(stroke,stripe(along,penSpacing));
  if(mode==PEN_DOTS)return stroke*stripe(along,max(3.,penSpacing*.6));
  float dash=mod(along,2.*penSpacing);
  if(mode==PEN_DASHES)return stroke*clamp(penSpacing+.5-dash,0.,1.);
  if(mode==PEN_DASHDOT)return stroke*max(clamp(penSpacing*.85+.5-dash,0.,1.),clamp(.5+penWeight*.5-abs(dash-1.45*penSpacing),0.,1.));
  return stroke;
}
vec4 shapeAt(ivec2 p){
  return texelFetch(heights,clamp(p,ivec2(0),textureSize(heights,0)-ivec2(1)),0);
}
bool sameFace(ivec2 p,vec4 center){
  vec4 v=shapeAt(p);
  return v.r>0. && all(lessThanEqual(abs(v-center)*255.,vec4(6.01,24.01,24.01,6.01)));
}
bool narrow(ivec2 p,vec4 c,int r){
  return (!sameFace(p+ivec2(r,0),c) && !sameFace(p-ivec2(r,0),c)) || (!sameFace(p+ivec2(0,r),c) && !sameFace(p-ivec2(0,r),c));
}
vec3 shapeColor(ivec2 p,bool relief,bool technical) {
  vec4 c=shapeAt(p);
  float edge=0.,cavity=0.;
  const ivec2 nearby[4]=ivec2[4](${neighbors.map(([x, y]) => "ivec2(" + x + "," + -y + ")").join(",")});
  const ivec2 recess[4]=ivec2[4](${recessSamples.map(([x, y]) => "ivec2(" + x + "," + -y + ")").join(",")});
  for(int n=0;n<4;n++){
    vec4 v=shapeAt(p+nearby[n]);
    float change=max(length(v.gb-c.gb)*(255./105.),abs(v.r-c.r)*(255./45.));
    edge=max(edge,v.r==0.?1.:clamp(max(change,(abs(v.a-c.a)-.009)*25.),0.,1.));
    v=shapeAt(p+recess[n]);
    if(v.r>0.)cavity+=.25*clamp((v.a-c.a)*32.+(v.r-c.r)*(255./95.),0.,1.);
  }
  vec3 paper=relief?${glColor(palettes.clayPaper)}:${glColor(palettes.drawingPaper)};
  if(c.r==0.)return paper*(1.-(relief?.14:.025)*cavity)/255.;
  vec2 n=c.gb*2.-1.;
  float nz=sqrt(max(0.,1.-dot(n,n)));
  float lit=clamp(.47-.36*n.x+.48*n.y+.31*nz,0.,1.);
  vec3 base=relief?mix(${glColor(palettes.clayShadow)},${glColor(palettes.clayLight)},lit)*(1.-.33*cavity-.075*edge):paper;
  if(!technical)return base/255.;
  int y=textureSize(heights,0).y-1-p.y;
  int mode=penMode;
  if(mode==PEN_ADAPTIVE)mode=narrow(p,c,3)?PEN_DOTS:narrow(p,c,8)?PEN_DASHES:PEN_LINES;
  float hatch=hatchMark(mode,vec2(p.x,y));
  float strength=mode==PEN_SHADOW?.2*clamp((.74-lit)*3.,0.,1.):.58+.24*(1.-lit);
  float pen=clamp(.88*edge+.15*(1.-lit)+hatch*strength+.12*cavity,0.,1.);
  return mix(base/255.,penInk,pen);
}`;
