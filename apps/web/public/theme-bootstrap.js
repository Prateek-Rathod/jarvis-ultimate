try {
  var storedTheme = localStorage.getItem("jarvis.theme");
  var darkTheme =
    storedTheme === "dark" ||
    (storedTheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = darkTheme ? "dark" : "light";
  document.documentElement.style.colorScheme = darkTheme ? "dark" : "light";
  var themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = darkTheme ? "#0B1020" : "#F5F7FF";
} catch {
  document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}
