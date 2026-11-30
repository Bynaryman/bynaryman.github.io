import { readWaveform, waveformBindings, bitsAt, bitAt, displayBits } from "./waveform.js";
let trace, bindings;
function sample(time, path) {
  const probe = bindings.paths.get(path);
  return {
    wires: bindings.wires.map((b) => (b ? bitAt(bitsAt(b.v, time), b.index) : "-")).join(""),
    pe: bindings.pes.map((v) => bitsAt(v, time)),
    probe: probe ? displayBits(bitsAt(probe, time), probe.size) : "—",
    mapped: bindings.mapped,
  };
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      const text = data.file
        ? await data.file.text()
        : await fetch(new URL("./assets/design02-activity.vcd", import.meta.url)).then((r) => {
            if (!r.ok) throw Error("The Design02 recording could not be loaded.");
            return r.text();
          });
      trace = readWaveform(text);
      bindings = waveformBindings(trace, data.labels);
      postMessage({ type: "loaded", paths: trace.vars.map((v) => v.path), duration: trace.duration, scale: trace.scale });
    } else if (data.type === "bind" && trace) {
      bindings = waveformBindings(trace, data.labels);
    } else if (data.type === "sample" && trace) {
      postMessage({ type: "frame", serial: data.serial, ...sample(data.time, data.probe) });
    } else if (data.type === "timeline" && trace) {
      const frames = Array.from({ length: data.count }, (_, i) => sample(Math.round((trace.duration * i) / Math.max(1, data.count - 1)), data.probe));
      data.port.postMessage(frames);
      data.port.close();
    }
  } catch (error) {
    if (data.port) {
      data.port.postMessage({ error: error.message });
      data.port.close();
    } else postMessage({ type: "error", error: error.message });
  }
};
