$(document).ready(function () {
  document.querySelectorAll(".publications button[aria-controls]").forEach((button) => {
    button.addEventListener("click", () => {
      const entry = button.closest(".links").parentElement;
      const expanded = button.getAttribute("aria-expanded") !== "true";
      entry.querySelectorAll("button[aria-controls]").forEach((other) => {
        const panel = document.getElementById(other.getAttribute("aria-controls"));
        const open = other === button && expanded;
        other.setAttribute("aria-expanded", String(open));
        if (panel) {
          panel.classList.toggle("open", open);
          panel.hidden = !open;
        }
      });
    });
  });
  document.querySelectorAll("button.more-authors").forEach((button) => {
    button.addEventListener("click", () => {
      const expanded = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(expanded));
      button.textContent = expanded ? button.dataset.full : button.dataset.short;
    });
  });

  // bootstrap-toc
  if ($("#toc-sidebar").length) {
    // remove related publications years from the TOC
    $(".publications h2").each(function () {
      $(this).attr("data-toc-skip", "");
    });
    var navSelector = "#toc-sidebar";
    var $myNav = $(navSelector);
    Toc.init($myNav);
    const mobileToc = document.querySelector(".cv-contents");
    if (mobileToc) {
      mobileToc.querySelector("nav").append($myNav[0].firstElementChild.cloneNode(true));
      mobileToc.addEventListener("click", (event) => {
        if (event.target.closest("a")) mobileToc.open = false;
      });
      mobileToc.hidden = false;
    }
    $("body").scrollspy({
      target: navSelector,
      offset: document.querySelector(".site-header").offsetHeight + 24,
    });
  }

  // add css to jupyter notebooks
  const cssLink = document.createElement("link");
  cssLink.href = "../css/jupyter.css";
  cssLink.rel = "stylesheet";
  cssLink.type = "text/css";

  let theme = determineComputedTheme();

  $(".jupyter-notebook-iframe-container iframe").each(function () {
    $(this).contents().find("head").append(cssLink);

    if (theme == "dark") {
      $(this).bind("load", function () {
        $(this).contents().find("body").attr({
          "data-jp-theme-light": "false",
          "data-jp-theme-name": "JupyterLab Dark",
        });
      });
    }
  });
});

const mobileMenu = document.getElementById("navbarNav");
if (mobileMenu) {
  const toggle = document.querySelector(".navbar-toggler");
  const dismiss = (event) => {
    if (!mobileMenu.contains(event.target) && !toggle.contains(event.target)) $(mobileMenu).collapse("hide");
  };
  document.addEventListener("click", dismiss);
  document.addEventListener("focusin", dismiss);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && mobileMenu.classList.contains("show")) {
      $(mobileMenu).collapse("hide");
      toggle.focus();
    }
  });
}

// Let keyboard and pointer users dismiss the contact label without moving focus.
document.querySelectorAll(".contact-icons a").forEach((link) => {
  const reset = () => link.removeAttribute("data-dismissed");
  link.addEventListener("pointerleave", reset);
  link.addEventListener("blur", reset);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  document.querySelectorAll(".contact-icons a:is(:hover, :focus)").forEach((link) => link.setAttribute("data-dismissed", ""));
});
