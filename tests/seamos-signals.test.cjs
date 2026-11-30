const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const asset = (name) => readFileSync(join(__dirname, "../apps/seamos", name));
test("the shipped digital recording has the five checked transactions and four internal PE buses", async () => {
  const { readWaveform, bitsAt, waveformBindings } = await import("../apps/seamos/waveform.js");
  const { transactions } = await import("../apps/seamos/design02-signals.js");
  const trace = readWaveform(asset("assets/design02-activity.vcd").toString());
  assert.equal(trace.scale, "1ps");
  assert.equal(trace.duration, 12700000);
  const b = waveformBindings(trace, []);
  const outputs = b.paths.get("bench.uo_out");
  transactions.forEach(({ output }, i) => {
    const time = 2500000 + i * 2500000;
    assert.deepEqual(
      output.map((_, j) => parseInt(bitsAt(outputs, time + 25000 + j * 50000), 2)),
      output
    );
  });
  assert.deepEqual(
    b.pes.map((v) => parseInt(bitsAt(v, 7252000), 2)),
    [14, 28, 16, 32]
  );
});
test("VCD matching handles aliases, split bits, reversed buses, ambiguity, X and Z", async () => {
  const { readWaveform, bitsAt, bitAt, waveformBindings, displayBits } = await import("../apps/seamos/waveform.js");
  const trace = readWaveform(`$timescale 10 ns $end
$scope module tb $end
$var wire 4 ! bus [0:3] $end
$var wire 1 @ flag [2] $end
$var wire 1 @ alias $end
$scope module a $end
$var wire 1 @ shared $end
$upscope $end
$scope module b $end
$var wire 1 ? shared $end
$upscope $end
$upscope $end
$enddefinitions $end
#1
$dumpvars
bx ! 1@ 0?
$end
#8
b10z1 !
`);
  const pins = ["bus[0]", "bus[1]", "bus[2]", "bus[3]", "flag[2]", "alias", "shared", "tb.a.shared"];
  const b = waveformBindings(
    trace,
    pins.map((name) => ({ name }))
  );
  const at = (t) => b.wires.map((w) => (w ? bitAt(bitsAt(w.v, t), w.index) : "-")).join("");
  assert.equal(at(0), "xxxxxx-x");
  assert.equal(at(8), "10z111-1");
  assert.equal(trace.scale, "10ns");
  assert.equal(displayBits("xz", 4), "XZ");
  assert.throws(() => readWaveform("broken"), /header/);
});
test("the pinned switch engine extracts Design02 and drives its real pins and rectangle net IDs", async () => {
  const { extractSignals } = await import("../apps/seamos/signal-engine.js");
  const { transactions, transactionSteps } = await import("../apps/seamos/design02-signals.js");
  const e = await extractSignals(asset("assets/design02.oas"), asset("lib/signal-explorer.wasm"), {
    pdk: "sky130A",
    cell: "tt_um_mmalpha",
    origin: [0, 0],
    scale: 1,
  });
  assert.equal(e.wires, 12236);
  assert.equal(e.fets, 24224);
  const pins = new Map(e.labels.map((p) => [p.name, p.id]));
  assert(e.groups.some((g) => g.key === "68/20" && g.data.some((v, i) => i % 5 === 4 && v === pins.get("clk"))));
  const start = e.apply({ type: "reset" }),
    edge = e.apply({ type: "edge" });
  assert.equal(start.values[pins.get("clk")], 0);
  assert.equal(edge.values[pins.get("clk")], 1);
  assert(!edge.settled);
  assert(e.apply({ type: "settle" }).settled);
  const observed = [];
  for (const step of transactionSteps(transactions[2])) {
    const { values } = e.apply(step);
    if (step.type === "readResult")
      observed.push(Array.from({ length: 8 }, (_, i) => values[pins.get("uo_out[" + i + "]")] << i).reduce((a, b) => a | b));
  }
  // Regression for this specific upstream engine; keep the in-app comparison truthful.
  assert.deepEqual(observed, [19, 150, 43, 50]);
});
