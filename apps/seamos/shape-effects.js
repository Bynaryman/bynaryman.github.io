import { fineMark, fineHatchGLSL } from "./fine-hatch.js";
import { hatchPatterns, hatchMark, penTable } from "./pen-hatches.js";
import { hatchScale } from "./hatch-surface.js";
import { defaultDrawing, rgbBytes } from "./drawing.js";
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

const surfaceIndex = (s, i) => (s[i + 2] & 3) * 3 + (s[i + 3] & 3);
const surfaceU = (s, i) => ((s[i] << 6) + (s[i + 2] >> 2) - 8192) * (hatchScale / 1024);
const surfaceV = (s, i) => ((s[i + 1] << 6) + (s[i + 3] >> 2) - 8192) * (hatchScale / 1024);
const turns = [-60, -43, -27, -12, 12, 27, 43, 60].map((angle) => [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]);
const finePitch = Array.from({ length: 256 }, (_, size) => hatchScale * Math.min(0.0125, 0.65 * 2 ** (-size / 12)));
const residual = (byte) => (byte / 255 - 0.5) * (hatchScale / 1024);
// Input is top-down RGBA, with normal Y pointing up in camera space.
export function drawShape(packed, width, height, style, tile, drawing = defaultDrawing, surfaces, detail) {
  const output = new Uint8ClampedArray(packed.length);
  const { relief, technical } = effectSettings(style);
  const paper = relief ? palettes.clayPaper : palettes.drawingPaper;
  const ink = rgbBytes(drawing.ink);
  const grouped = surfaces && drawing.mapping !== "uniform";
  const table = penTable(grouped ? drawing : { ...drawing, mapping: "uniform" });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const heightByte = packed[i],
        z = packed[i + 3] / 255;
      const nx = (packed[i + 1] * 2) / 255 - 1,
        ny = (packed[i + 2] * 2) / 255 - 1;
      const offset = (dx, dy) => 4 * (Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx)));
      let silhouette = false,
        edge = 0,
        cavity = 0;
      for (const [dx, dy] of neighbors) {
        const j = offset(dx, dy);
        if (!packed[j]) {
          silhouette = true;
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
        const id = grouped ? surfaceIndex(surfaces, i) : 0;
        const rule = table[id];
        let pattern = rule.pattern;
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
        const fine = grouped && detail && drawing.fitPen,
          vary = grouped && detail && drawing.varyPen;
        const hash = vary ? ((detail[i + 2] ^ drawing.penSeed) * 157 + 47) & 255 : 0;
        const phaseX = vary ? ((hash & 15) + 0.5) / 16 : 0,
          phaseY = vary ? ((hash >> 4) + 0.5) / 16 : 0;
        let cs = rule.cos,
          sn = rule.sin;
        if (vary) {
          const [c, s] = turns[(hash ^ (hash >> 3)) & 7];
          cs = rule.cos * c - rule.sin * s;
          sn = rule.sin * c + rule.cos * s;
          if ((hash & 3) === 0 && pattern === "lines") pattern = hash & 4 ? "dashes" : "dashdot";
        }
        const px = grouped ? surfaceU(surfaces, i) + (fine ? residual(detail[i]) : 0) : x + (tile?.x ?? 0);
        const py = grouped ? surfaceV(surfaces, i) + (fine ? residual(detail[i + 1]) : 0) : y + (tile?.y ?? 0);
        const across = py * cs - px * sn,
          along = px * cs + py * sn;
        let da = 0,
          db = 0;
        if (grouped)
          for (const [dx, dy] of neighbors) {
            const j = offset(dx, dy);
            if (
              !packed[j] ||
              surfaceIndex(surfaces, j) !== id ||
              ((fine || vary) && (detail[i + 2] !== detail[j + 2] || detail[i + 3] !== detail[j + 3]))
            )
              continue;
            const du = surfaceU(surfaces, j) + (fine ? residual(detail[j]) : 0) - px,
              dv = surfaceV(surfaces, j) + (fine ? residual(detail[j + 1]) : 0) - py;
            da = Math.max(da, Math.abs(dv * cs - du * sn));
            db = Math.max(db, Math.abs(du * cs + dv * sn));
          }
        let hatch;
        if (fine) {
          hatch = fineMark(
            pattern,
            across,
            along,
            da,
            db,
            finePitch[detail[i + 3]] * drawing.spacing,
            drawing.weight,
            drawing.spacing,
            phaseX,
            phaseY
          );
        } else {
          hatch = hatchMark(pattern, across + phaseX * drawing.spacing, along + phaseY * drawing.spacing, drawing.spacing, drawing.weight);
          if (grouped) {
            const footprint = pattern === "lines" || pattern === "shadow" ? da : Math.max(da, db);
            const duty = Math.min(1, drawing.weight / drawing.spacing);
            const mean =
              pattern === "cross"
                ? duty * (2 - duty)
                : pattern === "dots"
                  ? (duty * drawing.weight) / Math.max(3, 0.6 * drawing.spacing)
                  : pattern === "dashes" || pattern === "dashdot"
                    ? duty * 0.5
                    : duty;
            hatch = mix(hatch, mean, clamp((2 * footprint) / drawing.spacing - 0.5));
          }
        }
        const strength = pattern === "shadow" ? 0.2 * clamp((0.74 - lit) * 3) : 0.58 + 0.24 * (1 - lit);
        // Dense wiring can put a crease on almost every pixel. Keep its silhouette
        // stronger than interior creases so the material hatches are still visible.
        const contour = grouped ? (silhouette ? 0.78 : 0.42) : 0.88;
        pen = clamp(contour * edge + 0.15 * (1 - lit) + hatch * strength + 0.12 * cavity);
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
uniform sampler2D surfaces;
uniform vec3 hatchStyles[12];
uniform bool grouped,fitPen,varyPen;
uniform int penSeed;
uniform sampler2D features;
ivec4 featureAt(ivec2 p){
  return ivec4(round(texelFetch(features,clamp(p,ivec2(0),textureSize(features,0)-ivec2(1)),0)*255.));
}
vec2 subpixelUV(ivec4 f){return (vec2(f.rg)/255.-.5)*(${hatchScale.toFixed(1)}/1024.);}
const vec2 turns[8]=vec2[8](${turns.map(([c, s]) => "vec2(" + c.toFixed(8) + "," + s.toFixed(8) + ")").join(",")});

ivec4 surfaceAt(ivec2 p){
  return ivec4(round(texelFetch(surfaces,clamp(p,ivec2(0),textureSize(surfaces,0)-ivec2(1)),0)*255.));
}
int surfaceIndex(ivec4 s){return (s.b&3)*3+(s.a&3);}
vec2 surfaceUV(ivec4 s){return (vec2((s.rg<<6)+(s.ba>>2))-8192.)*(${hatchScale.toFixed(1)}/1024.);}

uniform float penSpacing, penWeight;
uniform vec3 penInk;
${Object.keys(hatchPatterns)
  .map((id, i) => `const int PEN_${id.toUpperCase()}=${i};`)
  .join("\n")}
${fineHatchGLSL}
float stripe(float x,float period){
  return clamp(.5+penWeight*.5-abs(mod(x+period*.5,period)-period*.5),0.,1.);
}
float hatchMark(int mode,float across,float along){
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
  float edge=0.,cavity=0.;bool silhouette=false;
  const ivec2 nearby[4]=ivec2[4](${neighbors.map(([x, y]) => "ivec2(" + x + "," + -y + ")").join(",")});
  const ivec2 recess[4]=ivec2[4](${recessSamples.map(([x, y]) => "ivec2(" + x + "," + -y + ")").join(",")});
  for(int n=0;n<4;n++){
    vec4 v=shapeAt(p+nearby[n]);
    silhouette=silhouette || v.r==0.;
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
  ivec4 surface=surfaceAt(p);
  int id=grouped?surfaceIndex(surface):0;
  vec3 rule=hatchStyles[id];
  int mode=int(rule.x);
  if(mode==PEN_ADAPTIVE)mode=narrow(p,c,3)?PEN_DOTS:narrow(p,c,8)?PEN_DASHES:PEN_LINES;
  bool fine=grouped && fitPen, vary=grouped && varyPen;
  ivec4 feature=featureAt(p);
  vec2 phase=vec2(0),direction=rule.yz;
  if(vary){
    int hash=((feature.b^penSeed)*157+47)&255;
    vec2 t=turns[(hash^(hash>>3))&7];
    direction=mat2(t.x,t.y,-t.y,t.x)*direction;
    phase=(vec2(hash&15,hash>>4)+.5)/16.;
    if((hash&3)==0 && mode==PEN_LINES)mode=(hash&4)!=0?PEN_DASHES:PEN_DASHDOT;
  }
  vec2 pos=grouped?surfaceUV(surface):vec2(p.x,y);
  if(fine)pos+=subpixelUV(feature);
  vec2 perp=vec2(-direction.y,direction.x),xy=vec2(dot(pos,perp),dot(pos,direction)),dp=vec2(0);
  if(grouped)for(int k=0;k<4;k++){
    ivec2 q=p+nearby[k];ivec4 neighbor=surfaceAt(q);
    if(shapeAt(q).r==0. || surfaceIndex(neighbor)!=id)continue;
    ivec4 nf=featureAt(q);
    if((fine || vary) && any(notEqual(nf.ba,feature.ba)))continue;
    vec2 delta=surfaceUV(neighbor)-pos;
    if(fine)delta+=subpixelUV(nf);
    dp=max(dp,abs(vec2(dot(delta,perp),dot(delta,direction))));
  }
  float hatch;
  if(fine){
    float pitch=${hatchScale.toFixed(1)}*penSpacing*min(.0125,.65*exp2(-float(feature.a)/12.));
    hatch=fineMark(mode,xy,dp,pitch,phase);
  }else{
    xy+=phase*penSpacing;
    hatch=hatchMark(mode,xy.x,xy.y);
    if(grouped){
      float footprint=mode==PEN_LINES||mode==PEN_SHADOW?dp.x:max(dp.x,dp.y);
      float duty=min(1.,penWeight/penSpacing);
      float mean=mode==PEN_CROSS?duty*(2.-duty):mode==PEN_DOTS?duty*penWeight/max(3.,.6*penSpacing):
        mode==PEN_DASHES || mode==PEN_DASHDOT?duty*.5:duty;
      hatch=mix(hatch,mean,clamp(2.*footprint/penSpacing-.5,0.,1.));
    }
  }
  float strength=mode==PEN_SHADOW?.2*clamp((.74-lit)*3.,0.,1.):.58+.24*(1.-lit);
  float contour=grouped?(silhouette?.78:.42):.88;
  float pen=clamp(contour*edge+.15*(1.-lit)+hatch*strength+.12*cavity,0.,1.);
  return mix(base/255.,penInk,pen);
}`;
