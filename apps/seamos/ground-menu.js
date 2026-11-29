import { Color, SRGBColorSpace } from "./lib/graphics.js";
import { surfacePresets, surfaceDefinition, surfaceStyle } from "./ground-surfaces.js";

export function groundMenu(vp) {
  const $ = (id) => document.getElementById(id),
    panel = $("ground-menu"),
    trigger = $("ground-options"),
    select = $("ground-preset"),
    toggle = $("grid");
  const custom = new Option("", "custom");
  custom.disabled = true;
  custom.hidden = true;
  select.add(custom);
  let group;
  for (const p of surfacePresets) {
    if (group?.label !== p.group) {
      group = document.createElement("optgroup");
      group.label = p.group;
      select.append(group);
    }
    group.append(new Option(p.name, p.id));
  }
  function show() {
    const { visible, style, pattern } = vp.grid,
      preset = surfaceDefinition(style.preset);
    const changed = style.base !== preset.base || style.ink !== preset.ink;
    custom.hidden = !changed;
    if (changed) custom.textContent = preset.name + " · custom";
    select.value = changed ? "custom" : preset.id;
    $("ground-base").value = style.base;
    $("ground-ink").value = style.ink;
    $("ground-base-label").textContent = pattern === "grid" ? "Fine lines" : pattern === "wood" ? "Wood" : "Surface";
    $("ground-ink-label").textContent = pattern === "grid" ? "Major lines" : pattern === "wood" ? "Grain" : "Markings";
    toggle.setAttribute("aria-pressed", String(visible));
    const subject = pattern === "grid" ? "ground grid" : preset.name;
    toggle.title = (visible ? "Hide " : "Show ") + subject;
  }
  function apply(style) {
    const env = vp.environment;
    vp.setGround({ ...vp.grids, [env]: true }, { ...vp.surfaces, [env]: style });
    show();
  }
  toggle.onclick = () => {
    vp.setGround({ ...vp.grids, [vp.environment]: !vp.grid.visible });
    show();
  };
  select.onchange = () => apply(surfaceStyle(select.value));
  for (const key of ["base", "ink"]) $("ground-" + key).oninput = (e) => apply({ ...vp.grid.style, [key]: e.target.value });
  $("shuffle-ground").onclick = () => {
    const style = vp.grid.style,
      h = new Color(style.base).getHSL({}, SRGBColorSpace).h + 0.18 + 0.62 * Math.random();
    const rgb = (h, s, l) => "#" + new Color().setHSL(h, s, l, SRGBColorSpace).getHexString();
    let base = rgb(h, 0.25 + 0.5 * Math.random(), 0.14 + 0.15 * Math.random());
    let ink = rgb(h + 0.08 + 0.3 * Math.random(), 0.3 + 0.4 * Math.random(), 0.75 + 0.17 * Math.random());
    if (vp.grid.pattern === "wood" || Math.random() < 0.16) [base, ink] = [ink, base];
    apply({ ...style, base, ink });
  };
  function position() {
    if (!panel.matches(":popover-open")) return;
    const r = trigger.getBoundingClientRect(),
      margin = 8;
    if (r.bottom < 0 || r.top > innerHeight) {
      panel.hidePopover();
      return;
    }
    panel.style.left = Math.max(margin, Math.min(innerWidth - panel.offsetWidth - margin, r.right - panel.offsetWidth)) + "px";
    const above = r.top - panel.offsetHeight - margin;
    panel.style.top = Math.max(margin, above >= margin ? above : Math.min(r.bottom + margin, innerHeight - panel.offsetHeight - margin)) + "px";
  }
  panel.addEventListener("toggle", () => {
    trigger.setAttribute("aria-expanded", String(panel.matches(":popover-open")));
    position();
  });
  window.addEventListener("resize", position);
  window.addEventListener("scroll", position, true);
  return show;
}
