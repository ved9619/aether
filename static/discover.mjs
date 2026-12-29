import { duplicates, otherIndex, uniqueRefs } from "./catalog.mjs";
import {
  valid,
  scholar,
  isWork,
  paperLink,
  unique,
  terms,
  findPapers,
  bibtex,
  passage,
} from "./library.mjs";
import { retrieve } from "./evidence.mjs";
const $ = (id) => document.getElementById(id);
function add(parent, tag, text, cls) {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  parent.append(e);
  return e;
}
function button(parent, title, fn, cls) {
  const el = add(parent, "button", title, cls);
  el.onclick = fn;
  return el;
}
function link(parent, title, url, cls) {
  const el = add(parent, "a", title, cls);
  el.href = url;
  if (url.startsWith("https:")) {
    el.target = "_blank";
    el.rel = "noopener noreferrer";
  }
  return el;
}
let timer;
function toast(msg) {
  $("notice").textContent = msg;
  $("notice").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("notice").hidden = true), 3500);
}
function modal(title) {
  $("dialogTitle").textContent = title;
  $("inside").replaceChildren();
  $("dialog").showModal();
}
$("close").onclick = () => $("dialog").close();
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied to clipboard");
  } catch {
    modal("Copy this link");
    const input = add($("inside"), "input", "");
    input.value = text;
    input.readOnly = true;
    input.select();
  }
}
function download(name, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const guides = [
  [
    "Language models",
    "From attention to human feedback.",
    "1706.03762 1810.04805 2005.14165 2203.02155",
    [
      "Start with self-attention. What becomes parallel when recurrence disappears?",
      "Compare masked pretraining with the original encoder–decoder design.",
      "Look at how the examples in a prompt change task performance.",
      "Follow the move from predicting text to learning human preferences.",
    ],
  ],
  [
    "Computer vision",
    "From residual networks to promptable masks.",
    "1512.03385 2010.11929 2103.00020 2304.02643",
    [
      "Trace the shortcut around each residual block.",
      "See how image patches become a sequence of tokens.",
      "Ask what supervision a caption provides beyond a class label.",
      "Look at how the model handles ambiguous prompts.",
    ],
  ],
  [
    "Diffusion models",
    "From noise to personalized images.",
    "2006.11239 2010.02502 2112.10752 2208.01618",
    [
      "Start with the forward noise process and the learned reverse steps.",
      "Compare sampling speed with the original diffusion process.",
      "Inspect which computations move into a compressed representation.",
      "Find out which parameters change when the model learns a new concept.",
    ],
  ],
];
function illustration(i) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 300 130");
  svg.setAttribute("aria-hidden", "true");
  for (let n = 0; n < 29; n++) {
    const t = n / 28;
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("opacity", 0.35 + 0.65 * t);
    path.setAttribute(
      "d",
      [
        "M5 " +
          (26 + 77 * t) +
          " C100 " +
          (-75 + 270 * t) +
          " 189 " +
          (215 - 280 * t) +
          " 295 " +
          (30 + 74 * t),
        "M" + (12 + t * 148) + " 64 l63 -55 63 55 -63 55 Z",
        "M" +
          (22 + t * 256) +
          " 10 a" +
          (12 + 44 * Math.sin(t * Math.PI)) +
          " 55 0 1 1 0 110 a" +
          (12 + 44 * Math.sin(t * Math.PI)) +
          " 55 0 1 1 0 -110",
      ][i],
    );
    svg.append(path);
  }
  return svg;
}
for (const [i, [name, desc]] of guides.entries()) {
  const a = link($("guides"), "", "#guide=" + i, "guide");
  a.append(illustration(i));
  add(a, "h3", name + " ↗");
  add(a, "p", desc);
}
const key = "aether:shelf:v1";
let saved = new Map(),
  pool = [],
  chosen = new Map(),
  controller,
  view = "",
  hint = new Map(),
  query = "";
try {
  saved = new Map(JSON.parse(localStorage.getItem(key) || "[]"));
} catch {}
function persist() {
  $("count").textContent = saved.size;
  try {
    localStorage.setItem(key, JSON.stringify([...saved]));
  } catch {
    toast("Storage unavailable. Export before leaving this tab.");
  }
}
$("count").textContent = saved.size;
const abs = (id) => "https://arxiv.org/abs/" + id;
function authors(p) {
  return (
    p.authors.slice(0, 4).join(" · ") +
    (p.authors.length > 4 ? " +" + (p.authors.length - 4) : "")
  );
}
function tray() {
  $("tray").hidden = chosen.size === 0;
  $("chosen").textContent = chosen.size + " of 3 selected";
  $("compare").disabled = chosen.size < 2;
}
$("clear").onclick = () => {
  chosen.clear();
  paint();
};
$("compare").onclick = () => {
  modal("Compare papers");
  for (const p of chosen.values()) {
    const c = add($("inside"), "div", "", "column");
    add(c, "small", p.year + " · " + p.id);
    add(c, "h3", p.title);
    add(c, "p", authors(p));
    add(
      c,
      "p",
      p.abstract || hint.get(p.id) || "Open the paper to read the abstract.",
    );
    if (saved.get(p.id)?.note)
      add(c, "p", "My notes · " + saved.get(p.id).note);
    if (paperLink(p)) link(c, "Read paper ↗", paperLink(p));
  }
};
function noteBox(card, p) {
  const d = add(card, "details", "", "notes");
  add(d, "summary", p.note ? "My notes" : "Add a private note");
  const box = add(d, "textarea", "");
  box.setAttribute("aria-label", "Notes for " + p.title);
  box.rows = 3;
  box.value = p.note || "";
  box.placeholder = "Key finding, limitation or question…";
  box.oninput = () => {
    saved.get(p.id).note = box.value;
    persist();
    d.firstChild.textContent = "My notes";
  };
}
function card(p) {
  const c = add($("paperResults"), "article", "");
  add(
    c,
    "small",
    [p.year, valid(p.id) ? "ARXIV " + p.id : p.venue, p.source]
      .filter(Boolean)
      .join("  ·  "),
  );
  if (p.retracted) add(c, "strong", "Retracted publication", "warning");
  if (paperLink(p)) link(add(c, "h3", ""), p.title, paperLink(p));
  else add(c, "h3", p.title);
  if (p.authors.length) add(c, "p", authors(p), "authors");
  if (hint.has(p.id)) add(c, "p", hint.get(p.id));

  if (p.abstract) {
    const sentence = passage(p.abstract, query);
    if (sentence) {
      const excerpt = add(c, "blockquote", "");
      const highlight = new Set(terms(query));
      for (const part of sentence.split(/([a-z0-9]+)/i)) {
        if (highlight.has(part.toLowerCase())) add(excerpt, "mark", part);
        else excerpt.append(part);
      }
    }
    const d = add(c, "details", "");
    add(d, "summary", "Read abstract");
    add(d, "p", p.abstract);
  }
  const actions = add(c, "div", "", "row");
  const save = button(actions, saved.has(p.id) ? "✓ Saved" : "+ Save", () => {
    if (saved.has(p.id)) {
      if (
        saved.get(p.id).note &&
        !confirm("Remove this paper and its private note?")
      )
        return;
      saved.delete(p.id);
      c.querySelector(".notes")?.remove();
      if (view === "saved") {
        pool = [...saved.values()].reverse();
        chosen.delete(p.id);
        paint();
      }
    } else {
      if ([...saved.values()].some((x) => duplicates(x, p)))
        return toast("This reference is already in My Library.");
      saved.set(p.id, { ...p });
      noteBox(c, p);
    }
    persist();
    save.textContent = saved.has(p.id) ? "✓ Saved" : "+ Save";
    save.setAttribute("aria-pressed", saved.has(p.id));
  });
  save.setAttribute("aria-pressed", saved.has(p.id));
  const compare = button(
    actions,
    chosen.has(p.id) ? "✓ Selected" : "Compare",
    () => {
      if (chosen.has(p.id)) chosen.delete(p.id);
      else if (chosen.size === 3)
        return toast("Choose up to three papers at a time.");
      else chosen.set(p.id, p);
      compare.setAttribute("aria-pressed", chosen.has(p.id));
      compare.textContent = chosen.has(p.id) ? "✓ Selected" : "Compare";
      tray();
    },
  );
  compare.setAttribute("aria-pressed", chosen.has(p.id));
  if (p.abstract) button(actions, "Ask this paper", () => ask([p]), "primary");
  const extra = add(actions, "details", "", "more");
  add(extra, "summary", "More");
  const tools = add(extra, "div", "", "row");
  if (p.year)
    button(tools, "Download citation", async () =>
      download(
        "reference.bib",
        (await import("./refs.mjs")).serializeRefs([p], "bibtex"),
      ),
    );
  if (p.url) link(tools, "Open access ↗", p.url);
  if (isWork(p.id) && p.citations)
    link(tools, "Cited by " + p.citations, "#cites=" + p.id);
  else if (p.citations) add(tools, "span", p.citations + " citations");
  if (valid(p.id)) link(tools, "PDF ↗", "https://arxiv.org/pdf/" + p.id);
  if (p.subjects?.length)
    link(tools, "Related papers", "#q=" + encodeURIComponent(p.subjects[0]));
  if (view === "saved") {
    const fav = button(
      actions,
      p.favorite ? "★ Favorite" : "☆ Favorite",
      () => {
        p.favorite = !p.favorite;
        persist();
        paint();
      },
    );
    const folder = add(actions, "input", "");
    folder.placeholder = "Collection name";
    folder.value = p.folder || "";
    folder.maxLength = 60;
    folder.setAttribute("aria-label", "Collection name");
    folder.onchange = () => {
      p.folder = folder.value.trim();
      persist();
      folders();
    };
  }
  button(tools, "Add to project", async () => {
    const { addPaper } = await import("./store.mjs");
    modal("Add to a project");
    await addPaper($("inside"), p);
  });
  if (saved.has(p.id)) noteBox(c, saved.get(p.id));
}
function ask(papers) {
  modal(papers.length === 1 ? "Ask this paper" : "Ask these papers");
  const box = add($("inside"), "div", "", "quickAsk");
  add(
    box,
    "p",
    papers.length === 1
      ? papers[0].title
      : "Using " +
          papers.length +
          " abstracts from this page. Full papers are not included.",
  );
  const form = add(box, "form", "");
  const input = add(form, "input", "");
  input.required = true;
  input.maxLength = 350;
  input.placeholder = "Ask about methods, findings or limitations";
  input.setAttribute("aria-label", "Your question");
  const submit = add(form, "button", "Find passages", "primary");
  const prompts = add(box, "div", "", "row");
  const status = add(box, "p", "");
  status.setAttribute("role", "status");
  const output = add(box, "div", "");
  const sources = papers.map((p) => ({ ...p, pages: [p.abstract] }));
  let worker;
  function stop() {
    worker?.terminate();
    worker = null;
  }
  $("dialog").addEventListener("close", stop, { once: true });
  for (const [label, q] of [
    ["Main findings", "What are the main findings?"],
    ["Methods", "What methods were used?"],
    ["Limitations", "What are the limitations?"],
  ]) {
    button(prompts, label, () => {
      input.value = q;
      form.requestSubmit();
    });
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    stop();
    output.replaceChildren();
    const q = input.value.trim();
    const hits = retrieve(sources, q);
    if (!hits.length) {
      status.textContent = "No matching text. Try a word from an abstract.";
      return;
    }
    status.textContent =
      "Closest passages from the abstracts. Check each source before drawing conclusions.";
    const ai = add(output, "div", "", "quickAI");
    const draft = add(ai, "p", "");
    const gen = button(ai, "Write an AI answer", () => {
      if (worker) {
        stop();
        draft.textContent = "";
        gen.textContent = "Write an AI answer";
        return;
      }
      const job = new Worker("./reviewer.js", { type: "module" });
      worker = job;
      gen.textContent = "Cancel";
      draft.textContent = "Loading the model…";
      function done(msg) {
        stop();
        draft.textContent = msg;
        gen.textContent = "Write an AI answer";
      }
      job.onerror = () =>
        done("Could not load the model. You can still read the passages.");
      job.onmessage = ({ data }) => {
        if (worker !== job) return;
        if (data.status) draft.textContent = data.status;
        else
          done(
            data.text
              ? "AI draft · " + data.text
              : "The model could not answer. Check the passages below.",
          );
      };
      job.postMessage({ mode: "writer", study: { question: q, hits } });
    });
    add(
      ai,
      "p",
      "Optional · Loads about 540 MB on first use. AI can make mistakes.",
      "hint",
    );
    hits.forEach((h, i) => {
      const p = papers.find((p) => p.id === h.id);
      const c = add(output, "article", "");
      link(c, "[" + (i + 1) + "] " + h.title + " ↗", paperLink(p));
      add(c, "p", h.text);
    });
  };
  input.focus();
}
function folders() {
  const old = $("folder").value;
  $("folder").replaceChildren(
    new Option("All papers", ""),
    new Option("Favorites", "fav"),
  );
  for (const name of unique(
    [...saved.values()].map((p) => p.folder).filter(Boolean),
  ))
    $("folder").add(new Option(name, "f:" + name));
  $("folder").value = old;
  if ($("folder").selectedIndex < 0) $("folder").selectedIndex = 0;
}
const savedSearches = JSON.parse(
  localStorage.getItem("aether:queries") || "[]",
);
function track() {
  const box = $("tracked");
  box.replaceChildren();
  if (savedSearches.length) add(box, "h3", "Saved searches");
  for (const item of savedSearches) {
    const group = add(box, "div", "", "row");
    link(group, item.label, item.hash);
    button(group, "Remove", () => {
      savedSearches.splice(savedSearches.indexOf(item), 1);
      localStorage.setItem("aether:queries", JSON.stringify(savedSearches));
      track();
    });
  }
}
track();
$("folder").onchange = paint;
$("importRefs").onclick = () => $("refFile").click();
$("refFile").onchange = async () => {
  try {
    const file = $("refFile").files[0];
    const records = (await import("./refs.mjs")).parseRefs(await file.text());
    let n = 0;
    for (const p of records)
      if (![...saved.values()].some((x) => duplicates(x, p))) {
        saved.set(p.id, p);
        n++;
      }
    persist();
    toast(n + " references imported. Duplicates skipped.");
    route();
  } catch {
    toast("Check that the file is a valid .bib or .ris export.");
  } finally {
    $("refFile").value = "";
  }
};
for (const id of ["authorFilter", "subjectFilter", "freeOnly"])
  $(id).oninput = paint;
function paint() {
  tray();
  $("paperResults").replaceChildren();
  const filter = $("filter").value.toLowerCase().trim();
  const folder = $("folder").value;
  const visible = pool.filter(
    (p) =>
      (view !== "saved" ||
        !folder ||
        (folder === "fav" ? p.favorite : "f:" + p.folder === folder)) &&
      (!$("freeOnly").checked || valid(p.id) || p.url) &&
      p.authors
        .join(" ")
        .toLowerCase()
        .includes($("authorFilter").value.toLowerCase()) &&
      [p.title, p.abstract, ...(p.subjects || [])]
        .join(" ")
        .toLowerCase()
        .includes($("subjectFilter").value.toLowerCase()) &&
      [p.title, p.abstract, ...p.authors, saved.get(p.id)?.note]
        .join(" ")
        .toLowerCase()
        .includes(filter),
  );
  const sort = $("sort").selectedIndex;
  if (sort) visible.sort((a, b) => (a.year - b.year) * (sort === 1 ? -1 : 1));
  for (const p of visible) card(p);
  if (view === "saved") {
    $("folder").hidden = $("toProject").hidden = !pool.length;
    $("libraryIntro").classList.toggle("empty", !pool.length);
    $("heading").textContent = pool.length ? "Your reading list" : "";
    $("message").hidden = !pool.length;
  } else $("message").hidden = false;
  if (!visible.length && (view !== "saved" || pool.length))
    add(
      $("paperResults"),
      "p",
      filter
        ? "No matches. Try another filter."
        : view === "saved"
          ? "No papers in this collection match these filters."
          : "No papers found. Try fewer keywords.",
    );
  $("tools").hidden = $("localFilters").hidden = !pool.length;
  $("toProject").disabled = !visible.length;
  $("toProject").onclick = async () => {
    modal("Add " + visible.length + " papers to project");
    await (await import("./store.mjs")).addPaper($("inside"), visible);
  };

  $("actions").replaceChildren();
  if (view === "guide")
    button(
      $("actions"),
      "Copy guide link",
      () => copy(location.href),
      "primary",
    );
  $("extras").replaceChildren();
  $("options").hidden = !pool.length;
  const readable = visible.filter((p) => p.abstract?.trim());
  if (readable.length)
    button($("actions"), "Ask these papers", () => ask(readable), "primary");
  if (view === "search" && query) {
    const old = savedSearches.find((x) => x.hash === location.hash);
    const btn = button(
      $("actions"),
      old ? "Search saved" : "Save search",
      () => {
        savedSearches.push({
          label: query + " · " + $("scope").selectedOptions[0].text,
          hash: location.hash,
          ids: pool.map((p) => p.id),
        });
        localStorage.setItem("aether:queries", JSON.stringify(savedSearches));
        track();
        paint();
      },
    );
    btn.disabled = !!old;
    if (old)
      add(
        $("actions"),
        "small",
        pool.filter((p) => !old.ids.includes(p.id)).length +
          " new on this page since saving",
      );
  }
  if (visible.length) {
    for (const format of ["bibtex", "ris"])
      button($("extras"), "Export " + format.toUpperCase(), async () => {
        try {
          download(
            "aether." + (format === "ris" ? "ris" : "bib"),
            (await import("./refs.mjs")).serializeRefs(visible, format),
          );
        } catch {
          toast(
            "Could not export this selection. Check the reference details.",
          );
        }
      });
    if (view === "saved")
      button($("extras"), "Export notes", () =>
        download(
          "reading-notes.md",
          visible
            .map(
              (p) =>
                "## " +
                p.title +
                "\n\n" +
                paperLink(p) +
                "\n\n" +
                (p.note || ""),
            )
            .join("\n\n"),
        ),
      );
    if (view !== "guide" && visible.every((p) => valid(p.id) || isWork(p.id)))
      button(
        $("extras"),
        "Copy list link",
        () => {
          if (visible.length > 40)
            return toast("Filter the list to 40 papers or fewer to share it.");
          copy(
            location.origin +
              location.pathname +
              "#list=" +
              visible.map((p) => p.id).join(","),
          );
        },
        "primary",
      );
  }
}
$("filter").oninput = paint;
$("sort").onchange = paint;
function search(text) {
  const value = text
    .trim()
    .replace(/^https?:\/\/arxiv\.org\/abs\/|^arxiv:\s*/i, "")
    .replace(/^(\d{4}\.\d{4,5})v\d+$/, "$1");
  if (!value) return;
  const args = new URLSearchParams({ q: value, scope: $("scope").value });
  if ($("year").value) args.set("year", $("year").value);
  if ($("order").value && !$("order").hidden)
    args.set("order", $("order").value);
  const target = "#" + args;
  if (location.hash === target) route();
  else location.hash = target;
}
$("finder").onsubmit = (e) => {
  e.preventDefault();
  search($("q").value);
};
for (const btn of $("suggest").querySelectorAll("button"))
  btn.onclick = () => search(btn.textContent);
$("scope").onchange = () => {
  $("order").hidden = ["arxiv", "semantic"].includes($("scope").value);
};
function pages(params, page, more, provider) {
  for (const id of ["paging", "bottom"]) {
    const box = $(id);
    const href = (n) => {
      const next = new URLSearchParams(params);
      next.set("page", n);
      if (provider) next.set("via", provider);
      return "#" + next;
    };
    if (page > 1) link(box, "← Previous", href(page - 1), "pill");
    add(box, "small", "PAGE " + page);
    if (more) link(box, "Next page →", href(page + 1), "pill");
  }
}
async function route() {
  if (["#demo", "#experiments", "#search"].includes(location.hash)) {
    location.replace("./");
    return;
  }
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const params = new URLSearchParams(location.hash.slice(1));
  const libraryPage = location.pathname.endsWith("/library.html");
  if (libraryPage && location.hash && !params.has("saved")) {
    location.replace("./discover.html" + location.hash);
    return;
  }
  if (!libraryPage && params.has("saved")) {
    location.replace("./library.html");
    return;
  }
  $("finder").hidden = $("advanced").hidden = libraryPage;
  $("libraryIntro").hidden = !libraryPage;
  view = libraryPage
    ? "saved"
    : params.has("list")
      ? "list"
      : params.has("guide")
        ? "guide"
        : params.has("q")
          ? "search"
          : "home";
  const cites = params.get("cites");
  if (isWork(cites)) view = "search";
  const page = Math.min(500, Math.max(1, parseInt(params.get("page")) || 1));
  const year = /^[12]\d{3}$/.test(params.get("year")) ? params.get("year") : "";
  $("scope").value = params.get("scope") || "all";
  if ($("scope").selectedIndex < 0) $("scope").value = "all";
  $("collections").hidden = view !== "saved";
  if (view === "saved") folders();
  $("localFilters").hidden = true;
  $("authorFilter").value = $("subjectFilter").value = "";
  $("freeOnly").checked = false;
  $("scope").onchange();
  $("order").value = params.get("order") || "";
  $("year").value = year;
  $("advanced").open = false;
  $("options").open = false;
  $("advanced").querySelector("summary").textContent = [
    $("scope").selectedOptions[0].text,
    year ? "since " + year : "",
    "Search filters",
  ]
    .filter(Boolean)
    .join(" · ");

  for (const id of ["paging", "bottom"]) $(id).replaceChildren();
  const home = view === "home";
  $("home").hidden = $("intro").hidden = $("suggest").hidden = !home;
  $("workspace").hidden = home;

  $("filter").value = "";
  $("sort").selectedIndex = 0;
  $("sort").options[0].textContent =
    view === "search" ? "Best match" : "List order";
  pool = [];
  chosen.clear();
  hint.clear();
  tray();
  $("tools").hidden = true;
  $("actions").replaceChildren();
  $("paperResults").replaceChildren();
  query = (params.get("q") || "").slice(0, 120);
  $("q").value = query;
  window.scrollTo(0, 0);
  if (home) return;
  const message = (t) => {
    if (!signal.aborted) $("message").textContent = t;
  };
  $("heading").textContent = "Finding papers…";
  message("Loading…");
  try {
    if (view === "saved") {
      $("heading").textContent = "Your reading list";
      pool = [...saved.values()].reverse();
      message(
        "Saved on this browser. Shared links include paper IDs only. Export notes to keep a separate copy.",
      );
    } else {
      if (view === "search" && !valid(query) && $("scope").value !== "arxiv") {
        message("Searching " + $("scope").selectedOptions[0].text + "…");
        const opts = { page, year, cites, order: $("order").value };
        const result =
          $("scope").value === "all"
            ? await scholar(query, signal, opts)
            : await otherIndex($("scope").value, query, signal, opts);
        if (signal.aborted) return;
        pool = uniqueRefs(result.papers);
        $("heading").textContent =
          result.total.toLocaleString() +
          (cites ? " works citing " + cites : " results for “" + query + "”");
        message(
          "Select a title to open the paper. “Ask these papers” uses the available abstracts on this page.",
        );
        pages(params, page, result.more);
        paint();
        return;
      }
      const g = guides[Number(params.get("guide"))];
      let ids =
        view === "guide"
          ? g?.[2].split(" ")
          : view === "list"
            ? unique(params.get("list").split(","))
            : valid(query)
              ? [query]
              : null;
      if (
        (view === "guide" && !g) ||
        (ids &&
          (ids.length > 40 || !ids.every((id) => valid(id) || isWork(id))))
      )
        throw Error("Invalid reading list link.");
      const catalog = ids
        ? await fetch("./guides.json", { signal }).then((r) => r.json())
        : {};
      if (signal.aborted) return;
      const missing = ids?.filter((id) => !catalog[id]);
      const opts = { page, year, provider: params.get("via") };
      let papers = [];
      try {
        const works = missing?.filter(isWork);
        if (works?.length)
          papers = (await scholar("", signal, { ids: works })).papers;
        const arxiv = missing?.filter(valid);
        if (!ids || arxiv.length)
          papers.push(
            ...(await findPapers(query, arxiv, signal, message, opts)),
          );
      } catch (e) {
        if (!ids) throw e;
      }
      if (signal.aborted) return;
      if (ids) {
        const byId = new Map(papers.map((p) => [p.id, p]));
        pool = ids.map(
          (id) =>
            byId.get(id) ||
            catalog[id] || {
              id,
              title: (isWork(id) ? "OpenAlex " : "arXiv ") + id,
              authors: [],
              year: "",
            },
        );
        if (view === "guide") {
          ids.forEach((id, i) => hint.set(id, g[3][i]));
          $("heading").textContent = g[0];
          message(g[1] + " Read in order, or select two papers to compare.");
        } else {
          $("heading").textContent =
            view === "list" ? "Shared reading list" : "Paper lookup";
          const incomplete = pool.filter((x) => !x.year).length;
          message(
            incomplete
              ? "Some metadata could not be retrieved. Open arXiv for the missing details."
              : pool.length +
                  (pool.length === 1 ? " paper" : " papers") +
                  " · Links are public. Your notes stay private.",
          );
        }
      } else {
        pages(params, page, opts.more && page < 250, opts.provider);
        const vectors = papers.map((p) => {
          const frequencies = Object.create(null);
          for (const t of (p.title + " " + p.title + " " + p.abstract)
            .toLowerCase()
            .match(/[a-z0-9]+/g) || [])
            frequencies[t] = (frequencies[t] || 0) + 1;
          return { ...p, terms: frequencies };
        });
        pool = createRanker({ papers: vectors, stop: [] })(
          terms(query).join(" "),
        )
          .map((hit, i) => ({ paper: papers[i], rank: hit.ranks.BM25 }))
          .sort((a, b) => a.rank - b.rank)
          .map((x) => x.paper);
        $("heading").textContent = pool.length + " papers for “" + query + "”";
        message(
          "Showing arXiv papers only. Change Search filters to search all disciplines.",
        );
      }
    }
    paint();
  } catch (e) {
    if (!signal.aborted) {
      $("heading").textContent = "Could not load papers";
      message(e.message);
      button($("actions"), "Retry", route);
    }
  }
}
window.addEventListener("hashchange", route);
route();
