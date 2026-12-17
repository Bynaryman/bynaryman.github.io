document.querySelectorAll("pre").forEach((pre) => {
  const block = pre.querySelector("code");
  if (!block || block.matches(".language-chartjs, .language-diff2html, .language-echarts, .language-geojson, .language-mermaid, .language-vega_lite"))
    return;

  const wrapper = document.createElement("div");
  wrapper.className = "code-display-wrapper";
  const button = document.createElement("button");
  button.className = "copy";
  button.type = "button";
  button.textContent = "Copy";
  button.title = "Copy code to clipboard";
  button.setAttribute("aria-live", "polite");
  let timer;
  button.addEventListener("click", async () => {
    const source = pre.querySelector("pre:not(.lineno)") || block;
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(source.textContent.trimEnd());
      button.textContent = "Copied";
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(source);
      button.textContent = "Selected";
    }
    timer = setTimeout(() => (button.textContent = "Copy"), 2500);
  });

  pre.before(wrapper);
  wrapper.append(pre, button);
});
