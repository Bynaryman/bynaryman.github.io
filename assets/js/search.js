// Keep focus in the combobox. The active option follows the cursor or arrow keys.
(() => {
  const dialog = document.getElementById("site-search");
  const input = dialog.querySelector("input");
  const list = dialog.querySelector('[role="listbox"]');
  const status = dialog.querySelector('[role="status"]');
  const trigger = document.getElementById("search-toggle");
  const normalize = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // Reuse the same profiles and theme settings as the visible controls.
  const items = [...searchItems];
  const profiles = document.getElementById("search-profiles")?.content;
  profiles?.querySelectorAll("a[href]").forEach((link) => {
    const title = link.getAttribute("aria-label");
    items.push({
      title: link.protocol === "mailto:" ? "Send email" : title,
      description: title === "X" ? "Twitter" : "",
      section: "Profiles",
      handler: () => window.open(link.href, "_blank", "noopener"),
    });
  });
  document.querySelectorAll(".theme-switcher button.dropdown-item").forEach((button) => {
    const variant = button.dataset.themeVariant;
    items.push({
      title: variant ? "Use " + button.textContent.trim() + " theme" : "Use " + button.dataset.themeMode + " mode",
      section: "Theme",
      handler: () => button.click(),
    });
  });
  const index = items.map((item) => ({
    ...item,
    terms: normalize([item.title, item.description, item.tags, item.section].join(" ")),
  }));
  let matches, active;

  function select(position, scroll = true) {
    if (!matches.length) return;
    list.children[active]?.setAttribute("aria-selected", "false");
    active = (position + matches.length) % matches.length;
    const option = list.children[active];
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    if (scroll) option.scrollIntoView({ block: "nearest" });
  }

  function render() {
    const query = normalize(input.value.trim());
    const words = query.split(/\s+/);
    matches = index.filter((item) => words.every((word) => item.terms.includes(word)));
    if (query) {
      const rank = (item) => (normalize(item.title).startsWith(query) ? 0 : normalize(item.title).includes(query) ? 1 : 2);
      matches.sort((a, b) => rank(a) - rank(b));
    }
    input.removeAttribute("aria-activedescendant");
    list.replaceChildren();
    matches.forEach((item, position) => {
      const option = document.createElement("div");
      option.id = "result-" + position;
      option.setAttribute("role", "option");
      option.textContent = item.title;
      const section = document.createElement("span");
      section.textContent = item.section;
      option.append(section);
      option.addEventListener("pointermove", () => select(position, false));
      option.addEventListener("click", () => choose(position));
      list.append(option);
    });
    status.textContent = matches.length ? matches.length + (matches.length === 1 ? " result" : " results") : "No results";
    list.scrollTop = 0;
    select(0, false);
  }

  function choose(position) {
    if (!matches[position]) return;
    dialog.close();
    const item = matches[position];
    if (item.handler) item.handler();
    else window.location.assign(item.url);
  }

  function openSearch() {
    input.value = "";
    render();
    dialog.showModal();
    input.focus();
  }

  trigger.addEventListener("click", openSearch);
  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else openSearch();
    }
  });
  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") choose(active);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") select(active + (event.key === "ArrowDown" ? 1 : -1));
    else if (event.key === "Escape") dialog.close();
    else return;
    event.preventDefault();
  });
})();
