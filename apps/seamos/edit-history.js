// Keep scene settings and movie keys in history. Meshes and file bytes belong to the open document.
export function editHistory(capture, restore, changed) {
  let entries = [],
    cursor = -1,
    baseline,
    bytes = 0,
    restoring = false,
    generation = 0;
  function show() {
    changed(!restoring && cursor > 0, !restoring && cursor + 1 < entries.length);
  }
  function record() {
    if (restoring) return;
    const value = capture();
    if (value == null || value === baseline) return;
    for (const removed of entries.splice(cursor + 1)) bytes -= removed.length * 2;
    baseline = value;
    entries.push(value);
    bytes += value.length * 2;
    while (entries.length > 1 && (entries.length > 80 || bytes > 16 * 1024 * 1024)) bytes -= entries.shift().length * 2;
    cursor = entries.length - 1;
    show();
  }
  function reset() {
    generation++;
    restoring = false;
    entries = [];
    cursor = -1;
    bytes = 0;
    baseline = undefined;
    record();
    show();
  }
  async function step(direction) {
    if (restoring) return;
    record();
    const next = cursor + direction;
    if (next < 0 || next >= entries.length) return;
    const documentGeneration = generation;
    restoring = true;
    show();
    try {
      if ((await restore(JSON.parse(entries[next]), JSON.parse(baseline))) && generation === documentGeneration) {
        cursor = next;
        baseline = capture();
      }
    } finally {
      if (generation === documentGeneration) {
        restoring = false;
        show();
      }
    }
  }
  return { record, reset, step };
}

// Commit continuous gestures at their end. Wheel events arrive in bursts and may be
// consumed by either OrbitControls or the layer peeler before they reach the document.
export function bindEditHistory(record, step) {
  let wheelTimer;
  function finishWheel() {
    if (wheelTimer) {
      clearTimeout(wheelTimer);
      wheelTimer = null;
      record();
    }
  }
  document.addEventListener(
    "wheel",
    (e) => {
      if (!e.target.closest("#scene, #layer-wheel, #viewport")) return;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(finishWheel, 180);
    },
    { capture: true, passive: true }
  );
  for (const type of ["pointerdown", "keydown", "change", "click"]) document.addEventListener(type, finishWheel, true);
  function editorEvent(e) {
    return e.composedPath().some((el) => el.matches?.(".workspace, #drawing-menu, #movie-options, #ground-menu"));
  }
  document.addEventListener("click", (e) => {
    if (editorEvent(e) && e.target.closest("button:not(#undo, #redo)")) record();
  });
  document.addEventListener("change", (e) => {
    if (editorEvent(e)) record();
  });
  for (const type of ["pointerup", "pointercancel", "keyup"]) {
    document.addEventListener(type, (e) => {
      if (e.target.closest?.("#scene, #curve-plot")) record();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (
      e.target.isContentEditable ||
      e.target.closest("textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=url],[type=password],[type=number])")
    )
      return;
    const key = e.key.toLowerCase();
    if (!["z", "y"].includes(key) || (key === "y" && e.shiftKey)) return;
    if (document.querySelector("dialog[open]:not(#movie-options)")) return;
    e.preventDefault();
    step(key === "y" || e.shiftKey ? 1 : -1);
  });
}
