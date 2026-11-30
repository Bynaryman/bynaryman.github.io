import { extractSignals } from "./signal-engine.js";
let engine;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "open") {
      const response = await fetch(new URL("./lib/signal-explorer.wasm", import.meta.url));
      if (!response.ok) throw Error("The switch-level engine could not be loaded.");
      engine = await extractSignals(new Uint8Array(await data.file.arrayBuffer()), await response.arrayBuffer(), data);
      const { groups, labels, wires, fets } = engine;
      postMessage(
        { type: "ready", groups, labels, wires, fets },
        groups.map((g) => g.data.buffer)
      );
      data = { type: labels.some((p) => p.name === "rst_n") ? "reset" : "settle" };
    }
    const result = engine.apply(data);
    postMessage({ type: "frame", ...result }, [result.values.buffer]);
  } catch (error) {
    if (engine && error.name === "SettleLimit") {
      const state = engine.apply({ type: "snapshot" });
      postMessage({ type: "frame", ...state, warning: error.message }, [state.values.buffer]);
    } else postMessage({ type: "error", error: error.message });
  }
};
