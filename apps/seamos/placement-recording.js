import { layoutByteLimit } from "./share-view.js";

const decoder = new TextDecoder();
const validSize = (n, limit) => Number.isSafeInteger(n) && n > 0 && n <= limit;
const invalid = () => new Error("The placement recording is incomplete or has an invalid header.");

export async function openRecording(file) {
  const prefix = await file.slice(0, 12).arrayBuffer();
  if (decoder.decode(prefix.slice(0, 8)) !== "SEAMOS01") return null;
  if (prefix.byteLength !== 12) throw invalid();
  const length = new DataView(prefix).getUint32(8, true);
  if (!validSize(length, 4 * 1024 * 1024) || 12 + length > file.size) throw invalid();
  const start = 12 + length;
  const meta = JSON.parse(await file.slice(12, start).text());
  if (
    !meta ||
    typeof meta.top !== "string" ||
    !meta.top ||
    !validSize(meta.count, 2097151) ||
    !validSize(meta.unitsPerMicron, 1e9) ||
    !validSize(meta.layoutBytes, layoutByteLimit) ||
    !Array.isArray(meta.frames) ||
    !validSize(meta.frames.length, 100000)
  )
    throw invalid();
  let end = start + meta.layoutBytes,
    last = -1;
  const frames = meta.frames.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 2) throw invalid();
    const [iteration, bytes] = entry;
    if (!Number.isSafeInteger(iteration) || iteration <= last || !validSize(bytes, 2 * meta.count * 8 + 1024)) throw invalid();
    last = iteration;
    const offset = end;
    end += bytes;
    return { iteration, offset, end };
  });
  if (end !== file.size) throw invalid();
  return {
    top: meta.top,
    count: meta.count,
    unitsPerMicron: meta.unitsPerMicron,
    layout: file.slice(start, start + meta.layoutBytes),
    frames,
    async read(index) {
      const frame = frames[index];
      if (!frame) throw invalid();
      const reader = file.slice(frame.offset, frame.end).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
      const planes = new Uint8Array(meta.count * 8);
      let offset = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.length > planes.length) {
            await reader.cancel();
            throw invalid();
          }
          planes.set(value, offset);
          offset += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      if (offset !== planes.length) throw invalid();
      const deltas = new Int32Array(meta.count * 2);
      for (let lane = 0; lane < 8; lane++) {
        const shift = (lane % 4) * 8;
        const axis = lane >> 2;
        for (let i = 0; i < meta.count; i++) deltas[2 * i + axis] |= planes[lane * meta.count + i] << shift;
      }
      return deltas;
    },
  };
}

export function placementPlayer(apply, busy, onError) {
  const el = (id) => document.getElementById(id);
  const section = el("placement-recording"),
    play = el("placement-play"),
    slider = el("placement-frame"),
    label = el("placement-label"),
    speed = el("placement-rate");
  let recording,
    index = 0,
    target = 0,
    generation = 0,
    playing = false,
    pending,
    timer;

  function pause() {
    clearTimeout(timer);
    playing = false;
    play.textContent = "Play";
    play.setAttribute("aria-pressed", "false");
  }
  function show() {
    slider.value = index;
    label.textContent = "Iteration " + recording.frames[index].iteration + " / " + recording.frames.at(-1).iteration;
  }
  async function pump(version) {
    while (version === generation && target !== index) {
      const frame = target,
        data = await recording.read(frame);
      if (version !== generation || frame !== target) continue;
      if (busy()) {
        target = index;
        pause();
        show();
        break;
      }
      apply(data, recording.unitsPerMicron);
      index = frame;
      show();
    }
  }
  function seek(frame) {
    target = frame;
    if (!pending) {
      const version = generation;
      pending = pump(version)
        .catch((error) => {
          if (version === generation) {
            pause();
            target = index;
            show();
            onError(error.message);
          }
        })
        .finally(() => {
          if (version === generation) pending = null;
        });
    }
    return pending;
  }
  async function advance(version) {
    if (!playing || generation !== version || busy()) {
      pause();
      return;
    }
    await seek(index === recording.frames.length - 1 ? 0 : index + 1);
    if (!playing || generation !== version) return;
    if (index === recording.frames.length - 1) pause();
    else timer = setTimeout(() => advance(version), 1000 / Number(speed.value));
  }
  play.onclick = () => {
    if (playing) return pause();
    if (!recording || busy()) return;
    playing = true;
    play.textContent = "Pause";
    play.setAttribute("aria-pressed", "true");
    advance(generation);
  };
  slider.oninput = () => {
    pause();
    seek(Number(slider.value));
  };
  return {
    pause() {
      pause();
      generation++;
      target = index;
      pending = null;
    },
    get frame() {
      return recording ? index : undefined;
    },
    movie() {
      if (!recording) return null;
      this.pause();
      const source = recording,
        original = index,
        version = generation;
      let request = 0,
        current = index;
      async function display(frame, signal) {
        const ticket = ++request;
        if (frame !== current) {
          const delta = await source.read(frame);
          if (ticket !== request || generation !== version || signal?.aborted) return false;
          apply(delta, source.unitsPerMicron);
          current = frame;
        }
        return true;
      }
      return {
        show: (t, signal) => display(Math.round(t * (source.frames.length - 1)), signal),
        restore: () => display(original),
      };
    },
    async install(next, initial) {
      pause();
      generation++;
      pending = null;
      recording = next;
      section.hidden = !next;
      el("shot-placement-row").hidden = el("shot-placement").disabled = !next;
      el("shot-placement").checked = !!next;
      if (!next) return;
      slider.max = next.frames.length - 1;
      play.disabled = next.frames.length === 1;
      // The embedded layout is the last pose, so it is immediately visible.
      index = target = next.frames.length - 1;
      show();
      if (Number.isInteger(initial) && initial >= 0 && initial <= index) await seek(initial);
    },
  };
}
