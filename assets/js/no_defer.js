// Reserve a scroll region for wide data tables without widening the document.
document.querySelectorAll(".page-content table, #markdown-content table").forEach((table) => {
  if (table.closest("pre, .table-responsive")) return;
  const region = document.createElement("div");
  region.className = "table-scroll";
  table.before(region);
  region.append(table);
  new ResizeObserver(() => {
    region.tabIndex = region.scrollWidth > region.clientWidth ? 0 : -1;
  }).observe(region);
});
