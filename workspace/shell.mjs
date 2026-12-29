const project = () => localStorage.getItem("aether-active") || "";
const page = location.pathname.split("/").pop();
const home = !page || page === "index.html";
function legacy() {
  if (
    home &&
    /^#(?:guide|q|list|cites|scope|year|saved)(?:=|&|$)/.test(location.hash)
  )
    location.replace(
      location.hash === "#saved"
        ? "./library.html"
        : "./discover.html" + location.hash,
    );
  if (
    page === "projects.html" &&
    new URLSearchParams(location.search).has("ask")
  )
    location.replace("./ask.html" + location.hash);
}
legacy();
window.addEventListener("hashchange", legacy);
const nav = document.createElement("aside");
nav.id = "rail";
nav.setAttribute("aria-label", "Workspace");
nav.setAttribute("role", "navigation");
nav.innerHTML = `<a href="./" class="logo"><img alt="" src="./mark.svg" width="32" height="32">Aether</a><button id="menu" aria-expanded="false" aria-controls="destinations">Menu ☰</button><div id="destinations"></div><div class="railEnd"><button id="theme">Dark mode</button><a href="./about.html">Help & privacy</a></div>`;
document.body.prepend(nav);
const entries = [
  [
    "Essay checker",
    "./",
    "M5 3h10l4 4v14H5z M14 3v5h5 M8 14l3 3 5-6",
    "essayNav",
  ],
  [
    "Reference checker",
    "./check.html",
    "M4 5h7v7l-4 6H4l3-6H4z M14 5h7v7l-4 6h-3l3-6h-3z",
    "checkNav",
  ],
  [
    "Discover",
    "./discover.html",
    "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6",
    "browse",
  ],
  ["My Library", "./library.html", "M4 4v16M9 4v16M14 5l5 14", "library"],
  ["Projects", "./projects.html", "M2 6h8l2 2h10v12H2z", "projectNav"],
  ["Ask AI", "./ask.html", "M3 4h18v13H9l-5 4V4 M8 10h8", "askNav"],
  [
    "Writing",
    "./write.html",
    "M4 20l5-1L21 7l-4-4L5 15z M14 6l4 4",
    "writeNav",
  ],
];
for (const [label, href, path, id] of entries) {
  const group = {
    essayNav: "Check",
    browse: "Research",
    projectNav: "Workspace",
  }[id];
  if (group) {
    const label = document.createElement("small");
    label.textContent = group;
    document.getElementById("destinations").append(label);
  }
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
const current = home
  ? "essayNav"
  : {
      "essay.html": "essayNav",
      "check.html": "checkNav",
      "discover.html": "browse",
      "library.html": "library",
      "projects.html": "projectNav",
      "ask.html": "askNav",
      "write.html": "writeNav",
    }[page];
if (current) {
  const selected = document.getElementById(current);
  selected.classList.add("here");
  selected.setAttribute("aria-current", "page");
  document.body.dataset.view = current;
}
if (!home && ["essayNav", "browse", "checkNav"].includes(current)) {
  const hero =
    document.querySelector("#intro") || document.querySelector("main.checker");
  const art = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  art.setAttribute("viewBox", "0 0 270 145");
  art.setAttribute("aria-hidden", "true");
  art.classList.add("threadArt");
  for (let i = 0; i < 30; i++) {
    const path = document.createElementNS(art.namespaceURI, "path");
    path.setAttribute(
      "d",
      "M4 " +
        (95 + i * 0.6) +
        " C75 " +
        (110 - i * 3.5) +
        " 88 " +
        (8 + i * 5) +
        " 142 " +
        (58 + i * 2.4) +
        " S215 " +
        (140 - i * 5) +
        " 265 " +
        (20 + i * 1.5),
    );
    art.append(path);
  }
  hero?.prepend(art);
}
const menu = document.getElementById("menu");
function toggle(open) {
  nav.classList.toggle("expanded", open);
  menu.setAttribute("aria-expanded", String(open));
  menu.textContent = open ? "Close ×" : "Menu ☰";
}
menu.onclick = () => toggle(!nav.classList.contains("expanded"));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.classList.contains("expanded")) {
    toggle(false);
    menu.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!nav.contains(e.target) && nav.classList.contains("expanded"))
    toggle(false);
});
window.addEventListener("pageshow", () => toggle(false));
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
