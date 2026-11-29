import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from "./lib/graphics.js";
import { cubeFinishes, frameBars } from "./enclosure.js";
export class CubePreview extends Group {
  constructor() {
    super();
    const geo = new BoxGeometry(1, 1, 1);
    this.shell = new Mesh(geo, new MeshPhysicalMaterial({ transmission: 0.93, transparent: true, depthWrite: false, clearcoat: 1 }));
    this.shell.renderOrder = 3;
    this.add(this.shell);
    this.frame = new Group();
    this.add(this.frame);
    this.frameMaterial = new MeshStandardMaterial({ metalness: 0.55, roughness: 0.29 });
    for (const [lo, hi] of frameBars([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5])) {
      const bar = new Mesh(geo, this.frameMaterial);
      bar.position.fromArray(lo.map((n, k) => (n + hi[k]) / 2));
      bar.scale.fromArray(lo.map((n, k) => hi[k] - n));
      this.frame.add(bar);
    }
  }
  configure(cube, bounds) {
    this.position.y = bounds.y;
    this.scale.setScalar(bounds.side);
    const wire = cube.finish === "wire",
      epoxy = cube.finish === "epoxy";
    this.frame.visible = wire;
    this.shell.visible = !wire;
    this.frameMaterial.color.set(cube.tint);
    const m = this.shell.material;
    m.color.set(cube.tint);
    m.ior = cubeFinishes[cube.finish].ior;
    m.roughness = epoxy ? 0.21 : 0.035;
    m.thickness = bounds.side * 0.17;
    m.attenuationColor.set(cube.tint);
    m.attenuationDistance = bounds.side * (epoxy ? 0.5 : 1.8);
    m.opacity = epoxy ? 0.65 : 0.42;
  }
}
