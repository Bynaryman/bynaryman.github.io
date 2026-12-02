import { placedHatchGLSL } from "./pen-polygons.js";
import { hatchPatterns, penTable } from "./pen-hatches.js";
import { hatchSurfaceGLSL } from "./hatch-surface.js";
import { defaultDrawing, paperModes } from "./drawing.js";
import { defaultHeatmap, heatmapBytes } from "./heatmap.js";
import { shapeGLSL } from "./shape-effects.js";
import { colorEffects, effectSettings } from "./view-effects.js";
// Differences between neighboring pixels reveal mask boundaries at a fixed
// screen-space cost. Work on the displayed colors, including glass and ocean.
import { Texture, WebGLRenderTarget, Scene, PlaneGeometry, Mesh, ShaderMaterial, Vector2, Vector3, Color, DoubleSide } from "./lib/graphics.js";

export class PreviewEffect {
  constructor() {
    this.target = new WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.heightTarget = new WebGLRenderTarget(1, 1, { count: 3 });
    this.clearColor = new Color();
    this.heightMaterial = new ShaderMaterial({
      side: DoubleSide,
      uniforms: {
        stackRange: { value: new Vector2() },
        focus: { value: 1 },
        penMaterial: { value: 0 },
        cutNormal: { value: new Vector3() },
        cutOffset: { value: 0 },
      },
      vertexShader: `
        ${placedHatchGLSL}
        attribute float hatchInfo;
        flat varying int hatchCode;
        uniform vec3 cutNormal;
        uniform float cutOffset;
        varying float height, cutDistance;
        varying vec3 eye, layerPoint;
        void main(){
          vec4 p=vec4(position,1.);
          hatchCode=int(hatchInfo);
          #ifdef USE_INSTANCING
            p=instanceMatrix*p;
            hatchCode=placedHatch(hatchCode,gl_InstanceID,length(instanceMatrix[0].xz));
          #endif
          p=modelMatrix*p;
          layerPoint=p.xyz-vec3(0.,modelMatrix[3].y,0.);
          height=p.y;
          // A cap lies exactly on the world-space plane at all three vertices.
          cutDistance=dot(cutNormal,p.xyz)+cutOffset;
          vec4 mv=viewMatrix*p;
          eye=mv.xyz;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `
        varying float height,cutDistance;
        varying vec3 eye, layerPoint;
        uniform int penMaterial;
        flat varying int hatchCode;
        layout(location=2) out vec4 featureData;
        layout(location=1) out vec4 surfaceData;
        ${hatchSurfaceGLSL}
        uniform float focus;
        uniform vec2 stackRange;
        void main(){
          vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
          vec3 localNormal=cross(dFdx(layerPoint),dFdy(layerPoint));
          if(cutDistance<0.)discard;
          vec4 detail;
          surfaceData=hatchSurface(layerPoint,localNormal,penMaterial,hatchCode,detail)/255.;
          featureData=detail/255.;
          float h=1.+254.*clamp((height-stackRange.x)*stackRange.y,0.,1.);
          gl_FragColor=vec4(h/255.,n.xy*.5+.5,focus/(focus-eye.z));
        }`,
    });
    this.heightMaterial.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
      this.heightMaterial.uniforms.penMaterial.value = object.material.userData.penMaterial;
      this.heightMaterial.uniformsNeedUpdate = true;
    };
    this.scene = new Scene();
    const vertexShader = "varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}";
    this.shapeMaterial = new ShaderMaterial({
      uniforms: {
        heights: { value: this.heightTarget.texture },
        relief: { value: false },
        technical: { value: false },
        surfaces: { value: this.heightTarget.textures[1] },
        features: { value: this.heightTarget.textures[2] },
        fitPen: { value: true },
        varyPen: { value: true },
        penSeed: { value: 0 },
        grouped: { value: false },
        hatchStyles: { value: new Float32Array(36) },
        penSpacing: { value: 4 },
        penWeight: { value: 1 },
        penInk: { value: new Color() },
      },
      vertexShader,
      fragmentShader: `
        uniform sampler2D heights; uniform bool relief,technical;
        ${shapeGLSL}
        void main(){gl_FragColor=vec4(shapeColor(ivec2(gl_FragCoord.xy),relief,technical),1.);}`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.material = new ShaderMaterial({
      uniforms: {
        frame: { value: this.target.texture },
        stepUV: { value: new Vector2() },
        style: { value: 0 },
        ink: { value: false },
        shaped: { value: false },
        ramp: { value: null },
        paperMode: { value: 0 },
        paperFirst: { value: new Color() },
        paperSecond: { value: new Color() },
        heights: { value: this.heightTarget.texture },
        scanning: { value: false },
        center: { value: 0 },
        band: { value: new Color() },
        trail: { value: new Color() },
      },
      vertexShader,
      fragmentShader: `
        varying vec2 coord; uniform sampler2D frame; uniform vec2 stepUV; uniform int style; uniform bool scanning,ink,shaped;
        uniform int paperMode; uniform vec3 paperFirst,paperSecond;
        uniform sampler2D heights,ramp; uniform float center; uniform vec3 band,trail;
        const int BLUEPRINT=${colorEffects.indexOf("blueprint")}, TOPOGRAPHY=${colorEffects.indexOf("topography")}, DUOTONE=${colorEffects.indexOf(
          "duotone"
        )};
        void main(){
          if(paperMode>0 && texelFetch(heights,ivec2(gl_FragCoord.xy),0).r==0.){
            float t=0.;
            if(paperMode==${paperModes.indexOf("fade")})t=1.-coord.y;
            if(paperMode==${paperModes.indexOf("radial")})t=min(1.,2.*length((coord-.5)/stepUV)*max(stepUV.x,stepUV.y));
            gl_FragColor=vec4(mix(paperFirst,paperSecond,t),1.);
            return;
          }
          vec3 c=texture2D(frame,coord).rgb;
          float edge=0.;
          if(ink || style==BLUEPRINT){
          vec3 dx=texture2D(frame,coord+vec2(stepUV.x,0.)).rgb-texture2D(frame,coord-vec2(stepUV.x,0.)).rgb;
          vec3 dy=texture2D(frame,coord+vec2(0.,stepUV.y)).rgb-texture2D(frame,coord-vec2(0.,stepUV.y)).rgb;
          vec3 d=max(abs(dx),abs(dy)); edge=smoothstep(0.045,0.38,max(d.r,max(d.g,d.b)));
          }
          float light=dot(c,vec3(0.2126,0.7152,0.0722));
          vec3 rgb=c;
          if(style==DUOTONE)rgb=mix(vec3(19,25,61),vec3(255,189,117),smoothstep(0.,1.,light))/255.;
          if(style==BLUEPRINT || style==TOPOGRAPHY){
            float h=texture2D(heights,coord).r;
            vec2 u=vec2(stepUV.x,0.), v=vec2(0.,stepUV.y);
            float boundary=min(1.,max(abs(texture2D(heights,coord+u).r-texture2D(heights,coord-u).r),
              abs(texture2D(heights,coord+v).r-texture2D(heights,coord-v).r))*255./12.);
            if(ink)edge=max(edge,boundary);
            if(style==BLUEPRINT){
              vec2 px=floor(vec2(gl_FragCoord.x,1./stepUV.y-gl_FragCoord.y));
              float paper=min(mod(px.x,20.),mod(px.y,20.))<.5?7.:0.;
              vec3 fill=vec3(7,27,58)+vec3(.3,.75,1.)*(h*34.+paper+18.*light);
              float neighbor=min(texture2D(heights,coord-u).r,texture2D(heights,coord+v).r);
              float contour=clamp((h-neighbor)*6.5,0.,1.)*(neighbor==0.?.95:.72);
              rgb=mix(fill,vec3(156,235,255),max(edge*(h==0.?.26:.34),contour))/255.;
            }else{
              vec3 tint=texelFetch(ramp,ivec2(int(floor(h*255.+.5)),0),0).rgb;
              rgb=h>0.?tint*(shaped?.3+.7*light:.88+.12*light)*(1.-.18*boundary):(vec3(15,21,27)+26.*light)/255.;
            }
          }
          if(ink)rgb*=1.-.85*edge;
          if(scanning) {
            float id=texelFetch(heights,ivec2(gl_FragCoord.xy),0).r*255.;
            if(id>0.5){
              float d=center-(id-1.)/254.;
              float core=max(0.,1.-abs(d)/0.09);
              float tail=max(0.,1.-abs(d-0.08)/0.15)*(1.-core);
              float a=core*0.84,b=tail*0.46;
              rgb=rgb*(1.-a-b)+band*a+trail*b;
            }
          }
          gl_FragColor=vec4(rgb,1.);
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  captureColor(renderer) {
    const { width, height } = renderer.domElement;
    if (!width || !height) return;
    this.target.setSize(width, height);
    renderer.initRenderTarget(this.target);
    renderer.copyFramebufferToTexture(this.target.texture);
    this.material.uniforms.stepUV.value.set(1 / width, 1 / height);
  }
  captureGeometry(renderer, world, camera, range, planes, focus) {
    const { width, height } = renderer.domElement;
    this.material.uniforms.stepUV.value.set(1 / width, 1 / height);
    this.heightMaterial.uniforms.focus.value = focus;
    this.heightTarget.setSize(width, height);
    this.shapeDirty = true;
    const background = world.background,
      override = world.overrideMaterial,
      mask = camera.layers.mask;
    const alpha = renderer.getClearAlpha(),
      shadows = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(this.clearColor);
    try {
      world.background = null;
      const geometry = this.heightMaterial.uniforms;
      if (planes?.length) geometry.cutNormal.value.copy(planes[0].normal);
      else geometry.cutNormal.value.set(0, 0, 0);
      geometry.cutOffset.value = planes?.[0].constant ?? 0;
      world.overrideMaterial = this.heightMaterial;
      this.heightMaterial.uniforms.stackRange.value.fromArray(range);
      renderer.shadowMap.autoUpdate = false;
      camera.layers.set(1);
      renderer.setRenderTarget(this.heightTarget);
      renderer.setClearColor(0, 0);
      renderer.render(world, camera);
    } finally {
      renderer.setRenderTarget(null);
      renderer.setClearColor(this.clearColor, alpha);
      renderer.shadowMap.autoUpdate = shadows;
      camera.layers.mask = mask;
      world.background = background;
      world.overrideMaterial = override;
    }
  }
  draw(renderer, camera, effect, scan, phase, heatmap = defaultHeatmap, drawing = defaultDrawing) {
    const u = this.material.uniforms;
    const { color, relief, technical, ink } = effectSettings(effect);
    const shaped = relief || technical;
    if (shaped) {
      this.shapeTarget ??= new WebGLRenderTarget(1, 1, { depthBuffer: false });
      const shading = this.shapeMaterial.uniforms;
      const penChanged =
        technical &&
        ["pattern", "angle", "spacing", "weight", "ink", "mapping", "rules", "fitPen", "varyPen", "penSeed"].some(
          (k) => this.lastPen?.[k] !== drawing[k]
        );
      if (this.shapeDirty || penChanged || shading.relief.value !== relief || shading.technical.value !== technical) {
        this.shapeTarget.setSize(this.heightTarget.width, this.heightTarget.height);
        shading.relief.value = relief;
        shading.technical.value = technical;
        this.lastPen = drawing;
        shading.grouped.value = drawing.mapping !== "uniform";
        for (const [i, rule] of penTable(drawing).entries())
          shading.hatchStyles.value.set([Object.keys(hatchPatterns).indexOf(rule.pattern), rule.cos, rule.sin], 3 * i);
        shading.fitPen.value = drawing.fitPen;
        shading.varyPen.value = drawing.varyPen;
        shading.penSeed.value = drawing.penSeed;
        shading.penSpacing.value = drawing.spacing;
        shading.penWeight.value = drawing.weight;
        shading.penInk.value.set(drawing.ink).convertLinearToSRGB();
        const destination = renderer.getRenderTarget();
        try {
          this.quad.material = this.shapeMaterial;
          renderer.setRenderTarget(this.shapeTarget);
          renderer.render(this.scene, camera);
          this.shapeDirty = false;
        } finally {
          renderer.setRenderTarget(destination);
          this.quad.material = this.material;
        }
      }
    }
    u.frame.value = shaped ? this.shapeTarget.texture : this.target.texture;
    u.shaped.value = shaped;
    u.ink.value = ink;
    if (color === "topography" && this.heatmap !== heatmap) {
      u.ramp.value?.dispose();
      const pixels = heatmapBytes(heatmap);
      const texture = new Texture(new ImageData(new Uint8ClampedArray(pixels.buffer), 256, 1));
      texture.generateMipmaps = false;
      // Keep the texture complete with a non-mipmapped minification filter.
      texture.minFilter = texture.magFilter;
      texture.needsUpdate = true;
      u.ramp.value = texture;
      this.heatmap = heatmap;
    }
    u.paperMode.value = paperModes.indexOf(drawing.paper);
    u.paperFirst.value.set(drawing.first).convertLinearToSRGB();
    u.paperSecond.value.set(drawing.second).convertLinearToSRGB();
    u.style.value = colorEffects.indexOf(color);
    u.scanning.value = scan.enabled;
    u.center.value = phase * 1.32 - 0.09;
    u.band.value.set(scan.band).convertLinearToSRGB();
    u.trail.value.set(scan.trail).convertLinearToSRGB();
    renderer.render(this.scene, camera);
  }
}
