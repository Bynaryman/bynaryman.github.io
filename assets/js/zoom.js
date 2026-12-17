// Use the original figure, independent of the thumbnail chosen from srcset.
(() => {
  const dialog = document.getElementById("image-zoom");
  const preview = dialog.querySelector("img");
  const original = dialog.querySelector("a");

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === preview) dialog.close();
  });
  document.querySelectorAll("[data-zoomable]").forEach((img) => {
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    img.setAttribute("aria-haspopup", "dialog");
    img.setAttribute("aria-controls", dialog.id);
    img.setAttribute("aria-label", "Zoom image: " + (img.alt || img.title || "figure"));
    img.addEventListener("click", () => {
      original.href = img.dataset.zoomSrc || img.src;
      preview.src = original.href;
      preview.alt = img.alt;
      dialog.showModal();
    });
    img.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        img.click();
      }
    });
  });
})();
