import { transactions, transactionSteps } from "./design02-signals.js";
import { signalProcess } from "./signal-engine.js";
import { SignalOverlay } from "./signal-overlay.js";
import { displayBits } from "./waveform.js";

const $ = (id) => document.getElementById(id);
const low = [43, 93, 150, 115],
  high = [55, 242, 232, 226],
  changed = [255, 170, 55, 248],
  unknown = [172, 127, 186, 152],
  floating = [150, 151, 158, 125];
const peColor = [
  [87, 174, 255],
  [51, 201, 154],
  [255, 183, 74],
  [204, 134, 237],
];
function stamp(t, scale) {
  const m = /^(\d+)\s*(s|ms|us|ns|ps|fs)$/.exec(scale);
  if (!m) return t + " ticks";
  const units = ["s", "ms", "µs", "ns", "ps", "fs"];
  let n = t * Number(m[1]),
    i = units.indexOf(m[2] === "us" ? "µs" : m[2]);
  while (n >= 1000 && i > 0) {
    n /= 1000;
    i--;
  }
  return Number(n.toFixed(4)) + " " + units[i];
}

export function signalPanel(vp, showRange) {
  const overlay = new SignalOverlay($("signal-overlay"), vp);
  vp.signalOverlay = overlay;
  let layout,
    file,
    pdk,
    mode = "off",
    engine,
    wave,
    labels = [],
    groups = [],
    wires = 0,
    fets = 0,
    values,
    previous,
    pending = 0;
  let replay,
    frame,
    loadedFile,
    usingDemo = false,
    serial = 0,
    clockTimer,
    playFrame,
    clocking = false,
    playing = false,
    overlayError = "",
    engineError = "",
    waveError = "";
  let expectedTime = 0,
    search = [],
    samplePending = false,
    sampleQueued = false;
  let example = null,
    exampleTimer;
  for (const [i, test] of transactions.entries()) $("signal-vector").add(new Option(test.name, String(i)));
  function stopExample() {
    clearTimeout(exampleTimer);
    example = null;
    $("signal-run-vector").textContent = "Run example";
  }
  function advanceExample() {
    if (!example || pending) return;
    const cmd = example.steps[example.index];
    if (cmd?.type === "readResult") {
      let n = 0;
      for (let i = 0; i < 8; i++) n |= values[labels.find((p) => p.name === "uo_out[" + i + "]").id] << i;
      example.outputs.push(n);
    }
    example.index++;
    if (example.index === example.steps.length) {
      $("signal-result").textContent = "Live: " + example.outputs.join(", ") + " · Gate-level: " + example.test.output.join(", ");
      stopExample();
      return;
    }
    $("signal-result").textContent = "Step " + (example.index + 1) + " / " + example.steps.length;
    exampleTimer = setTimeout(() => commands(example.steps[example.index]), 1000 / Math.max(0.25, Math.min(30, Number($("signal-hz").value) || 2)));
  }
  function stopClock() {
    clearTimeout(clockTimer);
    clocking = false;
    $("signal-clock").textContent = "Run clock";
  }
  function stopPlay() {
    cancelAnimationFrame(playFrame);
    playing = false;
    $("vcd-play").textContent = "Play trace";
  }
  function stopWave() {
    stopPlay();
    wave?.terminate();
    wave = null;
    replay = frame = null;
    samplePending = sampleQueued = false;
    serial++;
    search = [];
  }
  function stopEngine() {
    stopExample();
    stopClock();
    engine?.terminate();
    engine = null;
    labels = [];
    groups = [];
    wires = fets = 0;
    liveWarning = "";
    values = previous = null;
    pending = 0;
  }
  function note() {
    const ready = !!values;
    $("live-controls").hidden = mode !== "live" || !ready;
    $("replay-controls").hidden = mode !== "replay";
    $("vcd-transport").hidden = mode !== "replay" || !replay;
    $("signal-wire-controls").hidden = mode === "off" || !ready;
    $("shot-signals-row").hidden = mode !== "replay" || !replay;
    $("shot-signals").disabled = $("shot-signals-row").hidden;
    $("signal-example").hidden = !layout?.design02Recording || !((mode === "live" && ready) || (mode === "replay" && usingDemo && replay));
    $("signal-run-vector").hidden = mode !== "live";
    $("vcd-demo").hidden = !layout?.design02Recording;
    $("signal-demo").hidden = !!layout?.design02Recording;
    $("signal-visible-row").hidden = mode === "off" || !(groups.length || layout?.peRects?.length);
    $("signal-legend").hidden = mode === "off" || !ready;
    $("signal-legend").textContent = mode === "live" ? "High · cyan　Low · blue　Changed · amber" : "High · cyan　Low · blue　X · violet　Z · gray";
    let message;
    if (mode === "off")
      message = layout?.peMapped
        ? "Choose a source to inspect this chip."
        : "Use a supported transistor layout for live signals, or open a VCD recording.";
    if (mode === "live")
      message =
        engineError ||
        (ready
          ? wires.toLocaleString() + " wires · " + fets.toLocaleString() + " FETs · " + (lastSettled ? "settled" : "propagating")
          : "Extracting connectivity…");
    if (mode === "replay")
      message =
        waveError ||
        (replay
          ? (usingDemo ? "Design02 · five gate-level transactions" : loadedFile?.name) + " · " + (frame?.mapped ?? 0) + " pin labels mapped"
          : wave
            ? "Reading waveform…"
            : "Open a digital VCD to replay its recorded signals.");
    if (mode === "replay" && engineError) message += " " + engineError;
    if (mode === "live" && liveWarning) message += " " + liveWarning;
    if (overlayError && mode !== "off") message += " " + overlayError;
    if ($("signal-status").textContent !== message) $("signal-status").textContent = message;
  }
  let lastSettled = true,
    liveWarning = "";
  function geometry() {
    const items = [...groups];
    if (mode === "replay" && layout?.peRects?.length) {
      const data = layout.peRects.slice();
      for (let j = 4; j < data.length; j += 5) data[j] += wires;
      items.unshift({ key: "67/20", data, region: true });
    }
    overlay.visible = false;
    overlay.colors = null;
    if (items.length && !overlayError)
      try {
        overlay.setGroups(items);
      } catch (e) {
        overlayError = e.message;
        overlay.release();
      }
    else overlay.release();
    paint();
  }
  function renderReadout(container, pairs) {
    const node = $(container);
    if (node.childElementCount !== pairs.length) node.replaceChildren(...pairs.map(() => document.createElement("span")));
    for (let i = 0; i < pairs.length; i++) if (node.children[i].textContent !== pairs[i]) node.children[i].textContent = pairs[i];
  }
  function paint() {
    const focus = Number($("signal-probe").value ?? -1);
    const colors = new Uint8Array(4 * (wires + 4));
    const live = mode === "live" && values;
    const recorded = mode === "replay" && frame;
    if (live) {
      for (let i = 2; i < wires; i++)
        if (focus < 0 || focus === i) colors.set(previous && previous[i] !== values[i] ? changed : values[i] ? high : low, i * 4);
    } else if (recorded) {
      for (const [i, p] of labels.entries()) {
        const v = frame.wires[i];
        if (p.id < 2 || !v || v === "-" || (focus >= 0 && p.id !== focus)) continue;
        colors.set(v === "1" ? high : v === "0" ? low : v === "x" ? unknown : floating, 4 * p.id);
      }
      const readings = [];
      if (layout?.peMapped)
        frame.pe.forEach((bits, j) => {
          if (!bits) return;
          readings.push("PE" + ["11", "12", "21", "22"][j] + " " + displayBits(bits, 8));
          if (focus >= 0) return;
          const n = parseInt(bits, 2);
          colors.set(/[^01]/.test(bits) ? unknown : [...peColor[j].map((c) => Math.round(c * (0.28 + (0.72 * n) / 255))), 204], 4 * (wires + j));
        });
      renderReadout("signal-pes", readings);
      $("vcd-probe-value").textContent = frame.probe;
    }
    const seen = new Map(labels.map((p, i) => [p.name, live ? String(values[p.id]) : recorded ? frame.wires[i] : "-"]));
    const readings = [];
    for (const pin of ["clk", "rst_n", "ui_in", "uio_in", "uo_out", "uio_out"]) {
      if (seen.has(pin)) {
        readings.push(pin + " " + (seen.get(pin) ?? "—"));
        continue;
      }
      if (!seen.has(pin + "[0]")) continue;
      const word = Array.from({ length: 8 }, (_, i) => seen.get(pin + "[" + (7 - i) + "]") ?? "-").join("");
      if (/^[01xz]{8}$/.test(word)) readings.push(pin + " " + displayBits(word, 8));
    }
    if (focus >= 0) {
      const probe = labels.find((p) => p.id === focus);
      if (probe) readings.push(probe.name + " " + (seen.get(probe.name) ?? "—"));
      else if (live) readings.push("Wire #" + focus + " " + values[focus]);
    }
    renderReadout("signal-pins", readings);
    overlay.visible = !!(live || recorded) && $("signal-visible").checked && !overlayError;
    overlay.setColors(colors);
  }
  function commands(cmd) {
    if (!engine || !values || mode !== "live") return;
    pending++;
    engine.postMessage(cmd);
  }
  function scheduleClock() {
    if (!clocking || pending) return;
    clearTimeout(clockTimer);
    clockTimer = setTimeout(
      () => {
        if (vp.movieActive) scheduleClock();
        else commands({ type: "cycle" });
      },
      1000 / Math.max(0.25, Math.min(30, Number($("signal-hz").value) || 2))
    );
  }
  function showInputs() {
    const pin = $("signal-input").value,
      found = labels.find((p) => p.name === pin);
    $("signal-toggle").textContent = found ? "Set " + (values[found.id] ? "low" : "high") : "Toggle";
    $("signal-toggle").disabled = !found;
    for (const id of ["ui", "uio"]) {
      let num = 0;
      for (let i = 0; i < 8; i++) {
        const p = labels.find((p) => p.name === id + "_in[" + i + "]");
        if (p) num |= values[p.id] << i;
      }
      if (document.activeElement !== $("signal-" + id)) $("signal-" + id).value = num;
    }
  }
  function startEngine() {
    if (engine || engineError) return;
    if (!pdk || !layout.roots.includes(layout.name)) {
      engineError = !pdk ? "Live extraction needs a supported process layout with labelled supplies." : "Select the top cell to extract its wiring.";
      note();
      return;
    }
    const worker = (engine = new Worker(new URL("./signal-worker.js", import.meta.url), { type: "module" }));
    function failed(error) {
      if (worker !== engine) return;
      stopEngine();
      engineError = error;
      geometry();
      note();
    }
    worker.onerror = () => failed("The extraction worker stopped. Reopen the mode to retry.");
    worker.onmessage = ({ data }) => {
      if (engine !== worker) return;
      if (data.type === "error") {
        failed(data.error);
        return;
      }
      if (data.type === "ready") {
        ({ groups, labels, wires, fets } = data);
        const unique = labels.filter((p) => p.id >= 2);
        $("signal-probe").replaceChildren(new Option("All mapped wires", "-1"), ...unique.map((p) => new Option(p.name, String(p.id))));
        const tt = unique.some((p) => p.name.startsWith("ui_in["));
        const inputs = tt ? unique.filter((p) => /^(clk|rst_n|ena|(ui_in|uio_in)\[\d+\])$/.test(p.name)) : unique;
        $("signal-input").replaceChildren(...inputs.map((p) => new Option(p.name, p.name)));
        $("signal-buses").hidden = !tt;
        for (const id of ["signal-cycle", "signal-clock", "signal-edge"]) $(id).disabled = !unique.some((p) => p.name === "clk");
        $("signal-reset").disabled = !unique.some((p) => p.name === "rst_n");
        wave?.postMessage({ type: "bind", labels });
        if (replay) sample();
        geometry();
        return;
      }
      liveWarning = data.warning ?? "";
      if (liveWarning) {
        stopClock();
        stopExample();
      }
      previous = values;
      values = data.values;
      lastSettled = data.settled;
      pending = Math.max(0, pending - 1);
      if (mode === "live") {
        showInputs();
        paint();
        scheduleClock();
        advanceExample();
      }
      note();
    };
    worker.postMessage({ type: "open", file, pdk, cell: layout.name, origin: layout.origin, scale: vp.worldPerMicron });
  }
  function sample() {
    if (!wave || !replay) return;
    const t = Number($("vcd-time").value);
    showRange("vcd-time", stamp(t, replay.scale));
    if (usingDemo) $("signal-vector").value = String(Math.max(0, Math.min(4, Math.floor((t - 200000) / 2500000))));
    serial++;
    if (samplePending) {
      sampleQueued = true;
      return;
    }
    samplePending = true;
    wave.postMessage({ type: "sample", serial, time: t, probe: $("vcd-probe").value });
  }
  function suggestions() {
    const v = $("vcd-probe").value.toLowerCase();
    const subset = [];
    for (const path of search) {
      if (path.toLowerCase().includes(v)) subset.push(new Option(path));
      if (subset.length >= 100) break;
    }
    $("vcd-names").replaceChildren(...subset);
  }
  function openWave(upload) {
    stopWave();
    waveError = "";
    loadedFile = upload;
    usingDemo = !upload;
    const worker = (wave = new Worker(new URL("./waveform-worker.js", import.meta.url), { type: "module" }));
    function failed(error) {
      if (wave !== worker) return;
      stopWave();
      waveError = error;
      paint();
      note();
    }
    worker.onerror = () => failed("The waveform reader stopped. Try a smaller capture.");
    worker.onmessage = ({ data }) => {
      if (worker !== wave) return;
      if (data.type === "error") {
        failed(data.error);
        return;
      }
      if (data.type === "loaded") {
        replay = data;
        search = data.paths;
        $("vcd-time").max = data.duration;
        $("vcd-time").value = Math.min(expectedTime, data.duration);
        expectedTime = 0;
        $("vcd-probe").value = search.find((p) => p.endsWith(".PE11_acc")) ?? search.find((p) => p.endsWith(".clk")) ?? search[0];
        worker.postMessage({ type: "bind", labels });
        suggestions();
        sample();
      } else {
        samplePending = false;
        if (data.serial === serial) {
          frame = data;
          paint();
        }
        if (sampleQueued) {
          sampleQueued = false;
          sample();
        }
      }
      note();
    };
    worker.postMessage({ type: "load", file: upload, demo: !upload, labels });
    paint();
    note();
  }
  function select(next, time = 0) {
    if (!layout) return;
    setPicking(false);
    mode = ["live", "replay"].includes(next) ? next : "off";
    $("signal-mode").value = mode;
    stopExample();
    $("signal-result").textContent = "";
    stopClock();
    stopWave();
    expectedTime = time;
    engineError = engine ? engineError : "";
    waveError = "";
    if (mode === "off") {
      stopEngine();
      overlayError = "";
    }
    geometry();
    if (mode !== "off") startEngine();
    if (mode === "replay" && (loadedFile || layout.design02Recording)) openWave(loadedFile);
    if (mode === "live") {
      $("signal-vector").value = "2";
      if (values) showInputs();
    }
    $("signal-caveat").textContent = layout.design02Recording
      ? "On Design02, the switch simulation differs from the gate-level replay on C12 bit 7 in all five examples."
      : "Wave steps show logic settling. They use no calibrated wire delay.";
    note();
  }
  let picking = false;
  function setPicking(on) {
    picking = on;
    $("signal-pick").setAttribute("aria-pressed", String(on));
    $("signal-pick").textContent = on ? "Click a wire…" : "Pick in view";
    vp.canvas.classList.toggle("picking-wire", on);
  }
  $("signal-pick").onclick = () => {
    setPicking(!picking);
    if (picking) {
      $("signal-probe").value = "-1";
      $("signal-visible").checked = true;
      paint();
    }
  };
  vp.canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (!picking) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const b = vp.canvas.getBoundingClientRect();
      const id = overlay.pick((2 * (e.clientX - b.left)) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height);
      if (id < 0) return;
      const picker = $("signal-probe");
      if (![...picker.options].some((o) => o.value === String(id))) {
        picker.querySelector("[data-unnamed]")?.remove();
        const o = new Option("Wire #" + id, String(id));
        o.dataset.unnamed = "";
        picker.add(o);
      }
      picker.value = String(id);
      setPicking(false);
      paint();
    },
    true
  );
  $("signal-mode").onchange = (e) => select(e.target.value);
  $("signal-visible").onchange = $("signal-probe").onchange = paint;
  $("signal-input").onchange = showInputs;
  $("signal-toggle").onclick = () => {
    stopExample();
    const pin = $("signal-input").value,
      p = labels.find((w) => w.name === pin);
    if (p) commands({ type: "input", pin, value: !values[p.id] });
  };
  for (const id of ["ui", "uio"])
    $("signal-" + id).onchange = (e) => {
      stopExample();
      const n = e.target.valueAsNumber;
      if (!Number.isInteger(n) || n < 0 || n > 255) {
        showInputs();
        return;
      }
      commands({ type: "input", pin: id + "_in", value: n });
    };
  for (const type of ["wave", "settle", "cycle", "edge", "reset"])
    $("signal-" + type).onclick = () => {
      stopExample();
      stopClock();
      commands({ type });
    };
  $("signal-clock").onclick = () => {
    stopExample();
    if (clocking) {
      stopClock();
      return;
    }
    clocking = true;
    $("signal-clock").textContent = "Pause clock";
    scheduleClock();
  };
  $("signal-vector").onchange = () => {
    stopExample();
    $("signal-result").textContent = "";
    if (mode === "replay" && usingDemo && replay) {
      stopPlay();
      $("vcd-time").value = 200000 + 2500000 * Number($("signal-vector").value);
      sample();
    }
  };
  $("signal-run-vector").onclick = () => {
    if (example) {
      stopExample();
      $("signal-result").textContent = "Stopped.";
      return;
    }
    if (pending) return;
    stopClock();
    const test = transactions[Number($("signal-vector").value)];
    example = { test, steps: transactionSteps(test), index: -1, outputs: [] };
    $("signal-run-vector").textContent = "Stop example";
    advanceExample();
  };
  $("vcd-open").onclick = () => $("vcd-file").click();
  $("vcd-file").onchange = (e) => {
    const upload = e.target.files[0];
    e.target.value = "";
    if (upload) openWave(upload);
  };
  $("vcd-demo").onclick = () => openWave(null);
  $("vcd-probe").oninput = () => {
    suggestions();
    sample();
  };
  $("vcd-time").oninput = () => {
    stopPlay();
    sample();
  };
  $("vcd-play").onclick = () => {
    if (playing) {
      stopPlay();
      return;
    }
    const slider = $("vcd-time");
    if (Number(slider.value) >= replay.duration) slider.value = 0;
    let t = Number(slider.value),
      before = performance.now(),
      last = 0;
    playing = true;
    $("vcd-play").textContent = "Pause trace";
    function tick(now) {
      if (!playing) return;
      if (!vp.movieActive) t = Math.min(replay.duration, t + ((now - before) * replay.duration * Number($("vcd-speed").value)) / 12000);
      before = now;
      if (now - last >= 33 || t === replay.duration) {
        last = now;
        slider.value = Math.round(t);
        sample();
      }
      if (t === replay.duration) stopPlay();
      else playFrame = requestAnimationFrame(tick);
    }
    playFrame = requestAnimationFrame(tick);
  };
  vp.prepareSignalMovie = async (count, signal) => {
    if (!wave || !replay || mode !== "replay") throw Error("Open a VCD or the Design02 recording first.");
    stopPlay();
    const channel = new MessageChannel();
    const frames = await new Promise((resolve, reject) => {
      const abort = () => {
        channel.port1.close();
        reject(signal.reason);
      };
      if (signal.aborted) {
        abort();
        return;
      }
      signal.addEventListener("abort", abort, { once: true });
      channel.port1.onmessage = ({ data }) => {
        channel.port1.close();
        signal.removeEventListener("abort", abort);
        if (data.error) reject(Error(data.error));
        else resolve(data);
      };
      wave.postMessage({ type: "timeline", count, probe: $("vcd-probe").value, port: channel.port2 }, [channel.port2]);
    });
    const saved = frame;
    return {
      show(t) {
        frame = frames[Math.round(t * (count - 1))];
        paint();
      },
      restore() {
        frame = saved;
        paint();
      },
    };
  };
  return {
    install(mesh, source) {
      stopWave();
      stopEngine();
      overlayError = engineError = waveError = "";
      layout = mesh;
      file = source;
      loadedFile = null;
      pdk = signalProcess(vp.layers, mesh.cellNames);
      select("off");
    },
    select,
    projectState() {
      return { mode, file: loadedFile, time: replay ? Number($("vcd-time").value) : expectedTime, visible: $("signal-visible").checked };
    },
    restoreProject(session) {
      if (!session) return;
      loadedFile = session.file;
      $("signal-visible").checked = session.visible !== false;
      select(session.mode, session.time);
    },
    shareNote() {
      return mode === "live"
        ? " The live circuit opens at reset."
        : mode === "replay" && !usingDemo
          ? " The recipient can load the same local VCD."
          : "";
    },
    shared() {
      if (mode === "live") return { mode };
      return mode === "replay" && usingDemo && replay ? { mode, time: Number($("vcd-time").value) } : null;
    },
  };
}
