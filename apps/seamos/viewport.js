import { polygonHatches } from "./pen-polygons.js";
import { penMaterials } from "./pen-hatches.js";
import { defaultDrawing } from "./drawing.js";
import { activeProfile, defaultProfile, profilePositions } from "./extrusion-profile.js";
import { defaultHeatmap } from "./heatmap.js";
import { effectSettings, shapeEffect } from "./view-effects.js";
import { CubePreview } from "./cube-preview.js";
import { defaultCube, enclosureBounds, causticGLSL } from "./enclosure.js";
import { defaultCut, cutVolume, wireStack, silicaIOR } from "./cutaway.js";
import { cutFaces, nearestVia } from "./cut-faces.js";
import { currentSize } from "./image-export.js";
import { defaultFinish, defaultScan, coated, metalSurface, stackRange, scanPhase, paintScan } from "./surface-effects.js";
import * as T from "./lib/graphics.js";
import { stackLayers } from "./materials.js";
import { webglAdapter } from "./webgl-adapter.js";
import { PreviewEffect } from "./frame-effects.js";

import { loadPanorama, OceanPreview } from "./ocean-preview.js";
import { defaultSky, defaultWater, sunDirection, skyKey, waterLevel } from "./bryce.js";
import { defaultGrid } from "./ground-grid.js";
import { GroundSurface } from "./ground-preview.js";
import { defaultSurface } from "./ground-surfaces.js";
import { sendSurfaceMask } from "./ground-art.js";

export class Viewport {
  constructor(canvas, traced, onRenderState) {
    this.canvas = canvas;
    this.traced = traced;
    this.onRenderState = onRenderState;
    this.world = new T.Scene();
    this.studioBackground = new T.Color("#c6d5e4");
    this.world.background = this.studioBackground;
    this.environment = "studio";
    this.sky = defaultSky;
    this.water = defaultWater;
    this.camera = new T.PerspectiveCamera(29, 1, 0.06, 500);
    this.frameZoom = 1;
    this.guideCamera = new T.PerspectiveCamera();
    this.controls = new T.OrbitControls(this.camera, canvas);
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 0.4;
    this.controls.maxDistance = 110;
    this.controls.zoomSpeed = 1.15;
    this.controls.addEventListener("change", () => {
      if (this.layers?.[0]?.asap7) this.updateAsap7NearPlane();
      this.update();
    });
    this.spacing = 8;
    this.exposure = 1.05;
    this.samples = 4;
    this.traceDevice = "auto";
    this.denoise = false;
    this.effect = "off";
    this.heatmap = defaultHeatmap;
    this.drawing = defaultDrawing;
    this.profile = defaultProfile;
    this.originalPositions = new WeakMap();
    this.geometryVersion = 0;
    this.finish = { ...defaultFinish };
    this.scan = { ...defaultScan };
    this.cut = { ...defaultCut };
    this.footprint = [10, 10];
    this.cube = { ...defaultCube };
    this.enclosure = new CubePreview();
    this.enclosure.visible = false;
    this.world.add(this.enclosure);
    this.causticAmount = { value: 0 };
    this.clipPlane = new T.Plane();
    this.clipPlanes = [this.clipPlane];
    this.caps = new T.Group();
    this.world.add(this.caps);
    this.oxide = new T.Mesh(
      new T.BoxGeometry(1, 1, 1),
      new T.MeshPhysicalMaterial({
        color: "#bfebea",
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        roughness: 0.14,
        ior: silicaIOR,
        clearcoat: 1,
      })
    );
    this.oxide.visible = false;
    this.oxide.renderOrder = 2;
    this.world.add(this.oxide);
    this.phase = 0.32;
    this.phaseTime = performance.now();
    this.filmFace = { value: new T.Color(this.finish.face) };
    this.filmRim = { value: new T.Color(this.finish.rim) };
    this.displayRevision = 0;
    this.layers = [];
    this.meshes = [];
    this.group = new T.Group();
    this.world.add(this.group);
    try {
      this.renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
      const refreshPreviewDevice = () => {
        const adapter = webglAdapter(this.renderer.getContext());
        this.previewBackend = (adapter.software ? "Software WebGL2 preview" : "WebGL2 preview") + " · " + adapter.name;
        if (!this.trace) this.onBackend?.();
      };
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.toneMapping = T.ACESFilmicToneMapping;
      this.renderer.shadowMap.enabled = true;
      this.renderer.localClippingEnabled = true;
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;
      const env = new T.RoomEnvironment();
      const pmrem = new T.PMREMGenerator(this.renderer);
      this.studioEnvironment = pmrem.fromScene(env, 0.03).texture;
      this.world.environment = this.studioEnvironment;
      this.world.environmentIntensity = 0.78;
      env.dispose();
      pmrem.dispose();
      refreshPreviewDevice();
      canvas.addEventListener("webglcontextrestored", refreshPreviewDevice);
      canvas.addEventListener("webglcontextlost", () => {
        this.previewBackend = "WebGL2 preview unavailable · Graphics context lost";
        if (!this.trace) this.onBackend?.();
      });
    } catch {
      this.renderer = null;
      this.trace = true;
    }
    this.world.add(new T.HemisphereLight(0xdceaf1, 0x3a403f, 0.75));
    const key = new T.DirectionalLight(0xffe0c0, 2.15);
    this.keyLight = key;
    key.position.set(-5, 9, -4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 40 });
    key.shadow.normalBias = 0.012;
    key.shadow.bias = -0.0002;
    this.world.add(key);
    const fill = new T.DirectionalLight(0x9cc4dd, 1);
    fill.position.set(8, 5, -6);
    this.world.add(fill);
    this.grids = { ...defaultGrid };
    this.surfaces = {};
    this.grid = new GroundSurface();
    this.world.add(this.grid);
    const floorMaterial = new T.MeshStandardMaterial({ color: "#75869b", roughness: 1, metalness: 0, envMapIntensity: 0.025 });
    floorMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "varying vec2 floorCoord;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n floorCoord = position.xy;");
      shader.fragmentShader =
        "varying vec2 floorCoord;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        float fade = 1.0 - smoothstep(6.0,27.0,length(floorCoord));
        diffuseColor.rgb *= 0.5 + 0.5*fade;
      `
        );
    };
    this.floor = new T.Mesh(new T.PlaneGeometry(260, 260), floorMaterial);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = waterLevel;
    this.floor.receiveShadow = true;
    this.world.add(this.floor);
    this.applyAppearance();
    new MutationObserver(() => this.applyAppearance()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-variant"],
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement);
    this.resize();
    this.setView("perspective");
  }
  applyAppearance() {
    this.lightUI = document.documentElement.dataset.theme !== "dark";
    this.drawAxes();
  }
  prepareOcean(sky = defaultSky) {
    this.panoramas ??= new Map();
    const key = skyKey(sky);
    let entry = this.panoramas.get(key);
    if (!entry) {
      entry = {};
      entry.promise = loadPanorama(sky)
        .then((panorama) => (entry.data = panorama))
        .catch((error) => {
          this.panoramas.delete(key);
          throw error;
        });
      this.panoramas.set(key, entry);
    }
    return entry.promise;
  }
  setSky(sky, panorama = this.panoramas?.get(skyKey(sky))?.data) {
    const changed = this.skyPixels !== panorama.pixels;
    if (!changed && sky.name === this.sky.name && sky.turn === this.sky.turn) return;
    this.sky = sky;
    if (changed) {
      this.skyPixels = panorama.pixels;
      this.nightSky = panorama.night;
      this.workerHasSky = false;
      if (this.renderer) {
        if (this.ocean) this.ocean.setPanorama(panorama);
        else {
          this.ocean = new OceanPreview(panorama);
          this.ocean.setWater(this.water);
          this.ocean.backdrop.visible = this.environment === "ocean";
          this.world.add(this.ocean.backdrop);
        }
      }
    }
    if (this.environment === "ocean") this.lightOcean();
    this.update();
  }
  lightOcean() {
    this.world.environmentRotation.y = -2 * Math.PI * this.sky.turn;
    if (this.ocean) {
      this.world.environment = this.ocean.sky;
      this.ocean.uniforms.skyTurn.value = -this.sky.turn;
    }
    this.keyLight.position.fromArray(sunDirection(this.sky)).multiplyScalar(18);
    this.keyLight.color.set(this.sky.light);
  }
  setWater(water) {
    this.water = water;
    this.ocean?.setWater(water);
    this.update();
  }
  setCube(cube) {
    this.cube = cube;
    if (this.environment === "cube") {
      this.syncCube();
      this.update();
    }
  }
  syncCube() {
    this.cubeBounds = enclosureBounds(this.footprint, this.height, this.cube.size);
    this.enclosure.configure(this.cube, this.cubeBounds);
    this.causticAmount.value = this.environment === "cube" && this.cube.finish === "water" ? this.cube.caustics : 0;
  }
  setGround(grids, styles = this.surfaces) {
    this.grids = grids;
    this.surfaces = styles;
    const visible = grids[this.environment];
    const changed = this.grid.setStyle(styles[this.environment] ?? defaultSurface);
    if (visible === this.grid.visible && !(visible && changed)) return;
    this.grid.visible = visible;
    this.update();
  }
  setEnvironment(name) {
    if (this.environment === name) return;
    this.environment = name;
    this.grid.visible = this.grids[name];
    this.grid.setStyle(this.surfaces[name] ?? defaultSurface);
    const ocean = name === "ocean";
    this.floor.visible = name === "studio";
    this.enclosure.visible = name === "cube";
    this.syncCube();
    this.world.background = ocean ? null : this.studioBackground;
    if (this.ocean) {
      this.ocean.backdrop.visible = ocean;
      this.world.environment = ocean ? this.ocean.sky : this.studioEnvironment;
    }
    this.world.environmentIntensity = ocean ? 1.2 : 0.78;
    if (ocean) this.lightOcean();
    else {
      this.world.environmentRotation.y = 0;
      this.keyLight.position.set(-5, 9, -4);
      this.keyLight.color.set(0xffe0c0);
    }
    this.update();
  }
  resize() {
    if (this.movieActive) return;
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (this.viewportWidth === w && this.viewportHeight === h) return;
    this.viewportWidth = w;
    this.viewportHeight = h;
    const aspect = w / Math.max(1, h);
    if (this.lastAspect && aspect !== this.lastAspect) {
      const scale = this.fitDistance(aspect) / this.fitDistance(this.lastAspect);
      const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(scale);
      this.camera.position.copy(this.controls.target).add(offset);
      this.controls.update();
    }
    this.lastAspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer?.setSize(w, h, false);
    this.onResize?.();
    this.update();
  }
  setLayout(layers, width, height, skyWiring) {
    this.clearCaps();
    const scale = 10 / Math.max(width, height);
    this.footprint = [width * scale, height * scale];
    this.worldPerMicron = scale;
    this.skyWiring = skyWiring;
    this.stopTrace(true);
    this.traceBackend = null;
    for (const mesh of this.meshes) {
      this.group.remove(mesh);
      mesh.traverse((part) => {
        part.geometry?.dispose();
        if (part.isInstancedMesh) part.dispose();
      });
      mesh.material.dispose();
    }
    this.layers = layers;
    this.motionGroups = new Map();
    this.sharedLayout = layers.some((l) => l.parts);
    this.vertexColors = [];
    this.meshes = layers.map((layer, layerIndex) => {
      const material = new T.MeshPhysicalMaterial({ flatShading: true, side: T.DoubleSide });
      const filmAmount = { value: 0 };
      material.userData.filmAmount = filmAmount;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.causticAmount = this.causticAmount;
        shader.vertexShader =
          "varying vec3 casePoint;\n" +
          shader.vertexShader.replace(
            "#include <project_vertex>",
            `#include <project_vertex>
          vec4 caseLocal=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            caseLocal=instanceMatrix*caseLocal;
          #endif
          casePoint=(modelMatrix*caseLocal).xyz;`
          );
        Object.assign(shader.uniforms, { filmFace: this.filmFace, filmRim: this.filmRim, filmAmount });
        shader.fragmentShader =
          causticGLSL +
          "\nvarying vec3 casePoint;uniform float causticAmount; uniform vec3 filmFace,filmRim; uniform float filmAmount;\n" +
          shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
          float grazing=1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.);
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(filmFace,filmRim,smoothstep(0.,1.,grazing)),filmAmount);
          if(causticAmount>0.)diffuseColor.rgb+=vec3(.4,.75,.8)*causticAmount*caustic(casePoint);
        `
          );
      };
      const makeGeometry = (part, partIndex = 0) => {
        const { positions, indices } = part;
        part.hatchInfo = polygonHatches(part, layerIndex, partIndex);
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
        geometry.setAttribute("hatchInfo", new T.BufferAttribute(part.hatchInfo, 1));
        geometry.setIndex(new T.BufferAttribute(indices, 1));
        geometry.computeVertexNormals();
        return geometry;
      };
      let mesh;
      if (layer.parts) {
        mesh = new T.Group();
        mesh.material = material;
        for (const [partIndex, part] of layer.parts.entries()) {
          const transforms = part.placements;
          const child = new T.InstancedMesh(makeGeometry(part, partIndex), material, transforms.length / 8);
          const shared = this.motionGroups.get(transforms);
          if (shared) child.instanceMatrix = shared.attribute;
          else {
            const matrix = new T.Matrix4();
            for (let i = 0; i < transforms.length; i += 8) {
              matrix.set(
                transforms[i],
                0,
                transforms[i + 2],
                transforms[i + 4],
                0,
                1,
                0,
                0,
                transforms[i + 1],
                0,
                transforms[i + 3],
                transforms[i + 5],
                0,
                0,
                0,
                1
              );
              child.setMatrixAt(i / 8, matrix);
            }
            if (part.motionIds) {
              const origin = new Float32Array(child.count * 2);
              for (let i = 0; i < child.count; i++) {
                origin[2 * i] = transforms[8 * i + 4];
                origin[2 * i + 1] = transforms[8 * i + 5];
              }
              if (this.renderer) child.instanceMatrix.setUsage(this.renderer.getContext().DYNAMIC_DRAW);
              this.motionGroups.set(transforms, { attribute: child.instanceMatrix, ids: part.motionIds, origin });
            }
          }
          if (part.motionIds) child.frustumCulled = false;
          child.userData.surfaceCount = part.surfaceCount;
          child.receiveShadow = true;
          mesh.add(child);
        }
      } else mesh = new T.Mesh(makeGeometry(layer), material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.traverse((part) => part.layers.enable(1));
      this.group.add(mesh);
      return mesh;
    });
    this.geometryVersion++;
    if (activeProfile(this.profile)) this.setProfile(this.profile, true);
    this.apply();
    this.setView(this.environment === "ocean" ? "horizon" : "perspective");
  }
  setPlacement(deltas, unitsPerMicron) {
    const scale = this.worldPerMicron / unitsPerMicron;
    for (const [transforms, { attribute, ids, origin }] of this.motionGroups) {
      for (let i = 0; i < ids.length; i++) {
        const row = 2 * ids[i];
        const x = origin[2 * i] + deltas[row] * scale,
          z = origin[2 * i + 1] - deltas[row + 1] * scale;
        transforms[8 * i + 4] = attribute.array[16 * i + 12] = x;
        transforms[8 * i + 5] = attribute.array[16 * i + 14] = z;
      }
      attribute.needsUpdate = true;
    }
    this.geometryVersion++;
    this.capsDirty = true;
    this.update();
  }
  setColors(colors) {
    this.vertexColors = colors;
    this.capsDirty = true;
    for (const [i, mesh] of this.meshes.entries()) {
      if (this.layers[i].parts) {
        const color = new T.Color();
        for (const [j, part] of mesh.children.entries()) {
          if (colors.length) {
            const bytes = colors[i][j];
            for (let k = 0; k < bytes.length; k += 3) part.setColorAt(k / 3, color.setRGB(bytes[k] / 255, bytes[k + 1] / 255, bytes[k + 2] / 255));
            part.instanceColor.needsUpdate = true;
          } else if (part.instanceColor) {
            // Keep the GPU color buffer for reuse across inspections.
            part.instanceColor.array.fill(1);
            part.instanceColor.needsUpdate = true;
          }
        }
        continue;
      }
      if (colors.length) mesh.geometry.setAttribute("color", new T.BufferAttribute(colors[i], 3, true));
      else mesh.geometry.deleteAttribute("color");
      mesh.material.vertexColors = !!colors.length;
    }
    if (!this.movieActive) this.worker?.postMessage({ type: "colors", colors });
    this.apply();
  }
  setProfile(profile, newLayout = false) {
    const old = this.profile;
    this.profile = profile;
    if (
      !newLayout &&
      (old.taper ? old.taperStrength : 0) === (profile.taper ? profile.taperStrength : 0) &&
      (old.rake ? old.rakeStrength : 0) === (profile.rake ? profile.rakeStrength : 0)
    )
      return;
    for (const [i, layer] of this.layers.entries()) {
      const group = this.meshes[i];
      for (const [j, part] of (layer.parts ?? [layer]).entries()) {
        const mesh = layer.parts ? group.children[j] : group;
        const source = this.originalPositions.get(part) ?? part.positions;
        this.originalPositions.set(part, source);
        const positions = profilePositions(source, part.spans, profile);
        part.profiled = positions !== source;
        part.positions = positions;
        const geometry = mesh.geometry,
          attr = geometry.getAttribute("position");
        attr.array = positions;
        attr.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.boundingSphere = geometry.boundingBox = null;
        if (mesh.isInstancedMesh) mesh.boundingSphere = mesh.boundingBox = null;
      }
    }
    this.geometryVersion++;
    this.capsDirty = true;
    this.stopTrace(true);
    this.update();
  }
  setSpacing(spacing) {
    if (this.spacing === spacing) return;
    this.spacing = spacing;
    if (!(this.cut.enabled && this.skyWiring)) this.positionLayers();
  }
  updateAsap7NearPlane() {
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.min(0.06, Math.max(0.001 * this.worldPerMicron, distance / 32));
    this.camera.updateProjectionMatrix();
  }
  positionLayers() {
    const trueScale = this.cut.enabled && this.skyWiring && this.cut.trueScale;
    const verticalScale = trueScale ? this.worldPerMicron : 0.48;
    this.controls.minDistance = trueScale ? Math.min(0.4, 0.3 * verticalScale) : 0.4;
    this.camera.near = trueScale ? Math.min(0.06, Math.max(0.0001, 0.08 * verticalScale)) : 0.06;
    this.camera.updateProjectionMatrix();
    if (this.layers[0]?.asap7) {
      this.controls.minDistance = Math.min(0.4, 0.12 * this.worldPerMicron);
      this.updateAsap7NearPlane();
    }
    this.height =
      this.cut.enabled && this.skyWiring ? wireStack(this.layers, verticalScale) : stackLayers(this.layers, this.spacing, this.worldPerMicron);
    if (this.cut.enabled && this.layers.some((l) => l.name === "Vias")) {
      const via = this.layers.find((l) => l.name === "Vias"),
        bottom = this.layers.find((l) => l.name === "Metal 1"),
        top = this.layers.find((l) => l.name === "Metal 2");
      if (bottom && top) {
        via.y = bottom.y + bottom.thickness;
        via.thickness = top.y - via.y;
      }
    }
    for (const [i, layer] of this.layers.entries()) {
      const mesh = this.meshes[i];
      mesh.position.y = layer.y;
      mesh.scale.y = layer.thickness;
      mesh.material.thickness = layer.thickness * 1.2;
    }
    if (this.environment === "cube") this.syncCube();
    this.applyVisibility();
  }
  apply(recompileMaterials = true) {
    for (const [i, layer] of this.layers.entries()) {
      const mesh = this.meshes[i],
        m = mesh.material,
        s = layer.style;
      m.userData.penMaterial = penMaterials.indexOf(s.type);
      m.clippingPlanes = this.cut.enabled ? this.clipPlanes : null;
      m.clipShadows = this.cut.enabled;
      const glass = s.type === "glass";
      m.color.set(this.vertexColors.length ? "#ffffff" : s.color);
      m.roughness = Math.max(0.025, s.roughness);
      m.userData.filmAmount.value = coated(s.type, this.finish.allMetals) ? 0.82 : 0;
      m.metalness = metalSurface(s.type) ? s.metalness : 0;
      m.transmission = glass ? 0.9 : 0;
      m.ior = s.ior;
      m.clearcoat = glass ? 1 : metalSurface(s.type) ? 0.28 : 0;
      m.clearcoatRoughness = m.roughness;
      m.envMapIntensity = glass ? 1.15 : 1;
      mesh.castShadow = !glass;
      for (const child of mesh.children) child.castShadow = !glass;
      if (recompileMaterials) m.needsUpdate = true;
    }
    if (this.renderer) this.renderer.toneMappingExposure = this.exposure;
    this.positionLayers();
  }
  setCut(cut, trackFace = false) {
    const previous = this.section,
      previousHeight = this.height;
    const planeChanged = cut.enabled !== this.cut.enabled || cut.axis !== this.cut.axis || cut.position !== this.cut.position;
    const changeStack = cut.enabled !== this.cut.enabled || cut.trueScale !== this.cut.trueScale;
    this.cut = { ...cut };
    if (planeChanged) this.capsDirty = true;
    if (changeStack) this.apply();
    else this.applyVisibility();
    if (!cut.enabled && this.caps.children.length) this.clearCaps();
    if (trackFace && previous && this.section?.axis === previous.axis) {
      const axis = previous.axis,
        step = this.section.cutAt - previous.cutAt;
      const vertical = previousHeight ? this.controls.target.y * (this.height / previousHeight - 1) : 0;
      this.controls.target.y += vertical;
      this.camera.position.y += vertical;
      this.controls.target.setComponent(axis, this.controls.target.getComponent(axis) + step);
      this.camera.position.setComponent(axis, this.camera.position.getComponent(axis) + step);
      this.controls.update();
    }
  }
  focusVia(layer) {
    const target = this.controls.target.clone();
    target.setComponent(this.section.axis, this.section.cutAt);
    const via = nearestVia(layer, target);
    if (!via) return;
    const alongX = this.cut.axis === "x";
    const position = 50 + (100 * (alongX ? via.x : via.z)) / this.footprint[alongX ? 0 : 1];
    this.setCut({ ...this.cut, trueScale: !!this.skyWiring, position: Math.min(100, Math.max(0, position)) });
    target.set(via.x, layer.y + layer.thickness / 2, via.z);
    const dir = new T.Vector3(alongX ? 1 : 0.11, 0.095, alongX ? 0.11 : 1).normalize();
    this.camera.fov = 31;
    this.camera.updateProjectionMatrix();
    const distance = Math.max(this.controls.minDistance, layer.thickness * 6.5, (via.width * 13) / this.camera.aspect);
    this.camera.position.copy(target).addScaledVector(dir, distance);
    this.controls.target.copy(target);
    this.controls.update();
    this.update();
  }
  clearCaps() {
    for (const cap of this.caps.children) {
      cap.geometry.dispose();
      cap.material.dispose();
    }
    this.caps.clear();
    this.capsDirty = true;
  }
  syncSection() {
    this.section = cutVolume(this.cut, this.footprint, this.layers, this.cut.trueScale && this.skyWiring ? 0.09 * this.worldPerMicron : 0.04);
    const s = this.section;
    this.caps.visible = !!s && !s.empty;
    this.oxide.visible = !!s?.oxide;
    if (!s) return;
    this.clipPlane.normal.set(s.axis === 0 ? -1 : 0, 0, s.axis === 2 ? -1 : 0);
    this.clipPlane.constant = s.cutAt;
    if (s.oxide) {
      this.oxide.position
        .fromArray(s.lo)
        .add(new T.Vector3(...s.hi))
        .multiplyScalar(0.5);
      this.oxide.scale.fromArray(s.hi).sub(new T.Vector3(...s.lo));
    }
    for (const cap of this.caps.children) this.styleCap(cap);
  }
  styleCap(cap) {
    const i = cap.userData.layer,
      l = this.layers[i];
    cap.visible = this.meshes[i].visible;
    cap.position.y = l.y;
    cap.scale.y = l.thickness;
    cap.material.userData.penMaterial = this.meshes[i].material.userData.penMaterial;
    cap.material.color.set(this.vertexColors.length ? "#ffffff" : l.style.color);
  }
  buildCaps() {
    this.clearCaps();
    for (const [i, l] of this.layers.entries()) {
      if (!l.thickness) continue;
      const { positions, colors, hatchInfo } = cutFaces(l, this.section, this.vertexColors[i]);
      if (!positions.length) continue;
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.BufferAttribute(positions, 3));
      geo.setAttribute("hatchInfo", new T.BufferAttribute(hatchInfo, 1));
      geo.computeVertexNormals();
      if (colors.length) geo.setAttribute("color", new T.BufferAttribute(colors, 3, true));
      const cap = new T.Mesh(geo, new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: !!colors.length, roughness: 0.55 }));
      cap.userData.layer = i;
      cap.layers.enable(1);
      cap.renderOrder = 1;
      this.styleCap(cap);
      this.caps.add(cap);
    }
    this.capsDirty = false;
  }
  fitDistance(aspect) {
    return Math.max(22.8, 29 / aspect);
  }
  applyVisibility() {
    for (const [i, layer] of this.layers.entries())
      this.meshes[i].visible = layer.visible && layer.thickness > 0 && !(this.cut.enabled && this.cut.position === 0);
    this.syncSection();
    this.update();
  }
  setView(view) {
    if (view === "cut" && this.section) {
      const axis = this.section.axis,
        target = new T.Vector3(0, this.height / 2, 0);
      target.setComponent(axis, this.section.cutAt);
      const dir = new T.Vector3(axis === 0 ? 1 : 0.16, 0.14, axis === 2 ? 1 : 0.16).normalize();
      this.camera.fov = 31;
      this.camera.updateProjectionMatrix();
      const width = this.footprint[axis === 0 ? 1 : 0];
      const distance = Math.max(4, this.height * 2.9, (width * 2.2) / this.camera.aspect);
      this.camera.position.copy(target).addScaledVector(dir, distance);
      this.controls.target.copy(target);
      this.controls.update();
      this.update();
      return;
    }
    this.camera.fov = view === "horizon" ? 38 : 29;
    this.camera.updateProjectionMatrix();
    const targetY = view === "horizon" ? (this.height || 1) * 0.48 + 0.55 : (this.height || 1) * 0.04;
    const cube = this.environment === "cube" ? this.cubeBounds : null;
    const target = new T.Vector3(0, cube ? cube.y : targetY, 0);
    const dir =
      view === "top"
        ? new T.Vector3(0, 1, 0.0001)
        : view === "front"
          ? new T.Vector3(0, 0.12, 1)
          : new T.Vector3(1, view === "horizon" ? 0.225 : 0.98, 1.28);
    dir.normalize();
    let distance = this.fitDistance(this.camera.aspect) * (view === "horizon" ? 0.73 : 1);
    if (cube) {
      const right = new T.Vector3(dir.z, 0, -dir.x).normalize(),
        up = dir.clone().cross(right);
      const slope = Math.tan((this.camera.fov * Math.PI) / 360),
        half = cube.side / 2;
      distance = 0;
      for (const x of [-half, half])
        for (const y of [-half, half])
          for (const z of [-half, half]) {
            const corner = new T.Vector3(x, y, z);
            distance = Math.max(
              distance,
              corner.dot(dir) + (1.06 * Math.max(Math.abs(corner.dot(up)), Math.abs(corner.dot(right)) / this.camera.aspect)) / slope
            );
          }
    }
    this.camera.position.copy(target).addScaledVector(dir, distance);
    this.controls.target.copy(target);
    this.controls.update();
    this.update();
  }
  zoom(factor) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, offset.length() * factor)));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }
  nudge(x, y) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    if (this.controls.mouseButtons.LEFT === T.MOUSE.PAN) {
      const step = new T.Vector3(x, y, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(offset.length() * 0.045);
      this.controls.target.add(step);
      this.camera.position.add(step);
    } else {
      const radius = offset.length(),
        angle = Math.atan2(offset.x, offset.z) + x * 0.12;
      const polar = Math.max(0.012, Math.min(this.controls.maxPolarAngle, Math.acos(offset.y / radius) + y * 0.1));
      offset.set(radius * Math.sin(polar) * Math.sin(angle), radius * Math.cos(polar), radius * Math.sin(polar) * Math.cos(angle));
      this.camera.position.copy(this.controls.target).add(offset);
    }
    this.controls.update();
  }
  setTool(pan) {
    this.controls.mouseButtons.LEFT = pan ? T.MOUSE.PAN : T.MOUSE.ROTATE;
    this.canvas.style.cursor = pan ? "grab" : "default";
  }
  update(keepScene = false) {
    if (this.movieActive) return;
    if (!keepScene) {
      this.sceneRevision = (this.sceneRevision ?? 0) + 1;
      this.cachedGeometry = null;
      this.cachedColor = this.rawPreview = false;
    }
    this.stopTrace(false);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.camera.updateMatrixWorld();
      this.drawPreview(this.scanPosition(), this.displayCamera(), true);
      this.drawAxes();
      if (this.trace && this.layers.length) {
        this.traceTimer = setTimeout(() => this.startTrace(), 200);
      }
    });
  }
  displayCamera() {
    if (this.frameZoom === 1) return this.camera;
    this.guideCamera.copy(this.camera, false);
    this.guideCamera.zoom *= this.frameZoom;
    this.guideCamera.updateProjectionMatrix();
    return this.guideCamera;
  }
  drawPreview(phase = this.scanPosition(), camera = this.displayCamera(), reuse = false) {
    this.signalOverlay?.draw(camera);
    if (!this.renderer) return;
    if (!reuse) {
      this.cachedGeometry = null;
      this.cachedColor = this.rawPreview = false;
    }
    const shape = shapeEffect(this.effect);
    const { color } = effectSettings(this.effect);
    const needsGeometry = this.drawing.paper !== "default" || shape || this.scan.enabled || color === "blueprint" || color === "topography";
    const needsColor = !shape && !this.cachedColor && !this.rawPreview;
    if (this.caps.visible && this.capsDirty) this.buildCaps();
    const captureGeometry = needsGeometry && (!this.cachedGeometry || (shape && this.cachedGeometry !== "solid"));
    if (this.sharedLayout && (needsColor || captureGeometry)) {
      const overview = this.camera.position.distanceTo(this.controls.target) > 5;
      for (const [i, layer] of this.layers.entries()) {
        const mesh = this.meshes[i],
          glass = layer.style.type === "glass";
        if (!layer.parts) continue;
        mesh.material.transmission = glass && !overview ? 0.9 : 0;
        mesh.material.transparent = glass && overview;
        mesh.material.opacity = glass && overview ? 0.45 : 1;
        for (const child of mesh.children) {
          child.castShadow = !overview && !glass;
          child.geometry.setDrawRange(
            0,
            overview && !shape && !this.cut.enabled && !activeProfile(this.profile) ? child.userData.surfaceCount : Infinity
          );
        }
      }
    }
    if (needsColor) {
      if (this.environment === "ocean") this.ocean.renderReflection(this.renderer, this.world, camera);
      this.renderer.render(this.world, camera);
      this.rawPreview = true;
    }
    if (this.effect === "off" && this.drawing.paper === "default" && !this.scan.enabled && this.rawPreview) return;
    this.previewEffect ??= new PreviewEffect();
    if (this.rawPreview && !this.cachedColor) {
      this.previewEffect.captureColor(this.renderer);
      this.cachedColor = true;
    }
    if (captureGeometry) {
      this.previewEffect.captureGeometry(
        this.renderer,
        this.world,
        camera,
        stackRange(this.layers),
        this.section ? this.clipPlanes : null,
        camera.position.distanceTo(this.controls.target)
      );
      // Shared layouts use a reduced overview mesh for their shaded preview.
      // A shape view needs sidewalls even when switching from a cached height pass.
      this.cachedGeometry = shape || !this.sharedLayout ? "solid" : "overview";
    }
    this.previewEffect.draw(this.renderer, camera, this.effect, this.scan, phase, this.heatmap, this.drawing);
    this.rawPreview = false;
  }
  scanPosition(now = performance.now()) {
    return scanPhase(this.phase, this.scan.enabled ? this.scan.speed : 0, now - this.phaseTime);
  }
  setFinish(finish) {
    const used = this.layers.some((l) => coated(l.style.type, this.finish.allMetals) || coated(l.style.type, finish.allMetals));
    this.finish = { ...finish };
    this.filmFace.value.set(finish.face);
    this.filmRim.value.set(finish.rim);
    for (const [i, mesh] of this.meshes.entries())
      mesh.material.userData.filmAmount.value = coated(this.layers[i].style.type, finish.allMetals) ? 0.82 : 0;
    if (used) this.update();
  }
  setScan(scan, phase = this.scanPosition()) {
    this.phase = phase;
    this.phaseTime = performance.now();
    const capture = this.scan.enabled !== scan.enabled;
    this.scan = { ...scan };
    cancelAnimationFrame(this.scanFrame);
    if (this.movieActive) return;
    if (this.trace && !this.traced.hidden) this.paintTrace(phase);
    else if (capture) this.drawPreview(phase, this.displayCamera(), true);
    else if (this.renderer && scan.enabled)
      this.previewEffect?.draw(this.renderer, this.camera, this.effect, this.scan, phase, this.heatmap, this.drawing);
    if (!scan.enabled || !scan.speed) return;
    let last = 0;
    const tick = (now) => {
      if (!this.movieActive && now - last >= 1000 / 30) {
        last = now;
        const position = this.scanPosition(now);
        if (this.trace && !this.traced.hidden) this.paintTrace(position);
        else if (this.renderer && !this.frame)
          this.previewEffect?.draw(this.renderer, this.camera, this.effect, this.scan, position, this.heatmap, this.drawing);
      }
      this.scanFrame = requestAnimationFrame(tick);
    };
    this.scanFrame = requestAnimationFrame(tick);
  }
  paintTrace(phase) {
    const f = this.traceFrame;
    if (!f) return;
    if (this.scan.enabled && this.scanPixels?.length !== f.pixels.length) this.scanPixels = new Uint8ClampedArray(f.pixels.length);
    const pixels = paintScan(f.pixels, f.heights, this.scan, phase, this.scanPixels);
    this.traced.getContext("2d").putImageData(new ImageData(pixels, f.width, f.height), 0, 0);
  }
  setDisplay(exposure, denoise, effect = this.effect, heatmap = this.heatmap, drawing = this.drawing) {
    const drawingChanged = drawing !== this.drawing && Object.keys(defaultDrawing).some((k) => drawing[k] !== this.drawing[k]);
    if (!drawingChanged && this.exposure === exposure && this.denoise === denoise && this.effect === effect && this.heatmap === heatmap) return;
    const newPass = shapeEffect(this.effect) !== shapeEffect(effect);
    const redraw =
      drawingChanged ||
      this.effect !== effect ||
      this.exposure !== exposure ||
      (effectSettings(effect).color === "topography" && this.heatmap !== heatmap);
    this.drawing = drawing;
    this.heatmap = heatmap;
    this.effect = effect;
    if (this.exposure !== exposure && this.renderer) {
      this.renderer.toneMappingExposure = exposure;
      this.cachedColor = this.rawPreview = false;
    }
    this.exposure = exposure;
    this.denoise = denoise;
    if (this.movieActive) return;
    this.displayRevision++;
    if (this.trace && newPass) {
      this.update(true);
      return;
    }
    if (redraw && !this.frame && (!this.trace || this.traced.hidden)) this.drawPreview(this.scanPosition(), this.displayCamera(), true);
    if (this.trace)
      this.worker?.postMessage({
        type: "display",
        revision: this.revision,
        displayRevision: this.displayRevision,
        exposure,
        denoise,
        effect,
        heatmap,
        drawing,
      });
  }
  drawAxes() {
    const axis = document.getElementById("axes"),
      ctx = axis.getContext("2d");
    ctx.clearRect(0, 0, 110, 100);
    const q = this.camera.quaternion.clone().invert();
    const axes = [
      [1, 0, 0, "X", this.lightUI ? "#974a32" : "#d99579"],
      [0, 0, -1, "Y", this.lightUI ? "#346148" : "#91b59c"],
      [0, 1, 0, "Z", this.lightUI ? "#315c91" : "#92adc6"],
    ];
    const lines = axes.map(([x, y, z, name, color]) => ({ v: new T.Vector3(x, y, z).applyQuaternion(q), name, color })).sort((a, b) => a.v.z - b.v.z);
    ctx.lineWidth = 3;
    for (const { v, name, color } of lines) {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(48, 55);
      ctx.lineTo(48 + v.x * 29, 55 - v.y * 29);
      ctx.stroke();
      ctx.font = "bold 18px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, 48 + v.x * 41, 55 - v.y * 41);
    }
  }
  stopTrace(release) {
    clearTimeout(this.traceTimer);
    this.revision = (this.revision || 0) + 1;
    this.traced.hidden = true;
    this.traceFrame = null;
    if (this.worker) {
      if (release) {
        this.worker.terminate();
        this.worker = null;
        this.workerHasSky = false;
      } else this.worker.postMessage({ type: "cancel", revision: this.revision });
    }
  }
  startTrace() {
    if (!this.worker) {
      this.worker = this.geometryWorker();
      this.worker.onmessage = ({ data }) => {
        if (data.revision !== this.revision || !this.trace) return;
        if (data.backend) {
          this.traceBackend = [data.backend, data.adapter || data.reason].filter(Boolean).join(" · ");
          this.onBackend?.();
          return;
        }
        if (data.error) {
          this.traceFailure(data.error);
          return;
        }
        if (data.displayRevision !== this.displayRevision) return;
        this.shownDisplayRevision = data.displayRevision;
        const { width, height, pixels, sample, samples } = data;
        if (this.traced.width !== width || this.traced.height !== height) {
          this.traced.width = width;
          this.traced.height = height;
        }
        this.traceFrame = { width, height, pixels, heights: data.heights };
        this.paintTrace(this.scanPosition());
        this.traced.hidden = false;
        this.traceSamples = sample;
        this.onRenderState(
          sample === samples
            ? shapeEffect(this.effect)
              ? "Shape view ready"
              : "Ray trace complete"
            : sample === 0
              ? "Refining ray trace…"
              : "Tracing · " + sample + " / " + samples + " samples"
        );
      };
      this.worker.onerror = () => this.traceFailure("Ray tracing could not finish this layout.");
    }
    if (!shapeEffect(this.effect) && this.environment === "ocean" && !this.workerHasSky) {
      this.sendSky(this.worker);
      this.workerHasSky = true;
    }
    const [width, height] = currentSize(this, true);
    this.onRenderState(shapeEffect(this.effect) ? "Drawing chip geometry…" : "Tracing reflections…");
    this.sendGround(this.worker);
    this.worker.postMessage(this.traceSettings(width, height, this.displayCamera()));
  }
  sendGround(worker) {
    if (!shapeEffect(this.effect) && this.grid.visible) sendSurfaceMask(worker, this.grid.pattern);
  }
  sendSky(worker) {
    const { data: pixels, width, height } = this.skyPixels;
    worker.postMessage({ type: "panorama", sky: { pixels, width, height, night: this.nightSky } });
  }
  syncGeometry(worker) {
    if (worker.meshVersion === this.geometryVersion) return;
    worker.postMessage({
      type: "geometry",
      layers: this.layers.map((l) => ({ positions: l.positions, indices: l.indices, hatchInfo: l.hatchInfo, parts: l.parts })),
    });
    worker.meshVersion = this.geometryVersion;
  }
  geometryWorker() {
    const worker = new Worker(new URL("./trace-worker.js", import.meta.url), { type: "module" });
    this.syncGeometry(worker);
    if (this.vertexColors.length) worker.postMessage({ type: "colors", colors: this.vertexColors });
    return worker;
  }
  traceSettings(width, height, camera = this.camera) {
    camera.updateMatrixWorld();
    return {
      type: "render",
      sceneRevision: this.sceneRevision,
      focusDistance: camera.position.distanceTo(this.controls.target),
      revision: this.revision,
      samples: this.samples,
      device: this.traceDevice,
      width,
      height,
      finish: { ...this.finish },
      section: this.section,
      range: stackRange(this.layers),
      matrix: camera.matrixWorld.elements.slice(),
      fov: camera.getEffectiveFOV(),
      aspect: camera.aspect,
      exposure: this.exposure,
      grid: this.grid.visible,
      surface: this.grid.style,
      floor: this.environment === "studio" || this.environment === "ocean",
      cube: this.environment === "cube" ? { ...this.cube, ...this.cubeBounds } : null,
      ocean: this.environment === "ocean",
      skyTurn: this.environment === "ocean" ? -this.sky.turn : 0,
      water: this.water,
      sunDirection: sunDirection(this.sky),
      sunlight: this.environment === "ocean" ? this.sky.light : defaultSky.light,
      denoise: this.denoise,
      effect: this.effect,
      heatmap: this.heatmap,
      drawing: this.drawing,
      displayRevision: this.displayRevision,
      layers: this.layers.map(({ y, thickness, visible, style }) => ({
        y,
        thickness,
        visible: visible && thickness > 0 && !this.section?.empty,
        style: { ...style },
      })),
    };
  }
  traceFailure(message) {
    this.stopTrace(true);
    this.trace = !this.renderer;
    this.traceBackend = this.trace ? "Ray tracer unavailable · " + message : null;
    this.onRenderState(message, true);
  }
}
