// RGB stores one candidate star per angular cell (two offsets and a magnitude rank).
// Alpha holds an orthographic near-side projection of NASA SVS's CGI Moon Kit,
// from the LROC WAC mosaic (NASA/GSFC/Arizona State University), north up.
// https://svs.gsfc.nasa.gov/4720/
const size = 256,
  rows = 48,
  columns = 192,
  tau = 2 * Math.PI;
const moonRadius = 0.0145; // Angular radius in radians in the Bryce sky.
const clamp = (v) => Math.max(0, Math.min(1, v));
export function nightCatalog(lab, lunarImage) {
  if (!lab?.night || !(lab.moon || lab.stars)) return null;
  const data = new Uint8Array(size * size * 4);
  let seed = lab.seed >>> 0;
  function byte() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const i = 4 * (row * size + col);
      data[i] = byte();
      data[i + 1] = byte();
      data[i + 2] = byte();
    }
  }
  if (lunarImage) for (let i = 0; i < data.length; i += 4) data[i + 3] = lunarImage[i];
  return { width: size, height: size, data, settings: [lab.night, lab.stars, lab.moon ? (lab.elevation * Math.PI) / 180 : -1] };
}

// Average lunar albedo over the angular footprint of a pixel. Hardware uses
// the texture mip chain and CPU traces build the same levels on first use.
function lunarMips({ data }) {
  const levels = [Uint8Array.from({ length: size * size }, (_, i) => data[4 * i + 3])];
  for (let n = size / 2; n >= 1; n /= 2) {
    const prev = levels.at(-1);
    const next = new Uint8Array(n * n);
    for (let i = 0; i < next.length; i++) {
      const x = i % n,
        y = Math.floor(i / n),
        j = y * 4 * n + 2 * x;
      next[i] = Math.round((prev[j] + prev[j + 1] + prev[j + 2 * n] + prev[j + 2 * n + 1]) / 4);
    }
    levels.push(next);
  }
  return levels;
}
function lunarSample(level, u, v) {
  const n = Math.sqrt(level.length);
  const x = Math.min(n - 1, Math.max(0, u * n - 0.5)),
    y = Math.min(n - 1, Math.max(0, v * n - 0.5));
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const i = iy * n + ix,
    j = i + Number(ix < n - 1),
    k = iy < n - 1 ? n : 0;
  return ((1 - fy) * ((1 - fx) * level[i] + fx * level[j]) + fy * ((1 - fx) * level[i + k] + fx * level[j + k])) / 255;
}
const moonMipCache = new WeakMap();
function moonSample(catalog, x, y, pixel) {
  let levels = moonMipCache.get(catalog);
  if (!levels) {
    levels = lunarMips(catalog);
    moonMipCache.set(catalog, levels);
  }
  const lod = Math.min(levels.length - 1, Math.max(0, Math.log2((size * pixel) / (2 * moonRadius))));
  const base = Math.floor(lod),
    u = 0.5 + (0.5 * x) / moonRadius,
    v = 0.5 - (0.5 * y) / moonRadius;
  const a = lunarSample(levels[base], u, v);
  return a + (lod - base) * (lunarSample(levels[Math.ceil(lod)], u, v) - a);
}

// u wraps around the panorama, latitude is in radians, pixel is the angular
// width of an output pixel. Clouds attenuate the extra light in linear space.
export function addNightLight(rgb, catalog, u, lat, pixel, transmission) {
  if (!catalog || lat <= 0 || transmission <= 0) return rgb;
  const {
    data,
    settings: [night, density, elevation],
  } = catalog;
  u -= Math.floor(u);
  let moon = 0,
    coverage = 0;
  if (elevation >= 0 && Math.abs(lat - elevation) < moonRadius + pixel) {
    const lon = (u - 0.179) * tau;
    if (Math.cos(lon) > 0) {
      const c = Math.cos(lat),
        x = c * Math.sin(lon),
        y = Math.sin(lat) * Math.cos(elevation) - c * Math.cos(lon) * Math.sin(elevation);
      coverage = clamp(0.5 + (moonRadius - Math.hypot(x, y)) / pixel);
      if (coverage) moon = 1.5 * coverage * moonSample(catalog, x, y, pixel);
    }
  }
  const rowY = Math.min(rows - 0.00001, lat * ((2 * rows) / Math.PI)),
    row = Math.floor(rowY);
  const cols = Math.max(1, Math.round(columns * Math.cos(((row + 0.5) * Math.PI) / (2 * rows))));
  const colX = u * cols,
    col = Math.floor(colX),
    i = 4 * (row * size + col);
  const rank = data[i + 2] / 255;
  let star = 0;
  if (rank < density * 0.46 && coverage < 1) {
    const dx = ((colX - col - 0.12 - (0.76 * data[i]) / 255) * tau * Math.cos(lat)) / cols;
    const dy = ((rowY - row - 0.12 - (0.76 * data[i + 1]) / 255) * Math.PI) / (2 * rows);
    const magnitude = (1 - rank / 0.46) ** 6;
    const radius = 0.00026 + 0.00032 * magnitude;
    const variance = radius * radius + (0.41 * pixel) ** 2;
    star = (Math.exp((-0.5 * (dx * dx + dy * dy)) / variance) * radius * radius) / variance;
    star *= (0.15 + 2 * magnitude) * (1 - coverage) * Math.min(1, 0.04 + 3.5 * lat) * night;
  }
  const gain = night * transmission;
  const warmth = data[i] / 255;
  rgb[0] += gain * (moon + star * (0.79 + 0.21 * warmth));
  rgb[1] += gain * (0.96 * moon + 0.93 * star);
  rgb[2] += gain * (0.9 * moon + star * (1.04 - 0.22 * warmth));
  return rgb;
}

// Shared by the Three.js ocean and the WebGL ray tracer. Keep in step with
// addNightLight for CPU exports and machines that use software tracing.
export const nightGLSL = `
uniform sampler2D nightMap;
uniform vec3 nightSettings;
vec3 nightLight(vec3 rgb,float u,float lat,float pixel,float transmission) {
  if(nightSettings.x<=0. || lat<=0. || transmission<=0.)return rgb;
  u=fract(u);
  const float tau=6.28318530718, radius=${moonRadius}, rows=${rows}.0;
  float moon=0.,cover=0.,elev=nightSettings.z;
  if(elev>=0. && abs(lat-elev)<radius+pixel){
    float lon=(u-.179)*tau,c=cos(lat);
    if(cos(lon)>0.){
      vec2 p=vec2(c*sin(lon),sin(lat)*cos(elev)-c*cos(lon)*sin(elev));
      cover=clamp(.5+(radius-length(p))/pixel,0.,1.);
      if(cover>0.){
        float lod=max(0.,log2(${size}.0*pixel/(2.*radius)));
        moon=1.5*cover*textureLod(nightMap,vec2(.5)+p*vec2(.5,-.5)/radius,lod).a;
      }
    }
  }
  float rowY=min(rows-.00001,lat*rows*4./tau),row=floor(rowY);
  float cols=max(1.,floor(${columns}.0*cos((row+.5)*tau/(4.*rows))+.5));
  float colX=u*cols;
  vec3 cell=texelFetch(nightMap,ivec2(int(floor(colX)),int(row)),0).rgb;
  float star=0.;
  if(cell.b<nightSettings.y*.46 && cover<1.){
    vec2 d=(fract(vec2(colX,rowY))-.12-.76*cell.rg)*vec2(tau*cos(lat)/cols,tau/(4.*rows));
    float magnitude=pow(max(0.,1.-cell.b/.46),6.);
    float core=.00026+.00032*magnitude, variance=core*core+.41*.41*pixel*pixel;
    star=exp(-.5*dot(d,d)/variance)*core*core/variance;
    star*=(.15+2.*magnitude)*(1.-cover)*min(1.,.04+3.5*lat)*nightSettings.x;
  }
  return rgb+nightSettings.x*transmission*(moon*vec3(1.,.96,.90)+star*vec3(.79+.21*cell.r,.93,1.04-.22*cell.r));
}`;
