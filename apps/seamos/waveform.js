// Read digital VCD changes at their original timestamps. Aliases share a history.
export function readWaveform(text) {
  const headerEnd = /\$enddefinitions\s+\$end\b/.exec(text);
  if (!headerEnd) throw Error("Choose a digital VCD file with a complete header.");
  const vars = [],
    scope = [],
    histories = new Map();
  let scale = "1 tick";
  for (const m of text.slice(0, headerEnd.index).matchAll(/\$(\w+)\s+([\s\S]*?)\s*\$end(?=\s|$)/g)) {
    const f = m[2].trim().split(/\s+/);
    if (m[1] === "scope") scope.push(f[1]);
    if (m[1] === "upscope") scope.pop();
    if (m[1] === "timescale") scale = f.join("");
    if (m[1] !== "var" || ["real", "realtime", "string", "event"].includes(f[0])) continue;
    const size = Number(f[1]),
      id = f[2],
      name = f[3]?.replace(/^\\/, "");
    if (!name || !Number.isSafeInteger(size) || size < 1) continue;
    const range = /^\[(-?\d+)(?::(-?\d+))?\]$/.exec(f[4] ?? "");
    const ref = range && !range[2] && size === 1 ? name + f[4] : name;
    const first = range ? Number(range[1]) : size - 1,
      last = range ? Number(range[2] ?? range[1]) : 0;
    if (!histories.has(id)) histories.set(id, { time: [], value: [] });
    vars.push({ name: ref, path: [...scope, ref].join("."), depth: scope.length, size, first, last, history: histories.get(id) });
  }
  if (!vars.length) throw Error("No digital signals were found in this VCD.");
  let duration = 0,
    changes = 0;
  const tokens = /\S+/g;
  tokens.lastIndex = headerEnd.index + headerEnd[0].length;
  for (let m; (m = tokens.exec(text)); ) {
    const t = m[0],
      c = t[0].toLowerCase();
    if (c === "#") {
      const n = Number(t.slice(1));
      if (!Number.isSafeInteger(n) || n < duration) throw Error("The waveform has an invalid timestamp.");
      duration = n;
      continue;
    }
    if (t === "$comment") {
      while ((m = tokens.exec(text)) && m[0] !== "$end") {}
      continue;
    }
    let id, v;
    if (c === "b") {
      v = t.slice(1).toLowerCase();
      id = tokens.exec(text)?.[0];
    } else if (c === "r" || c === "s") {
      tokens.exec(text);
      continue;
    } else if ("01xz".includes(c)) {
      v = c;
      id = t.slice(1);
    } else continue;
    const h = histories.get(id);
    if (!h || !/^[01xz]+$/.test(v)) continue;
    if (h.time.at(-1) === duration) h.value[h.value.length - 1] = v;
    else {
      h.time.push(duration);
      h.value.push(v);
    }
    changes++;
  }
  if (!changes) throw Error("The VCD contains no digital value changes.");
  return { vars, duration, scale };
}
export function bitsAt(v, t) {
  if (!v) return null;
  const { time, value } = v.history;
  let a = 0,
    b = time.length;
  while (a < b) {
    const m = Math.floor((a + b) / 2);
    if (time[m] <= t) a = m + 1;
    else b = m;
  }
  return value[a - 1] ?? "x";
}
export function bitAt(bits, index) {
  return bits[bits.length - 1 - index] ?? ("xz".includes(bits[0]) ? bits[0] : "0");
}
export function displayBits(bits, width) {
  if (!bits) return "—";
  if (width > 256) return (bits.length > 32 ? bits.slice(0, 16) + "…" + bits.slice(-16) : bits).toUpperCase() + " (" + width + " bits)";
  if (/[xz]/.test(bits)) return bits.toUpperCase();
  if (width === 1) return bits;
  return (
    "0x" +
    BigInt("0b" + bits)
      .toString(16)
      .toUpperCase()
      .padStart(Math.ceil(width / 4), "0")
  );
}
// Prefer an unambiguous top-level name. Duplicate VCD references can alias one history.
export function waveformBindings(trace, labels) {
  const refs = new Map(),
    paths = new Map();
  for (const v of trace.vars) {
    paths.set(v.path, v);
    const list = refs.get(v.name) ?? [];
    if (!list.length || v.depth < list[0].depth) refs.set(v.name, [v]);
    else if (v.depth === list[0].depth && !list.some((w) => w.history === v.history)) list.push(v);
  }
  function find(n) {
    const list = refs.get(n);
    return paths.get(n) ?? (list?.length === 1 ? list[0] : undefined);
  }
  function binding(name) {
    const direct = find(name);
    if (direct?.size === 1) return { v: direct, index: 0 };
    const bus = /^(.+)\[(\d+)\]$/.exec(name);
    if (!bus) return null;
    const v = find(bus[1]),
      n = Number(bus[2]);
    if (!v || n < Math.min(v.first, v.last) || n > Math.max(v.first, v.last)) return null;
    return { v, index: Math.abs(n - v.last) };
  }
  const wires = labels.map((p) => binding(p.name)),
    pes = ["11", "12", "21", "22"].map((n) => find("PE" + n + "_acc"));
  return { wires, pes, paths, mapped: wires.filter(Boolean).length };
}
