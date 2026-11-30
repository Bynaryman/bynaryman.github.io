import { WASI, File, Fd, PreopenDirectory, ConsoleStdout } from "./lib/wasi.js";

// The Explorer ABI exports rectangles in nm, six int32s per rectangle.
// The order matches LayerID in Tiny Tapeout Explorer's src/cells.h.
const layerKeys = {
  sky130A: ["65/20", "65/20", "66/20", "66/44", "67/20", "67/44", "68/20", "68/44", "69/20", "69/44", "70/20", "70/44", "71/20", "71/44", "72/20"],
  "ihp-sg13g2": ["1/0", "1/0", "5/0", "6/0", "8/0", "19/0", "10/0", "29/0", "30/0", "49/0", "50/0", "66/0", "67/0", "125/0", "126/0"],
  "ihp-sg13cmos5l": ["1/0", "1/0", "5/0", "6/0", "8/0", "19/0", "10/0", "29/0", "30/0", "49/0", "50/0", "125/0", "126/0"],
  gf180mcuD: ["22/0", "22/0", "30/0", "33/0", "34/0", "35/0", "36/0", "38/0", "42/0", "40/0", "46/0", "41/0", "81/0"],
};
export function signalProcess(layers, names) {
  if (names.some((n) => n.startsWith("sg13cmos5l_"))) return "ihp-sg13cmos5l";
  if (names.some((n) => n.startsWith("sg13g2_"))) return "ihp-sg13g2";
  if (names.some((n) => n.startsWith("gf180mcu_"))) return "gf180mcuD";
  if (layers.some((l) => l.key === "66/20") && layers.some((l) => l.key === "68/20")) return "sky130A";
  return null;
}
export async function extractSignals(bytes, binary, { pdk, cell, origin, scale }) {
  if (!Object.hasOwn(layerKeys, pdk)) throw Error("This layout needs a supported process layer map.");
  const decoder = new TextDecoder();
  let top = "",
    error = "";
  const stream = () =>
    new ConsoleStdout((b) => {
      const line = decoder.decode(b);
      const match = line.match(/Top cell: ([^\n]+)/);
      if (match) top = match[1].trim();
      if (line.includes("Error:")) error = line.trim().slice(0, 220);
    });
  const name = bytes[0] === 37 ? "chip.oas" : "chip.gds";
  const wasi = new WASI(["explorer"], [], [new Fd(), stream(), stream(), new PreopenDirectory(".", new Map([[name, new File(bytes)]]))]);
  const { instance } = await WebAssembly.instantiate(binary, { wasi_snapshot_preview1: wasi.wasiImport });
  wasi.initialize(instance);
  const w = instance.exports;
  w.wasm_arena_init(1);
  function string(s) {
    const data = new TextEncoder().encode(s + "\0"),
      ptr = w.wasm_malloc(data.length);
    new Uint8Array(w.memory.buffer, ptr, data.length).set(data);
    return ptr;
  }
  if (!w.wasm_load_file(string(name), string(pdk)) || !w.wasm_process())
    throw Error(error || "Connectivity extraction failed. The top cell needs labelled power and ground.");
  if (top !== cell) throw Error("The extractor selected " + (top || "a different root") + ". Open its top cell to align the wires.");
  const ram = w.memory.buffer,
    strings = new Uint8Array(ram),
    labels = [];
  for (let i = 0; i < w.wasm_labeledCount(); i++) {
    const p = w.wasm_circuit_get_labeled_name(i);
    labels.push({ name: decoder.decode(strings.subarray(p, strings.indexOf(0, p))), id: w.wasm_circuit_get_labeled_id(i) });
  }
  const rects = new Int32Array(ram, w.wasm_flatRects_ptr(), w.wasm_flatRects_size() / 4);
  const offsets = new Uint32Array(ram, w.wasm_flatLayerOffsets_ptr(), w.wasm_flatLayerOffsets_size() / 4);
  const groups = [];
  layerKeys[pdk].forEach((key, idx) => {
    const lo = offsets[idx + 4] * 6,
      hi = offsets[idx + 5] * 6;
    let count = 0;
    for (let j = lo; j < hi; j += 6) if (rects[j + 4] >= 2) count++;
    if (!count) return;
    const data = new Float32Array(count * 5);
    let p = 0;
    for (let j = lo; j < hi; j += 6) {
      if (rects[j + 4] < 2) continue;
      data[p++] = (rects[j] * 0.001 - origin[0]) * scale;
      data[p++] = -(rects[j + 1] * 0.001 - origin[1]) * scale;
      data[p++] = (rects[j + 2] * 0.001 - origin[0]) * scale;
      data[p++] = -(rects[j + 3] * 0.001 - origin[1]) * scale;
      data[p++] = rects[j + 4];
    }
    groups.push({ key, data });
  });
  const wires = w.wasm_wireData_size();
  const ids = new Map(labels.map((p) => [p.name, p.id]));
  function drive(pin, value) {
    const id = ids.get(pin);
    if (id === undefined || id < 2) return;
    w.wasm_circuit_set_input(id, value ? 1 : 0);
  }
  function value(id) {
    return new Uint8Array(w.memory.buffer, w.wasm_wireData_ptr(), wires)[id] & 1;
  }
  function settle() {
    for (let i = 0; i < 4096 && !w.wasm_circuit_is_settled(); i++) w.wasm_circuit_run_wave();
    if (!w.wasm_circuit_is_settled())
      throw Object.assign(new Error("The circuit is still changing. Use Step wave to follow it."), { name: "SettleLimit" });
  }
  function cycle() {
    for (const level of [0, 1, 0]) {
      drive("clk", level);
      settle();
    }
  }
  function bus(pin, n) {
    for (let i = 0; i < 8; i++) drive(pin + "[" + i + "]", (n >> i) & 1);
  }
  function apply(cmd) {
    switch (cmd.type) {
      case "reset":
        bus("ui_in", 0);
        bus("uio_in", 0);
        drive("ena", 1);
        drive("rst_n", 0);
        cycle();
        drive("rst_n", 1);
        settle();
        break;
      case "writeByte":
        bus("ui_in", cmd.value);
        bus("uio_in", 1);
        cycle();
        break;
      case "busyCycle":
        bus("ui_in", 0);
        bus("uio_in", 0);
        cycle();
        break;
      case "readResult":
        bus("uio_in", cmd.value << 1);
        settle();
        break;
      case "wave":
        w.wasm_circuit_run_wave();
        break;
      case "edge":
        drive("clk", !value(ids.get("clk")));
        break;
      case "cycle":
        cycle();
        break;
      case "settle":
        settle();
        break;
      case "input":
        if (["ui_in", "uio_in"].includes(cmd.pin)) bus(cmd.pin, cmd.value);
        else if (ids.has(cmd.pin)) drive(cmd.pin, cmd.value);
        break;
    }
    const values = new Uint8Array(w.memory.buffer, w.wasm_wireData_ptr(), wires).map((v) => v & 1);
    return { values, settled: !!w.wasm_circuit_is_settled() };
  }
  return { groups, labels, wires, fets: w.wasm_fets_size() / 20, apply };
}
