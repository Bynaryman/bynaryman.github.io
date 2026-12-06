import { shapeEffect } from "./view-effects.js";
import { appearanceBetween, readAppearance } from "./scene-state.js";
import { sunDirection } from "./bryce.js";
import { curveProgress, validCurve, speedCurveEditor } from "./speed-curve.js";
import { movieSize } from "./export-frame.js";
import { traceMovieFrame } from "./image-export.js";
import { movieEncoder, movieBitrate } from "./movie-export.js";
import { Vector3 } from "./lib/graphics.js";
import { scanPhase } from "./surface-effects.js";

const turn = 2 * Math.PI;
const up = new Vector3(0, 1, 0);
const ids = ["orbit", "sun", "sea", "slice", "keys", "signals", "placement"];
const $ = (id) => document.getElementById(id);

function captureKey(vp) {
  return { position: vp.camera.position.toArray(), target: vp.controls.target.toArray(), fov: vp.camera.fov, spacing: vp.spacing };
}
function validKey(key) {
  return (
    key &&
    [key.position, key.target].every((v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 100000)) &&
    Number.isFinite(key.fov) &&
    key.fov >= 1 &&
    key.fov <= 120 &&
    key.position.some((n, i) => Math.abs(n - key.target[i]) > 1e-8)
  );
}
function orbitOf(key) {
  const offset = new Vector3(...key.position).sub(new Vector3(...key.target)),
    radius = offset.length();
  return { radius, yaw: Math.atan2(offset.x, offset.z), polar: Math.acos(Math.max(-1, Math.min(1, offset.y / radius))) };
}
export function cameraBetween(start, end, t, seconds = 0) {
  const a = orbitOf(start),
    b = orbitOf(end),
    f = curveProgress(t, start.curve);
  const target = new Vector3(...start.target).lerp(new Vector3(...end.target), f);
  const shortest = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  const radius = a.radius * (b.radius / a.radius) ** f,
    polar = a.polar + (b.polar - a.polar) * f,
    yaw = a.yaw + shortest * f;
  const position = new Vector3().setFromSphericalCoords(radius, polar, yaw).add(target);
  const view = { position: position.toArray(), target: target.toArray(), fov: start.fov + (end.fov - start.fov) * f };
  if (start.spacing !== undefined && end.spacing !== undefined) view.spacing = start.spacing + (end.spacing - start.spacing) * f;
  if (start.scene && end.scene) view.scene = appearanceBetween(start.scene, end.scene, f, seconds);
  return view;
}
function applyKey(vp, key) {
  vp.setSpacing(key.spacing);
  vp.controls.target.fromArray(key.target);
  vp.camera.position.fromArray(key.position);
  vp.camera.fov = key.fov;
  vp.camera.updateProjectionMatrix();
  vp.camera.lookAt(vp.controls.target);
}
export function cameraAt(keys, t, duration = 0) {
  const at = Math.max(0, Math.min(1, t)) * (keys.length - 1);
  const i = Math.min(Math.floor(at), keys.length - 2);
  return cameraBetween(keys[i], keys[i + 1], at - i, duration / (keys.length - 1));
}
export function readShot(value = {}, sceneSpacing, appearance) {
  const effects = Array.isArray(value?.effects)
    ? ids.filter((id) => value.effects.includes(id))
    : [ids.includes(value?.preset) ? value.preset : "orbit"];
  const keys = (Array.isArray(value?.keys) ? value.keys : [value?.start, value?.end])
    .filter(validKey)
    .map(({ position, target, fov, spacing, scene, curve }) => {
      const key = { position, target, fov };
      const savedSpacing = Number.isFinite(spacing) && spacing >= 0 && spacing <= 100 ? spacing : sceneSpacing;
      if (savedSpacing !== undefined) key.spacing = savedSpacing;
      if (appearance) key.scene = readAppearance(scene, appearance);
      if (validCurve(curve)) key.curve = [...curve];
      return key;
    });
  return {
    effects,
    sunSpeed:
      Number.isFinite(value?.sunSpeed) && value.sunSpeed >= 0 && value.sunSpeed <= 720
        ? value.sunSpeed
        : effects.includes("sun")
          ? 360 / (Number.isFinite(value.duration) && value.duration >= 0.5 && value.duration <= 60 ? value.duration : 6)
          : 3,
    keys,
    duration: Number.isFinite(value?.duration) && value.duration >= 0.5 && value.duration <= 60 ? Math.round(value.duration * 2) / 2 : 6,
    size: [360, 720, 1080, 1440, 2160].includes(value?.size) ? value.size : 720,
    fps: [12, 24, 25, 30, 48, 50, 60].includes(value?.fps) ? value.fps : 24,
    quality: ["compact", "balanced", "high"].includes(value?.quality) ? value.quality : "balanced",
    renderer: ["preview", "trace"].includes(value?.renderer) ? value.renderer : null,
    samples: [1, 4, 16, 64, 256].includes(value?.samples) ? value.samples : 4,
    denoise: value?.denoise !== false,
  };
}
function previewTimeline(duration, fps, draw, signal) {
  const time = $("shot-time"),
    toggle = $("pause-shot");
  let seconds = 0,
    lastFrame = -1,
    start = performance.now(),
    playing = true,
    frame;
  const count = Math.round(duration * fps);
  time.max = count - 1;
  time.value = 0;
  toggle.textContent = "Pause";
  let drawRequest = 0;
  async function display() {
    const i = Math.min(count - 1, Math.floor(seconds * fps + 1e-7));
    const request = ++drawRequest;
    if (i !== lastFrame) {
      if ((await draw(i, count)) === false || request !== drawRequest || signal.aborted) return;
      lastFrame = i;
    }
    time.value = i;
    const label = (i / fps).toFixed(2);
    time.setAttribute("aria-valuetext", label + " seconds");
    $("movie-status").textContent = (playing ? "Playing" : "Paused") + " · " + label + " / " + duration + " s";
  }
  return new Promise((resolve, reject) => {
    let clock = 0,
      finished = false;
    function schedule() {
      const version = clock;
      frame = requestAnimationFrame((now) => tick(now, version));
    }
    function finish(error) {
      if (finished) return;
      finished = true;
      clock++;
      drawRequest++;
      cancelAnimationFrame(frame);
      time.oninput = toggle.onclick = null;
      signal.removeEventListener("abort", cancel);
      if (error) reject(error);
      else resolve();
    }
    const cancel = () => finish(signal.reason);
    async function tick(now, version) {
      try {
        if (version !== clock) return;
        seconds = Math.min(duration, Math.max(0, (now - start) / 1000));
        await display();
        if (!playing || signal.aborted || version !== clock) return;
        if (seconds >= duration) finish();
        else schedule();
      } catch (error) {
        finish(error);
      }
    }
    function pause() {
      clock++;
      cancelAnimationFrame(frame);
      playing = false;
      toggle.textContent = "Play";
    }
    time.oninput = () => {
      try {
        pause();
        seconds = Number(time.value) / fps;
        display().catch(finish);
      } catch (error) {
        finish(error);
      }
    };
    toggle.onclick = () => {
      if (playing) {
        pause();
        display().catch(finish);
        return;
      }
      if (lastFrame === count - 1) seconds = 0;
      playing = true;
      toggle.textContent = "Pause";
      start = performance.now() - seconds * 1000;
      schedule();
    };
    signal.addEventListener("abort", cancel, { once: true });
    schedule();
  });
}

export function moviePanel(vp, { filename, notice, selectMovieFrame, captureAppearance, applyAppearance, showAppearance, placement }) {
  const dialog = $("movie-dialog"),
    options = $("movie-options"),
    canvas = $("movie-frame"),
    list = $("key-list");
  let keys = [],
    job,
    playback,
    exporting = false,
    rendererChoice = null,
    automaticTurntable = true;

  function captureFrame() {
    return { ...captureKey(vp), scene: captureAppearance() };
  }
  function segmentIndex() {
    return Math.min(list.selectedIndex, keys.length - 2);
  }
  const showCurve = speedCurveEditor((curve) => {
    const index = segmentIndex();
    if (index >= 0) keys[index].curve = curve;
  });
  function state() {
    return {
      effects: ids.filter((id) => $("shot-" + id).checked),
      sunSpeed: Number($("shot-sun-speed").value),
      keys: [...keys],
      selectedKey: list.selectedIndex,
      automaticTurntable,
      duration: Number($("shot-duration").value),
      size: Number($("shot-size").value),
      fps: Number($("movie-fps").value),
      quality: $("movie-quality").value,
      renderer: rendererChoice,
      samples: Number($("movie-samples").value),
      denoise: $("movie-denoise").checked,
    };
  }
  function sync() {
    $("shot-sea").disabled = vp.environment !== "ocean" && !($("shot-keys").checked && keys.some((key) => key.scene?.environment === "ocean"));
    $("sky-sweep").checked = $("shot-sun").checked;
    $("shot-sun-speed").parentElement.hidden = !$("shot-sun").checked;
    const useKeys = $("shot-keys").checked,
      selected = list.selectedIndex;
    $("key-controls").hidden = !useKeys;
    showCurve(segmentIndex(), keys);
    $("key-add").disabled = !vp.layers.length;
    $("key-earlier").disabled = selected < 1;
    $("key-later").disabled = selected < 0 || selected === keys.length - 1;
    $("key-update").disabled = $("key-remove").disabled = selected < 0;
    const usable = !!vp.layers.length && (!useKeys || keys.length >= 2);
    $("play-shot").disabled = !usable || !vp.renderer;
    $("record-shot").disabled = !usable;
    const hint = $("movie-hint");
    hint.textContent =
      useKeys && keys.length < 2 ? "Add at least two keyframes to play this path." : !vp.renderer ? "Use ray tracing to export on this device." : "";
    hint.hidden = !hint.textContent;
  }
  function showKeys(selected) {
    const slider = $("shot-duration"),
      duration = Number(slider.value);
    $("shot-duration-value").value = duration + " s";
    slider.setAttribute("aria-valuetext", duration + " seconds");
    slider.style.setProperty("--fill", (100 * (duration - Number(slider.min))) / (Number(slider.max) - Number(slider.min)) + "%");
    list.replaceChildren(
      ...keys.map(
        (key, i) =>
          new Option(
            "Key " +
              (i + 1) +
              " · " +
              ((i * duration) / Math.max(1, keys.length - 1)).toFixed(1) +
              " s · " +
              key.scene.preset +
              " · " +
              key.spacing +
              "% spacing",
            i
          )
      )
    );
    list.selectedIndex = selected;
    sync();
  }
  function restore(value, appearance = captureAppearance()) {
    automaticTurntable = typeof value?.automaticTurntable === "boolean" ? value.automaticTurntable : !value;
    const s = readShot(value, vp.spacing, appearance);
    for (const id of ids) $("shot-" + id).checked = s.effects.includes(id);
    setSunSpeed(s.sunSpeed);
    keys = s.keys;
    $("shot-duration").value = s.duration;
    $("shot-size").value = s.size;
    $("movie-fps").value = s.fps;
    $("movie-quality").value = s.quality;
    rendererChoice = s.renderer;
    $("movie-samples").value = s.samples;
    $("movie-denoise").checked = s.denoise;
    const index = value?.selectedKey;
    showKeys(Number.isInteger(index) && index >= 0 && index < keys.length ? index : keys.length ? 0 : -1);
    if (options.open) {
      $("movie-renderer").value = !vp.renderer ? "trace" : rendererChoice ?? (vp.trace ? "trace" : "preview");
      exportFields();
    }
  }
  function exportFields() {
    const trace = $("movie-renderer").value === "trace";
    const styles = $("shot-keys").checked && keys.length >= 2 ? keys.map((k) => k.scene?.effect ?? vp.effect) : [vp.effect];
    const shapes = styles.filter(shapeEffect).length;
    const geometryOnly = shapes === styles.length;
    $("movie-trace-options").hidden = !trace || geometryOnly;
    const fps = Number($("movie-fps").value),
      [w, h] = movieSize(Number($("shot-size").value));
    const frames = Math.round(Number($("shot-duration").value) * fps);
    const mbps = movieBitrate(w, h, fps, $("movie-quality").value) / 1e6;
    const sampling = geometryOnly
      ? "one geometry pass per frame"
      : (shapes ? "up to " : "") + $("movie-samples").value + " " + ($("movie-samples").value === "1" ? "sample" : "samples") + "/pixel";
    $("movie-estimate").textContent =
      w + " × " + h + " · " + frames + " frames · " + mbps.toFixed(1) + " Mbps target" + (trace ? " · " + sampling : "");
  }
  function stop() {
    job?.abort();
    return playback;
  }
  function start(record) {
    if (!job) playback = play(record);
  }
  async function play(record) {
    if (job || !vp.layers.length) return;
    const shot = state(),
      trace = record && $("movie-renderer").value === "trace";
    if (!trace && !vp.renderer) return;
    const effects = new Set(shot.effects);
    if ($("shot-sea").disabled) effects.delete("sea");
    if ($("shot-signals").disabled) effects.delete("signals");
    if ($("shot-placement").disabled) effects.delete("placement");
    if (effects.has("keys") && keys.length < 2) return;
    const control = new AbortController(),
      signal = control.signal;
    job = control;
    exporting = record;
    const keyed = effects.has("keys");
    const initial = captureFrame(),
      cut = { ...vp.cut },
      light = vp.keyLight.position.clone(),
      skyAngle = vp.world.environmentRotation.y;
    const phase = vp.scanPosition(),
      r = vp.renderer,
      ratio = r?.getPixelRatio(),
      aspect = vp.camera.aspect;
    placement.pause();
    const placementMovie = effects.has("placement") && placement.movie();
    let signalMovie;
    let worker, encoder, blob, sentColors, sentSky;
    try {
      vp.movieActive = true;
      cancelAnimationFrame(vp.frame);
      vp.frame = 0;
      clearTimeout(vp.traceTimer);
      $("movie-title").textContent = record ? "Rendering movie" : "Movie preview";
      $("movie-status").textContent = record ? "Preparing export…" : "Playing…";
      $("preview-transport").hidden = record;
      dialog.showModal();
      if (effects.has("signals")) signalMovie = await vp.prepareSignalMovie(Math.round(shot.duration * shot.fps), signal);
      const [w, h] = movieSize(record ? shot.size : Math.min(shot.size, 450));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!trace) {
        r.setDrawingBufferSize(w, h, 1);
        const gl = r.getContext();
        if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h || gl.isContextLost())
          throw new Error("The GPU could not allocate this movie size.");
      }
      vp.camera.aspect = w / h;
      vp.camera.updateProjectionMatrix();
      if (effects.has("slice") && !cut.enabled) {
        vp.setCut({ ...cut, enabled: true, position: 20 });
        if (!effects.has("keys")) vp.setView("cut");
      }
      const base = captureKey(vp);
      const firstCut = keyed ? shot.keys[0].scene.cut : cut;
      const sliceStart = firstCut.enabled ? firstCut.position : 20;
      const authoredSlice = keyed && shot.keys.some((k) => k.scene.cut.enabled && k.scene.cut.position !== firstCut.position);
      let phaseAtFrame = phase;
      function pose(t, loop, seconds) {
        signalMovie?.show(t);
        const key = keyed ? cameraAt(shot.keys, t, shot.duration) : base;
        let frameCut = key.scene?.cut ?? cut;
        if (effects.has("slice")) {
          const position = authoredSlice ? frameCut.position : sliceStart + ((sliceStart > 75 ? 20 : 80) - sliceStart) * t * t * (3 - 2 * t);
          frameCut = { ...frameCut, enabled: true, position };
        }
        if (key.scene) applyAppearance({ ...key.scene, cut: frameCut });
        else if (effects.has("slice")) vp.setCut(frameCut);
        applyKey(vp, key);
        phaseAtFrame = key.scene?.scan.phase ?? scanPhase(phase, vp.scan.enabled ? vp.scan.speed : 0, seconds * 1000);
        if (effects.has("slice")) {
          const axis = vp.section.axis;
          const delta = ((frameCut.position - sliceStart) / 100) * vp.footprint[axis === 0 ? 0 : 1];
          vp.controls.target.setComponent(axis, vp.controls.target.getComponent(axis) + delta);
          vp.camera.position.setComponent(axis, vp.camera.position.getComponent(axis) + delta);
        }
        if (effects.has("orbit"))
          vp.camera.position
            .sub(vp.controls.target)
            .applyAxisAngle(up, turn * loop)
            .add(vp.controls.target);
        vp.camera.lookAt(vp.controls.target);
        vp.camera.updateMatrixWorld();
        const ocean = vp.environment === "ocean";
        const sweep = effects.has("sun") ? (seconds * shot.sunSpeed) / 360 : 0;
        const skyTurn = sweep - (ocean ? vp.sky.turn : 0);
        const waveTime = ocean && effects.has("sea") ? turn * loop : 0;
        const traceLight = ocean ? new Vector3(...sunDirection(vp.sky)) : new Vector3(-0.45, 0.83, 0.34);
        if (ocean) vp.keyLight.position.copy(traceLight).multiplyScalar(18);
        else vp.keyLight.position.set(-5, 9, -4);
        vp.keyLight.position.applyAxisAngle(up, turn * sweep);
        vp.world.environmentRotation.y = turn * skyTurn;
        if (vp.ocean) {
          vp.ocean.uniforms.skyTurn.value = skyTurn;
          vp.ocean.uniforms.waveTime.value = waveTime;
        }
        return {
          skyTurn,
          waveTime,
          motionSunDirection: traceLight
            .clone()
            .applyAxisAngle(up, turn * sweep)
            .toArray(),
          denoise: shot.denoise,
        };
      }
      function preview() {
        vp.drawPreview(phaseAtFrame, vp.camera);
        ctx.drawImage(vp.canvas, 0, 0, w, h);
        vp.signalOverlay?.composite(ctx, vp.camera);
      }
      if (record) {
        encoder = await movieEncoder(canvas, shot.fps, shot.quality);
        signal.throwIfAborted();
        if (trace) {
          worker = vp.geometryWorker();
          sentColors = vp.vertexColors;
        }
        const count = Math.round(shot.duration * shot.fps);
        for (let i = 0; i < count; i++) {
          if (placementMovie) await placementMovie.show(i / (count - 1), signal);
          signal.throwIfAborted();
          const motion = pose(i / (count - 1), i / count, i / shot.fps);
          const label = (shapeEffect(vp.effect) ? "Drawing geometry for" : trace ? "Ray tracing" : "Rendering") + " frame " + (i + 1) + " / " + count;
          $("movie-status").textContent = label;
          if (trace) {
            if (!shapeEffect(vp.effect) && vp.environment === "ocean" && sentSky !== vp.skyPixels) {
              vp.sendSky(worker);
              sentSky = vp.skyPixels;
            }
            if (sentColors !== vp.vertexColors) {
              sentColors = vp.vertexColors;
              worker.postMessage({ type: "colors", colors: sentColors });
            }
            await traceMovieFrame(
              vp,
              worker,
              ctx,
              shot.samples,
              phaseAtFrame,
              signal,
              (pct) => {
                $("movie-status").textContent = label + " · " + pct + "%";
              },
              motion
            );
            vp.signalOverlay?.composite(ctx, vp.camera);
          } else preview();
          signal.throwIfAborted();
          await encoder.add(i);
          // Yield to input and show progress even with a synchronous encoder.
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        signal.throwIfAborted();
        $("movie-status").textContent = "Finishing movie…";
        blob = await encoder.finish();
        signal.throwIfAborted();
      } else {
        await previewTimeline(
          shot.duration,
          shot.fps,
          async (i, count) => {
            if (placementMovie && !(await placementMovie.show(i / (count - 1), signal))) return false;
            if (signal.aborted) return false;
            pose(i / (count - 1), i / count, i / shot.fps);
            preview();
          },
          signal
        );
      }
    } catch (error) {
      blob = null;
      if (!signal.aborted) notice(error.message || "Could not render movie.");
    } finally {
      worker?.terminate();
      try {
        await encoder?.close();
      } finally {
        if (placementMovie) {
          try {
            await placementMovie.restore();
          } catch (error) {
            notice(error.message);
          }
        }
        signalMovie?.restore();
        if (keyed) applyAppearance(initial.scene);
        else if (effects.has("slice")) vp.setCut(cut);
        vp.keyLight.position.copy(light);
        vp.world.environmentRotation.y = skyAngle;
        if (vp.ocean) {
          vp.ocean.uniforms.skyTurn.value = vp.environment === "ocean" ? -vp.sky.turn : 0;
          vp.ocean.uniforms.waveTime.value = 0;
        }
        vp.camera.aspect = aspect;
        applyKey(vp, initial);
        vp.controls.update();
        if (!trace) r.setDrawingBufferSize(vp.viewportWidth, vp.viewportHeight, ratio);
        vp.movieActive = false;
        if (keyed) vp.setScan(vp.scan, initial.scene.scan.phase);
        vp.resize();
        vp.camera.updateMatrixWorld();
        vp.drawPreview();
        vp.drawAxes();
        if (vp.trace && vp.traced.hidden) vp.update();
        dialog.close();
        job = null;
        exporting = false;
      }
    }
    if (blob && !signal.aborted) {
      const a = document.createElement("a"),
        url = URL.createObjectURL(blob);
      a.href = url;
      a.download = filename() + "-" + ([...effects].join("-") || "movie") + (blob.type === "video/mp4" ? ".mp4" : ".webm");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }
  function setSunSpeed(speed) {
    for (const id of ["shot-sun-speed", "sky-speed"]) {
      const input = $(id);
      input.max = Math.max(60, speed);
      input.value = speed;
      input.style.setProperty("--fill", (100 * speed) / Number(input.max) + "%");
      $(id + "-value").textContent = Number(speed.toFixed(2)) + "°/s";
    }
  }
  for (const id of ["shot-sun-speed", "sky-speed"]) $(id).oninput = (e) => setSunSpeed(Number(e.target.value));
  $("sky-sweep").onchange = (e) => {
    $("shot-sun").checked = e.target.checked;
    sync();
  };
  setSunSpeed(3);
  for (const id of ids) $("shot-" + id).onchange = sync;
  $("shot-orbit").onchange = () => {
    automaticTurntable = false;
    sync();
  };
  $("shot-keys").onchange = () => {
    if (automaticTurntable) $("shot-orbit").checked = !$("shot-keys").checked;
    sync();
  };
  $("shot-duration").oninput = () => showKeys(list.selectedIndex);
  list.onchange = () => {
    const key = keys[list.selectedIndex];
    if (key) {
      applyAppearance(key.scene);
      applyKey(vp, key);
      showAppearance(key.scene);
      vp.controls.update();
      vp.update();
    }
    sync();
  };
  $("key-add").onclick = () => {
    keys.push(captureFrame());
    showKeys(keys.length - 1);
  };
  $("key-update").onclick = () => {
    if (list.selectedIndex < 0) return;
    Object.assign(keys[list.selectedIndex], captureFrame());
    showKeys(list.selectedIndex);
  };
  $("key-remove").onclick = () => {
    const i = list.selectedIndex;
    keys.splice(i, 1);
    showKeys(Math.min(i, keys.length - 1));
  };
  function move(delta) {
    const i = list.selectedIndex,
      j = i + delta;
    if (i < 0 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    showKeys(j);
  }
  $("key-earlier").onclick = () => move(-1);
  $("key-later").onclick = () => move(1);
  $("play-shot").onclick = () => start(false);
  $("record-shot").onclick = () => {
    $("movie-renderer").options[0].disabled = !vp.renderer;
    $("movie-renderer").value = !vp.renderer ? "trace" : rendererChoice ?? (vp.trace ? "trace" : "preview");
    exportFields();
    options.showModal();
    selectMovieFrame();
  };
  $("movie-renderer").onchange = () => {
    rendererChoice = $("movie-renderer").value;
    exportFields();
  };
  for (const id of ["movie-fps", "movie-samples", "shot-size", "movie-quality"]) $(id).addEventListener("change", exportFields);
  $("movie-options-close").onclick = () => options.close();
  $("movie-export-form").onsubmit = (e) => {
    e.preventDefault();
    options.close();
    start(true);
  };
  $("stop-movie").onclick = stop;
  dialog.oncancel = (e) => {
    e.preventDefault();
    stop();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && !exporting) stop();
  });
  sync();
  return { sync, state, restore, stop };
}
