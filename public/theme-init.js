/* limn/view theme bootstrap: runs synchronously in <head> before the
   stylesheets so the first paint already uses the right color scheme
   (no flash of the wrong theme). An explicit stored choice wins;
   otherwise the OS preference is followed. Keep the storage key in sync
   with THEME_KEY in public/app.js. */
(function () {
  var theme = "light";
  try {
    var stored = window.localStorage.getItem("limn-view:theme:v1");
    if (stored === "dark" || stored === "light") {
      theme = stored;
    } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      theme = "dark";
    }
  } catch (error) {
    /* localStorage/matchMedia unavailable: fall back to light. */
  }
  document.documentElement.dataset.theme = theme;
})();
