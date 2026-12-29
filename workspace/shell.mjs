const project = () => localStorage.getItem("aether-active") || "";
const page = location.pathname.split("/").pop();
const nav = document.createElement("aside");
nav.id = "rail";
nav.innerHTML = `<a href="./" class="logo"><img alt="" src="./mark.svg" width="32" height="32">Aether</a><div id="destinations"></div><div class="railEnd"><button id="theme">Dark mode</button><a href="./about.html">Help & privacy</a></div>`;
document.body.prepend(nav);
const entries = [
  ["Discover", "./", "M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h3", "browse"],
  ["My Library", "./#saved", "M4 4v16M9 4v16M14 5l5 14", "library"],
  ["Projects", "./projects.html", "M2 6h8l2 2h10v12H2z", "projectNav"],
  ["Ask AI", "./projects.html?ask=1", "M3 4h18v13H9l-5 4V4 M8 10h8", "askNav"],
  [
    "Writing",
    "./write.html",
    "M4 20l5-1L21 7l-4-4L5 15z M14 6l4 4",
    "writeNav",
  ],
  ["Check", "./check.html", "M4 3h16v18H4z M8 12l3 3 6-7", "checkNav"],
];
for (const [label, href, path, id] of entries) {
  const a = document.createElement("a");
  a.id = id;
  a.href = href;
  a.innerHTML =
    '<svg width="21" height="21" aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    path +
    '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg><span>' +
    label +
    "</span>";
  if (id === "library") a.innerHTML += '<b id="count"></b>';
  if (id === "askNav" || id === "projectNav" || id === "writeNav")
    a.onclick = () => (a.href = href + "#" + project());
  document.getElementById("destinations").append(a);
}
function current() {
  const id =
    page === "check.html" || page === "essay.html"
      ? "checkNav"
      : page === "write.html"
        ? "writeNav"
        : page === "projects.html"
          ? location.search.includes("ask=")
            ? "askNav"
            : "projectNav"
          : location.hash === "#saved"
            ? "library"
            : page === "about.html"
              ? ""
              : "browse";
  for (const a of nav.querySelectorAll("#destinations a"))
    a.classList.toggle("here", a.id === id);
}
current();
window.addEventListener("hashchange", current);
const theme = document.getElementById("theme");
function setTheme(mode) {
  document.documentElement.classList.toggle("dark", mode === "dark");
  theme.textContent = mode === "dark" ? "Light mode" : "Dark mode";
}
setTheme(localStorage.getItem("aether-mode"));
theme.onclick = () => {
  const mode = document.documentElement.classList.contains("dark")
    ? "light"
    : "dark";
  setTheme(mode);
  localStorage.setItem("aether-mode", mode);
};
try {
  const n = JSON.parse(localStorage.getItem("aether:shelf:v1") || "[]").length;
  document.getElementById("count").textContent = n || "";
} catch {}
