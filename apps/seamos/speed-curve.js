// Two cubic Bézier handles describe progress between scene keyframes over time.
const shapes = {
  smooth: [1 / 3, 0, 2 / 3, 1],
  linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3],
  accelerate: [0.42, 0, 1, 1],
  decelerate: [0, 0, 0.58, 1],
};
const clamp = (n) => Math.max(0, Math.min(1, n));
export function validCurve(value) {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
    value[0] <= value[2] &&
    value[1] <= value[3]
  );
}
function cubic(u, a, b) {
  const v = 1 - u;
  return 3 * v * v * u * a + 3 * v * u * u * b + u * u * u;
}
export function curveProgress(t, curve) {
  if (t <= 0 || t >= 1) return clamp(t);
  if (!curve) return t * t * (3 - 2 * t);
  const [x1, y1, x2, y2] = curve;
  if (x1 === y1 && x2 === y2) return t;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 26; i++) {
    const u = (lo + hi) / 2;
    if (cubic(u, x1, x2) < t) lo = u;
    else hi = u;
  }
  return cubic((lo + hi) / 2, y1, y2);
}

export function speedCurveEditor(save) {
  const el = (id) => document.getElementById(id);
  const editor = el("speed-curve"),
    svg = el("curve-plot"),
    preset = el("curve-preset");
  const handles = [...svg.querySelectorAll("[data-handle]")];
  const left = 14,
    top = 12,
    width = 200,
    height = 85;
  const point = (x, y) => [left + x * width, top + (1 - y) * height];
  let values = shapes.smooth,
    drag = null;
  function paint() {
    const start = point(0, 0),
      end = point(1, 1),
      a = point(values[0], values[1]),
      b = point(values[2], values[3]);
    el("curve-line").setAttribute("d", "M" + start + " C" + a + " " + b + " " + end);
    el("curve-tangents").setAttribute("d", "M" + start + " L" + a + " M" + end + " L" + b);
    for (const [i, h] of handles.entries()) {
      const [x, y] = i === 0 ? a : b;
      h.setAttribute("transform", "translate(" + x + " " + y + ")");
      h.setAttribute(
        "aria-label",
        (i === 0 ? "Start" : "End") + " handle, time " + Math.round(values[2 * i] * 100) + "%, progress " + Math.round(values[2 * i + 1] * 100) + "%"
      );
    }
    preset.value = Object.keys(shapes).find((name) => shapes[name].every((n, i) => n === values[i])) ?? "custom";
  }
  function move(i, x, y) {
    const next = [...values],
      j = i * 2;
    next[j] = i === 0 ? Math.min(clamp(x), next[2]) : Math.max(clamp(x), next[0]);
    next[j + 1] = i === 0 ? Math.min(clamp(y), next[3]) : Math.max(clamp(y), next[1]);
    values = next;
    save(values);
    paint();
  }
  for (const [i, h] of handles.entries()) {
    h.onpointerdown = (e) => {
      if (drag !== null || e.button !== 0) return;
      e.preventDefault();
      h.focus();
      drag = { i, id: e.pointerId };
      h.setPointerCapture(e.pointerId);
    };
    h.onpointermove = (e) => {
      if (drag?.id !== e.pointerId || drag.i !== i) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      move(i, (p.x - left) / width, 1 - (p.y - top) / height);
    };
    h.onlostpointercapture = () => {
      drag = null;
    };
    h.onkeydown = (e) => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!delta) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      move(i, values[2 * i] + step * delta[0], values[2 * i + 1] + step * delta[1]);
    };
  }
  preset.onchange = () => {
    if (shapes[preset.value]) {
      values = shapes[preset.value];
      save([...values]);
      paint();
    }
  };
  return function show(index, keys) {
    editor.hidden = index < 0;
    if (editor.hidden) return;
    el("curve-segment").textContent = "Key " + (index + 1) + " → " + (index + 2);
    values = keys[index].curve ?? shapes.smooth;
    paint();
  };
}
