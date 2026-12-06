import { deleteProject, listProjects, readProject, writeProject } from "./project-store.js";

export function projectLibrary({ capture, open, filename, notice }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $("project-dialog"),
    name = $("project-name"),
    list = $("project-list"),
    status = $("project-status");
  let active,
    items = [],
    busy = false,
    confirming;
  function activate(project) {
    active = project ? { id: project.id, revision: project.revision, name: project.name } : null;
    const url = new URL(location.href);
    if (active || url.searchParams.has("project")) {
      url.hash = "";
      url.search = "";
      if (active) url.searchParams.set("project", active.id);
      window.history.replaceState(null, "", url);
    }
    $("projects").title = active ? "Projects · " + active.name : "Save or open a project";
  }
  function sync() {
    const updating = name.value.trim() === active?.name;
    $("save-project").textContent = updating ? "Update project" : "Save project";
    $("save-project").disabled = busy || !filename() || !name.value.trim();
    $("open-project").disabled = $("delete-project").disabled = busy || !list.value;
    $("delete-project").textContent = confirming === list.value ? "Confirm delete" : "Delete";
    list.disabled = busy || !items.length;
    name.disabled = busy || !filename();
    $("project-close").disabled = busy;
  }
  function message(error) {
    if (error.name === "ConstraintError") return "A project already uses that name. Open it to update it, or choose another name.";
    if (error.name === "QuotaExceededError") return "Browser storage is full. Free space or use Share to keep a view link.";
    return error.message || "Could not access this browser’s project storage.";
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    confirming = null;
    sync();
    try {
      await action();
    } catch (error) {
      status.textContent = message(error);
    } finally {
      busy = false;
      sync();
    }
  }
  async function refresh(selected) {
    items = await listProjects();
    list.replaceChildren(...items.map((p) => new Option(p.name + " · " + new Date(p.updated).toLocaleDateString(), p.id)));
    if (items.some((p) => p.id === selected)) list.value = selected;
    $("project-library").hidden = !items.length;
  }
  function show() {
    if (busy || dialog.open || document.querySelector("dialog[open]")) return;
    name.value = active?.name ?? filename()?.replace(/\.[^.]+$/, "") ?? "";
    status.textContent = "";
    dialog.showModal();
    run(() => refresh(active?.id)).then(() => {
      if (!name.disabled && dialog.open) {
        name.focus();
        name.select();
      }
    });
  }
  $("projects").onclick = show;
  $("project-close").onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  name.oninput = () => {
    status.textContent = "";
    sync();
  };
  list.onchange = () => {
    confirming = null;
    status.textContent = "";
    sync();
  };
  $("project-form").onsubmit = (e) => {
    e.preventDefault();
    if ($("save-project").disabled) return;
    run(async () => {
      const title = name.value.trim();
      const updating = title === active?.name;
      const project = {
        ...capture(),
        id: updating ? active.id : crypto.randomUUID(),
        revision: crypto.randomUUID(),
        name: title,
        updated: Date.now(),
      };
      await writeProject(project, updating ? active.revision : undefined);
      activate(project);
      dialog.close();
      notice("Saved “" + title + "” in this browser.");
    });
  };
  $("open-project").onclick = () =>
    run(async () => {
      status.textContent = "Opening project…";
      const project = await readProject(list.value);
      if (!project) throw new Error("This project is no longer in this browser.");
      await open(project);
      dialog.close();
      notice("Opened “" + project.name + "”.");
    });
  $("delete-project").onclick = () => {
    const id = list.value;
    if (confirming !== id) {
      confirming = id;
      status.textContent = "Delete “" + items.find((p) => p.id === id).name + "” from this browser?";
      sync();
      return;
    }
    run(async () => {
      await deleteProject(id, items.find((p) => p.id === id).updated);
      if (id === active?.id) activate(null);
      await refresh();
      status.textContent = "Project deleted.";
    });
  };
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === "s" &&
      !e.isComposing &&
      (!document.querySelector("dialog[open]") || dialog.open)
    ) {
      e.preventDefault();
      if (dialog.open) $("project-form").requestSubmit();
      else show();
    }
  });
  return { activate };
}
