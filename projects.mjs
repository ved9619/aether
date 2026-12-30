import { save, store, create, insert } from "./store.mjs";
import { paperLink, bibtex } from "./library.mjs";
import { retrieve, citation, markdown } from "./evidence.mjs";
const $ = (id) => document.getElementById(id);
const askMode =
  location.pathname.endsWith("/ask.html") ||
  new URLSearchParams(location.search).has("ask");
document.body.classList.toggle("askMode", askMode);
let project,
  current,
  page = 0,
  worker,
  objectURL;
document.addEventListener("click", (e) => {
  if (e.target.closest("#projectTools summary")) return;
  $("projectTools").open = false;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("projectTools").open = false;
});
function state(t) {
  $("state").textContent = t;
}
function el(parent, name, text, click) {
  const node = document.createElement(name);
  node.textContent = text;
  if (click) node.onclick = click;
  parent.append(node);
  return node;
}
function button(parent, text, click) {
  return el(parent, "button", text, click);
}
function download(name, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function persist() {
  try {
    await save(project);
    state("Saved in this browser");
  } catch {
    state("Storage failed. Export your notes before closing this tab.");
  }
}
function notes(show) {
  $("notesPane").hidden = !show;
  $("sourcePane").hidden = show;
  $("notesTab").setAttribute("aria-pressed", show);
  $("sourceTab").setAttribute("aria-pressed", !show);
}
function pin(text) {
  if (!text.trim()) return;
  project.notes += (project.notes ? "\n\n" : "") + text;
  $("notes").value = project.notes;
  persist();
  notes(true);
  $("notes").scrollTop = $("notes").scrollHeight;
}
function sources() {
  const list = $("list");
  list.replaceChildren();
  const filter = $("search").value.trim().toLowerCase();
  const status = $("statusFilter");
  $("total").textContent = project.sources.length + " TOTAL";
  $("included").textContent =
    project.sources.filter((s) => !s.excluded).length + " SELECTED";
  for (const s of project.sources) {
    if (status.selectedIndex && s.status !== status.value) continue;
    if (
      ![s.title, s.tags, s.note, ...s.authors]
        .join(" ")
        .toLowerCase()
        .includes(filter)
    )
      continue;
    const row = el(list, "div", "");
    row.className = "source";
    const checkbox = el(row, "input", "");
    checkbox.type = "checkbox";
    checkbox.checked = !s.excluded;
    checkbox.setAttribute("aria-label", "Include " + s.title);
    checkbox.onchange = () => {
      s.excluded = !checkbox.checked;
      persist();
      sources();
    };
    const btn = button(row, s.title, () => {
      show(s);
      $("reader").scrollIntoView({ block: "nearest" });
    });
    btn.setAttribute("aria-current", current === s);
    el(
      btn,
      "span",
      [
        s.file
          ? s.pages.length + " pages"
          : s.abstract
            ? "Abstract"
            : "Metadata only",
        s.status,
        s.tags,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
}
function readPage(n, quote = "") {
  page = n;
  $("position").textContent =
    n === -1 ? "Abstract" : "Page " + (n + 1) + " of " + current.pages.length;
  $("prev").disabled = n <= 0;
  $("next").disabled = n >= current.pages.length - 1;
  const value =
    (n === -1 ? current.abstract : current.pages[n]) ||
    (current.file
      ? "No extractable text on this page."
      : "No abstract was available. Add the full PDF to ask questions about the text.");
  const pos = quote ? value.indexOf(quote) : -1;
  const body = $("page");
  body.textContent = pos < 0 ? value : value.slice(0, pos);
  body.parentElement.scrollTop = 0;
  if (pos >= 0) {
    const mark = el(body, "mark", quote);
    body.append(value.slice(pos + quote.length));
    mark.scrollIntoView({ block: "center" });
  }
}
async function show(s, n = 0, quote = "") {
  notes(false);
  current = s;
  sources();
  $("empty").hidden = !!s;
  $("active").hidden = !s;
  if (objectURL) {
    URL.revokeObjectURL(objectURL);
    objectURL = null;
  }
  if (!s) return;
  $("title").textContent = s.title;
  $("authors").textContent = s.file
    ? s.textFile
      ? "Private text file"
      : "Private PDF · extracted text"
    : [s.year, ...s.authors.slice(0, 4)].filter(Boolean).join(" · ");
  $("stage").value = s.status;
  $("tags").value = s.tags;
  $("note").value = s.note;
  $("attach").hidden = !!s.file;
  $("pager").hidden = !s.file;
  $("original").hidden = !!s.file;
  $("original").href = paperLink(s);
  readPage(n, quote);
  if (quote) $("reader").scrollIntoView({ block: "nearest" });
  if (s.file) {
    const file = await store("get", s.fileKey || s.id, null, "files");
    if (current !== s || !file) return;
    objectURL = URL.createObjectURL(file);
    $("original").href = objectURL;
    $("original").hidden = false;
  }
}
function answers() {
  const box = $("answers");
  box.replaceChildren();
  for (const entry of [...project.history].reverse()) {
    const card = el(box, "article", "");
    el(card, "h3", entry.question);
    if (entry.answer) {
      el(card, "small", "AI DRAFT · VERIFY BELOW");
      el(card, "p", entry.answer);
      button(card, "Save draft with sources", () =>
        pin(
          "AI draft · " +
            entry.question +
            "\n" +
            entry.answer +
            "\n" +
            entry.hits
              .map((h, i) => "[" + (i + 1) + "] " + citation(h))
              .join("\n"),
        ),
      );
    }
    entry.hits.forEach((hit, i) => {
      const details = el(card, "details", "");
      details.open = i === 0;
      el(details, "summary", "[" + (i + 1) + "] " + citation(hit));
      el(details, "p", hit.text);
      button(details, "Show passage", () => {
        const s = project.sources.find((x) => x.id === hit.id);
        if (s) show(s, s.file ? hit.page - 1 : 0, hit.text);
      });
      button(details, "Pin to notes", () =>
        pin("“" + hit.text + "”\n— " + citation(hit)),
      );
    });
  }
}
function cancel() {
  worker?.terminate();
  worker = null;
  $("submit").textContent = $("ai").checked ? "Ask Qwen →" : "Find evidence →";
  $("progress").textContent = "";
}
function ask() {
  if (worker) {
    cancel();
    return;
  }
  const q = $("question").value.trim();
  if (!q) return;
  const hits = retrieve(project.sources, q);
  if (!hits.length) {
    $("progress").textContent =
      "No matching passages in selected sources. Try a keyword from the text or add a readable PDF.";
    return;
  }
  const entry = { question: q, hits };
  project.history.push(entry);
  persist();
  answers();
  $("progress").textContent =
    "Found " + hits.length + " relevant passages. Click a source to verify.";
  if (!$("ai").checked) return;
  const job = new Worker("./reviewer.js", { type: "module" });
  worker = job;
  $("submit").textContent = "Cancel AI";
  const fail = () => {
    cancel();
    $("progress").textContent =
      "AI unavailable. The matched passages remain available.";
  };
  job.onerror = fail;
  job.onmessage = ({ data }) => {
    if (worker !== job) return;
    if (data.status) {
      $("progress").textContent = data.status;
      return;
    }
    if (!data.text) return fail();
    entry.answer = data.text;
    persist();
    answers();
    cancel();
  };
  job.postMessage({ mode: "writer", study: { question: q, hits } });
}
async function open(id) {
  cancel();
  const projects = (await store("getAll")).sort(
    (a, b) => b.updated - a.updated,
  );
  if (!projects.length) {
    const p = create("My research");
    await save(p);
    projects.push(p);
  }
  project = projects.find((p) => p.id === id) || projects[0];
  localStorage.setItem("aether-active", project.id);
  history.replaceState(null, "", "#" + project.id);
  $("projects").replaceChildren(
    ...projects.map((p) => new Option(p.name, p.id)),
  );
  $("projects").value = project.id;
  $("switchDesk").href =
    (askMode ? "./projects.html#" : "./ask.html#") + project.id;
  $("switchDesk").textContent = askMode ? "Open project →" : "Ask AI →";
  $("notes").value = project.notes;
  $("statusFilter").selectedIndex = 0;
  $("search").value = "";
  answers();
  show(project.sources[0]);
  if (askMode && innerWidth > 980) $("question").focus({ preventScroll: true });
  state("Local workspace · " + project.sources.length + " sources");
}
async function ingest(file, target) {
  if (!target && /\.txt$/i.test(file.name)) {
    const text = (await file.text()).trim();
    if (!text) throw Error("Empty text file");
    const id = crypto.randomUUID();
    const source = {
      id,
      title: file.name,
      file: true,
      textFile: true,
      pages: [text],
      authors: [],
    };
    if (!insert(project, source)) throw Error("Already in this project");
    try {
      await store("put", id, new Blob([text], { type: "text/plain" }), "files");
    } catch (error) {
      project.sources.pop();
      throw error;
    }
    await persist();
    return show(project.sources.at(-1));
  }
  if (!file.name.toLowerCase().endsWith(".pdf"))
    throw Error("Select PDF files only.");
  const pdf = await import("./pdf/pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./pdf/pdf.worker.min.mjs",
    location.href,
  ).href;
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      state("Reading " + file.name + " · page " + i + " of " + doc.numPages);
      const pg = await doc.getPage(i);
      const content = await pg.getTextContent();
      pages.push(
        content.items
          .map((t) => t.str || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      );
      pg.cleanup();
    }
    if ($("useOCR").checked && pages.some((page) => !page))
      await (await import("./ocr.mjs")).recognize(doc, pages, state);
    if (!pages.some(Boolean))
      throw Error(
        "No text found. Use a searchable PDF. For scans, enable English OCR and try again.",
      );
    const id = crypto.randomUUID();
    const title = file.name.replace(/\.pdf$/i, "");
    await store("put", id, file, "files");
    if (target) {
      target.file = true;
      target.fileKey = id;
      target.pages = pages;
    } else if (
      !insert(project, { id, title, file: true, pages, authors: [] })
    ) {
      await store("delete", id, null, "files");
      throw Error(
        "A document with that title already exists. Rename the file if it is a different source.",
      );
    }
    await persist();
    show(target || project.sources.at(-1));
  } finally {
    await task.destroy();
  }
}
$("projects").onchange = () => open($("projects").value);
$("new").onclick = async () => {
  const name = prompt("Project name")?.trim();
  if (name) {
    const p = create(name);
    await save(p);
    open(p.id);
  }
};
$("rename").onclick = async () => {
  const name = prompt("Project name", project.name)?.trim();
  if (name) {
    project.name = name;
    await persist();
    $("projects").selectedOptions[0].textContent = name;
  }
};
$("upload").onclick = () => $("files").click();
$("attach").onclick = () => $("attachment").click();
$("files").onchange = $("attachment").onchange = async (event) => {
  const picker = event.target;
  const target = picker.id === "attachment" ? current : null;
  const failures = [];
  const controls = ["projects", "new", "upload", "attach", "import", "remove"];
  for (const id of controls) $(id).disabled = true;
  for (const file of picker.files) {
    try {
      await ingest(file, target);
    } catch (e) {
      failures.push(file.name + " · " + e.message);
    }
  }
  picker.value = "";
  for (const id of controls) $(id).disabled = false;
  state(
    failures.length
      ? failures.join(" / ")
      : project.sources.length + " sources in this project",
  );
};
$("import").onclick = () => {
  const list = $("savedList");
  list.replaceChildren();
  const saved = new Map(
    JSON.parse(localStorage.getItem("aether:shelf:v1") || "[]"),
  );
  if (!saved.size)
    el(
      list,
      "p",
      "Save papers in Discover or add them directly using + Project.",
    );
  for (const paper of saved.values()) {
    const btn = button(list, paper.title, async () => {
      if (insert(project, paper)) {
        await persist();
        show(project.sources.at(-1));
        btn.textContent = "Added · " + paper.title;
        btn.disabled = true;
      }
    });
    btn.disabled = project.sources.some((x) => x.id === paper.id);
  }
  $("savedBox").showModal();
};
$("close").onclick = () => $("savedBox").close();
$("search").oninput = sources;
$("statusFilter").onchange = sources;
$("sourceTab").onclick = () => notes(false);
$("notesTab").onclick = () => notes(true);
$("stage").onchange = () => {
  current.status = $("stage").value;
  sources();
  persist();
};
$("tags").oninput = () => {
  current.tags = $("tags").value;
  sources();
  persist();
};
$("note").oninput = () => {
  current.note = $("note").value;
  persist();
};
$("notes").oninput = () => {
  project.notes = $("notes").value;
  persist();
};
$("quote").onmousedown = (e) => e.preventDefault();
$("quote").onclick = () => {
  const selection = window.getSelection();
  if (
    !selection?.toString().trim() ||
    !$("page").contains(selection.anchorNode) ||
    !$("page").contains(selection.focusNode)
  )
    return state("Select text in the reader first.");
  pin(
    "“" +
      selection.toString().trim() +
      "”\n— " +
      current.title +
      (current.file && page >= 0 ? " · p. " + (page + 1) : " · abstract"),
  );
};
$("pin").onclick = () => pin(current.title + "\n" + current.note);
$("prev").onclick = () => readPage(page - 1);
$("next").onclick = () => readPage(page + 1);
$("remove").onclick = async () => {
  if (
    !confirm(
      "Remove this source, its source notes and linked chat entries? Pinned project notes will remain.",
    )
  )
    return;
  cancel();
  const old = current;
  project.sources = project.sources.filter((s) => s !== old);
  project.history = project.history.filter(
    (h) => !h.hits.some((hit) => hit.id === old.id),
  );
  show(project.sources[0]);
  if (askMode && innerWidth > 980) $("question").focus({ preventScroll: true });
  answers();
  await persist();
  if (old.file) await store("delete", old.fileKey || old.id, null, "files");
};
$("ask").onsubmit = (e) => {
  e.preventDefault();
  ask();
};
$("ai").onchange = () => {
  if (!worker) cancel();
};
$("methods").onclick = () => {
  $("question").value = "Compare methods";
  ask();
};
$("limits").onclick = () => {
  $("question").value = "What limitations are reported?";
  ask();
};
$("review").onclick = () => {
  const rows = $("rows");
  rows.replaceChildren();
  const included = project.sources
    .filter((s) => !s.excluded)
    .sort((a, b) => (a.year || 9999) - (b.year || 9999));
  if (!included.length)
    el(rows, "p", "Add a source and check its box to begin.");
  for (const source of included) {
    const item = el(rows, "details", "");
    el(item, "summary", (source.year || "Undated") + " · " + source.title);
    if (source.note) el(item, "p", source.note);
    for (const [label, pattern] of [
      [
        "Methods",
        /\b(methods?|sample|participants|procedure|randomi[sz]ed)\b/i,
      ],
      ["Findings", /\b(results?|found|findings?|showed|conclusions?)\b/i],
      ["Limitations", /\b(limitations?|caveats?|weaknesses|limited by)\b/i],
    ]) {
      el(item, "h3", label);
      const n = source.pages.findIndex((page) => pattern.test(page));
      if (n < 0) {
        el(item, "p", "No matching wording in available text.");
        continue;
      }
      const page = source.pages[n],
        index = page.search(pattern);
      const quote = page.slice(Math.max(0, index - 75), index + 280);
      el(item, "p", quote);
      button(
        item,
        source.file ? "View page " + (n + 1) : "View abstract",
        () => {
          $("matrix").close();
          show(source, n, quote);
          $("reader").scrollIntoView({ block: "nearest" });
        },
      );
    }
  }
  $("matrix").showModal();
};
$("overview").onclick = () => {
  if (worker) return;
  $("question").value = "Compare the main findings";
  ask();
};
$("clear").onclick = () => {
  if (confirm("Clear this project’s question history?")) {
    cancel();
    project.history = [];
    answers();
    persist();
  }
};
$("export").onclick = () => download("aether-notes.md", markdown(project));
$("bib").onclick = () => {
  const refs = project.sources.filter((s) => s.year);
  if (!refs.length)
    return state(
      "Add a paper from Discover to export its citation. PDF imports have no verified bibliographic record.",
    );
  download("aether.bib", bibtex(refs));
  state(
    "Exported " +
      refs.length +
      " references. Standalone PDFs or incomplete records are excluded.",
  );
};
open(location.hash.slice(1)).catch(() =>
  state("Browser storage is unavailable. Allow local storage and refresh."),
);
