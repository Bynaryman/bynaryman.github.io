import * as T from "./lib/graphics.js";
import { gridExtent, gridLift, majorInterval, gridHalfWidths } from "./ground-grid.js";
import { defaultSurface, sameSurface, surfaceDefinition, surfaceSize } from "./ground-surfaces.js";
import { surfaceMask } from "./ground-art.js";
import { waterLevel } from "./bryce.js";

function groundGridMesh() {
  const positions = [],
    bands = [];
  function strip(x0, z0, x1, z1, band) {
    positions.push(x0, 0, z0, x0, 0, z1, x1, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0);
    for (let i = 0; i < 6; i++) bands.push(band);
  }
  // Draw the heavier five-unit lines last at intersections.
  for (const major of [false, true]) {
    const band = Number(major),
      w = gridHalfWidths[band];
    for (let i = -gridExtent; i <= gridExtent; i++) {
      if ((i % majorInterval === 0) !== major) continue;
      const lo = Math.max(-gridExtent, i - w),
        hi = Math.min(gridExtent, i + w);
      strip(lo, -gridExtent, hi, gridExtent, band);
      strip(-gridExtent, lo, gridExtent, hi, band);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("majorLine", new T.BufferAttribute(new Float32Array(bands), 1));
  const material = new T.ShaderMaterial({
    uniforms: { groundBase: { value: new T.Color() }, groundInk: { value: new T.Color() } },
    vertexShader:
      "attribute float majorLine;uniform vec3 groundBase,groundInk;varying vec3 ink;void main(){ink=mix(groundBase,groundInk,majorLine);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 ink;void main(){gl_FragColor=vec4(ink,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  return new T.Mesh(geometry, material);
}

export class GroundSurface extends T.Group {
  constructor() {
    super();
    this.position.y = waterLevel + gridLift;
    this.lines = groundGridMesh();
    this.add(this.lines);
    this.textures = new Map();
    const inks = this.lines.material.uniforms;
    const paper = new T.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.035 });
    paper.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, inks);
      shader.fragmentShader =
        "uniform vec3 groundBase,groundInk;\n" +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          "vec4 printMask=texture2D(map,vMapUv); diffuseColor.rgb=mix(groundBase,groundInk,printMask.r)*printMask.g*1.25;"
        );
    };
    this.board = new T.Mesh(new T.PlaneGeometry(...surfaceSize), paper);
    this.board.rotation.x = -Math.PI / 2;
    this.board.receiveShadow = true;
    this.add(this.board);
    this.setStyle(defaultSurface);
  }
  setStyle(style) {
    if (this.style && sameSurface(this.style, style)) return false;
    const { pattern } = surfaceDefinition(style.preset);
    const { groundBase, groundInk } = this.lines.material.uniforms;
    groundBase.value.set(style.base);
    groundInk.value.set(style.ink);
    this.lines.visible = pattern === "grid";
    this.board.visible = !this.lines.visible;
    if (this.board.visible && this.pattern !== pattern) {
      let texture = this.textures.get(pattern);
      if (!texture) {
        texture = new T.Texture(surfaceMask(pattern).canvas);
        texture.needsUpdate = true;
        this.textures.set(pattern, texture);
      }
      this.board.material.map = texture;
      this.board.material.needsUpdate = true;
    }
    this.pattern = pattern;
    this.style = style;
    return true;
  }
}
