import { Vector3 } from "./lib/graphics.js";
// A separate transparent pass keeps a completed path trace intact while logic changes.
// Rectangles are in layout coordinates. They intentionally remain visible through upper materials.
export class SignalOverlay {
  constructor(canvas, vp) {
    this.canvas = canvas;
    this.vp = vp;
    this.groups = [];
    this.visible = false;
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.gl = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.init();
      this.upload();
      this.draw();
    });
  }
  init() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw Error("3D signal highlights require WebGL2.");
    this.gl = gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [
        gl.VERTEX_SHADER,
        `#version 300 es
      layout(location=0) in vec4 box;layout(location=1) in float net;
      uniform mat4 camera;uniform float height;uniform sampler2D colors;uniform int texWidth;
      flat out vec4 tint;out vec2 chip;
      void main(){
        int id=int(net);tint=texelFetch(colors,ivec2(id%texWidth,id/texWidth),0);
        chip=mix(box.xy,box.zw,vec2(gl_VertexID&1,gl_VertexID>>1));
        gl_Position=camera*vec4(chip.x,height,chip.y,1.);
      }`,
      ],
      [
        gl.FRAGMENT_SHADER,
        `#version 300 es
      precision highp float;flat in vec4 tint;in vec2 chip;uniform vec3 clip;out vec4 c;
      void main(){if(tint.a==0. || dot(clip.xy,chip)>clip.z)discard;c=tint;}`,
      ],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    this.uniforms = Object.fromEntries(["camera", "height", "colors", "texWidth", "clip"].map((k) => [k, gl.getUniformLocation(program, k)]));
    gl.useProgram(program);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.dirty = true;
  }
  setGroups(groups) {
    this.release();
    this.groups = groups;
    if (!this.gl) this.init();
    this.upload();
  }
  upload() {
    const gl = this.gl;
    this.buffers = this.groups.map(({ data }) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return b;
    });
  }
  release() {
    for (const b of this.buffers ?? []) this.gl?.deleteBuffer(b);
    this.buffers = [];
    this.groups = [];
  }
  setColors(colors) {
    this.colors = colors;
    this.dirty = true;
    this.draw();
  }
  draw(camera = this.vp.displayCamera(), width = this.vp.canvas.width, height = this.vp.canvas.height) {
    const gl = this.gl,
      canvas = this.canvas,
      vp = this.vp;
    canvas.hidden = !this.visible || !gl || !this.colors || !this.groups.length;
    if (canvas.hidden) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (vp.section?.empty) return;
    const u = this.uniforms;
    if (this.dirty) {
      const count = this.colors.length / 4,
        w = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), count),
        h = Math.ceil(count / w);
      if (!w) return;
      let bytes = this.colors;
      if (bytes.length !== w * h * 4) {
        bytes = new Uint8Array(w * h * 4);
        bytes.set(this.colors);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.uniform1i(u.texWidth, w);
      this.dirty = false;
    }
    camera.updateMatrixWorld();
    const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
    gl.uniformMatrix4fv(u.camera, false, m.elements);
    const cut = vp.section;
    gl.uniform3f(u.clip, cut?.axis === 0 ? 1 : 0, cut?.axis === 2 ? 1 : 0, cut?.cutAt ?? 1);
    for (const [i, group] of this.groups.entries()) {
      const layer = vp.layers.find((l) => l.key === group.key);
      if (!layer?.visible || layer.thickness <= 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i]);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
      gl.vertexAttribDivisor(0, 1);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
      gl.vertexAttribDivisor(1, 1);
      gl.uniform1f(u.height, layer.y + layer.thickness);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, group.data.length / 5);
    }
  }
  pick(x, y) {
    const camera = this.vp.displayCamera();
    camera.updateMatrixWorld();
    const origin = camera.getWorldPosition(new Vector3());
    const dir = new Vector3(x, y, 0).unproject(camera).sub(origin).normalize();
    if (Math.abs(dir.y) < 1e-8 || this.vp.section?.empty) return -1;
    let nearest = Infinity,
      net = -1;
    for (const { key, data, region } of this.groups) {
      if (region) continue;
      const layer = this.vp.layers.find((l) => l.key === key);
      if (!layer?.visible || layer.thickness <= 0) continue;
      const t = (layer.y + layer.thickness - origin.y) / dir.y;
      if (t < 0 || t > nearest) continue;
      const px = origin.x + t * dir.x,
        pz = origin.z + t * dir.z,
        cut = this.vp.section;
      if (cut && (cut.axis === 0 ? px : pz) > cut.cutAt) continue;
      for (let i = 0; i < data.length; i += 5) {
        if (!this.colors?.[4 * data[i + 4] + 3]) continue;
        if (
          px >= Math.min(data[i], data[i + 2]) &&
          px <= Math.max(data[i], data[i + 2]) &&
          pz >= Math.min(data[i + 1], data[i + 3]) &&
          pz <= Math.max(data[i + 1], data[i + 3])
        ) {
          nearest = t;
          net = data[i + 4];
          break;
        }
      }
    }
    return net;
  }
  composite(ctx, camera) {
    if (!this.visible || !this.colors || !this.gl) return;
    const { width, height } = ctx.canvas;
    const shot = camera.clone();
    shot.aspect = width / height;
    shot.updateProjectionMatrix();
    this.draw(shot, width, height);
    if (!this.canvas.hidden) ctx.drawImage(this.canvas, 0, 0);
    this.draw();
  }
}
