module.exports = {
  content: ["_site/**/*.html", "_site/**/*.js"],
  css: ["_site/assets/css/*.css"],
  output: "_site/assets/css/",
  safelist: { standard: ["open", "active", "show", "dark", "transition"] },
  skippedContentGlobs: ["_site/assets/**/*.html", "_site/assets/courses/**"],
};
