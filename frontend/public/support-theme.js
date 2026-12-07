// Help center (support.descall.com): apply the saved theme before the first paint.
// "light" | "dark"; nothing saved = the system setting. Plain script, no inline code (CSP).
(function () {
  try {
    var saved = localStorage.getItem("descall:support:theme");
    var light = saved ? saved === "light" : window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
  } catch (e) {
    document.documentElement.setAttribute("data-theme", "dark");
  }
})();
