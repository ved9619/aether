import { store, create, save } from "./store.mjs";
import { cleanHTML, formatRefs } from "./refs.mjs";
import { retrieve } from "./evidence.mjs";
const $ = (id) => document.getElementById(id),
  editor = $("editor");
const log = (t) => ($("status").textContent = t);
const projects = await store("getAll");
if (!projects.length) {
  const p = create("My research");
  await save(p);
  projects.push(p);
}
const p =
  projects.find(
    (x) =>
      x.id ===
      (location.hash.slice(1) || localStorage.getItem("aether-active")),
  ) || projects[0];
for (const item of projects) $("project").add(new Option(item.name, item.id));
$("project").value = p.id;
$("project").onchange = () => {
  location.hash = $("project").value;
  location.reload();
};
$("manage").href = "./projects.html#" + p.id;
localStorage.setItem("aether-active", p.id);
const key = "aether:draft:" + p.id;
const read = () => JSON.parse(localStorage.getItem(key) || "{}");
const draft = read();
const history = draft.history || [];
const sources = p.sources.filter((x) => !x.file || x.fileKey);
let savedRange,
  refs = [],
  renderId = 0,
  ready = Promise.resolve();
function state() {
  return {
    title: $("title").value,
    style: $("style").value,
    html: cleanHTML(editor.innerHTML),
  };
}
function persist() {
  try {
    localStorage.setItem(key, JSON.stringify({ ...state(), history }));
    log(
      (editor.innerText.trim().match(/\S+/g) || []).length +
        " words · Saved on this device",
    );
  } catch {
    log("Storage is full. Export your draft now.");
  }
}
function snapshot() {
  history.unshift({ ...state(), at: new Date().toLocaleString() });
  history.length = Math.min(20, history.length);
  persist();
  versions();
}
function versions() {
  $("versions").replaceChildren();
  for (const [i, x] of history.entries()) {
    const btn = document.createElement("button");
    btn.textContent = "Restore " + x.at + " · " + x.title;
    btn.onclick = () => {
      if (
        confirm(
          "Restore this version? Your current draft will be saved in history.",
        )
      ) {
        snapshot();
        load(x);
        persist();
      }
    };
    $("versions").append(btn);
  }
}
function load(data) {
  savedRange = null;
  editor.innerHTML = cleanHTML(data.html || "");
  $("title").value = data.title ?? p.name;
  $("style").value = data.style || "apa";
  versions();
  render();
}
async function refresh() {
  const token = ++renderId;
  const nodes = [...editor.querySelectorAll("[data-ref]")];
  const valid = nodes.filter((n) =>
    sources.some((x) => x.id === n.dataset.ref),
  );
  const { marks, refs: entries } = await formatRefs(
    sources,
    valid.map((n) => n.dataset.ref),
    $("style").value,
  );
  if (token !== renderId) return;
  refs = entries;
  valid.forEach((node, i) => {
    if (node.textContent !== marks[i]) node.textContent = marks[i];
  });
  for (const n of nodes)
    if (!valid.includes(n)) n.textContent = "[missing source]";
  $("refTitle").hidden = !refs.length;
  $("bibliography").replaceChildren(
    ...refs.map((t) => {
      const node = document.createElement("p");
      node.textContent = t;
      return node;
    }),
  );
  if (valid.length !== nodes.length)
    log("A cited source is missing. Restore it or replace the citation.");
}
function render() {
  ready = refresh().catch((e) => {
    log("Citation formatting failed. Check the reference.");
    console.error(e);
  });
}
function capture() {
  const selection = getSelection();
  if (
    selection.rangeCount &&
    editor.contains(selection.anchorNode) &&
    editor.contains(selection.focusNode)
  )
    savedRange = selection.getRangeAt(0).cloneRange();
}
document.addEventListener("selectionchange", capture);
function focus() {
  const last = savedRange?.cloneRange();
  editor.focus();
  savedRange = last;
  const r =
    savedRange && editor.contains(savedRange.startContainer)
      ? savedRange
      : document.createRange();
  if (r !== savedRange) {
    r.selectNodeContents(editor);
    r.collapse(false);
  }
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(r);
}
function cite(s) {
  const span = document.createElement("span");
  span.dataset.ref = s.id;
  span.contentEditable = "false";
  span.textContent = "[citation]";
  return span;
}
function insert(...nodes) {
  focus();
  const r = getSelection().getRangeAt(0);
  if (r.startContainer.parentElement?.closest("[data-ref]"))
    r.setStartAfter(r.startContainer.parentElement.closest("[data-ref]"));
  r.collapse(false);
  const fragment = document.createDocumentFragment();
  fragment.append(...nodes);
  const end = fragment.lastChild;
  r.insertNode(fragment);
  r.setStartAfter(end);
  r.collapse(true);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  capture();
  persist();
  render();
}
function paragraph(t, tag = "p") {
  const el = document.createElement(tag);
  el.textContent = t;
  return el;
}
function list() {
  const panel = $("citations");
  panel.replaceChildren();
  if (!sources.length)
    panel.textContent =
      "Add references from Discover or My Library. Standalone PDFs have no citation metadata.";
  for (const s of sources) {
    if (
      ![s.title, ...s.authors]
        .join(" ")
        .toLowerCase()
        .includes($("find").value.toLowerCase())
    )
      continue;
    const b = paragraph("+ " + s.title + " · " + (s.year || "n.d."), "button");
    b.onclick = () => insert(cite(s), " ");
    panel.append(b);
  }
}
$("find").oninput = list;
editor.oninput = () => {
  persist();
  render();
};
editor.onpaste = (e) => {
  e.preventDefault();
  document.execCommand(
    "insertText",
    false,
    e.clipboardData.getData("text/plain"),
  );
};
editor.ondrop = (e) => e.preventDefault();
$("title").oninput = persist;
$("style").onchange = () => {
  persist();
  render();
};
$("snapshot").onclick = snapshot;
for (const b of document.querySelectorAll("[data-cmd]"))
  b.onclick = () => {
    focus();
    document.execCommand(b.dataset.cmd, false, b.dataset.value);
    persist();
  };
$("outline").onclick = () =>
  insert(
    ...[
      "Research question",
      "Scope and search strategy",
      "Findings across studies",
      "Limitations and disagreements",
      "Conclusion",
    ].map((t) => paragraph(t, "h2")),
  );
$("notes").onclick = () =>
  p.notes
    ? insert(...p.notes.split("\n").map((t) => paragraph(t)))
    : log("No project notes yet.");
$("review").onclick = () => {
  const hits = retrieve(sources, "Compare the main findings");
  if (!hits.length)
    return log("Add abstracts or attach a text PDF to a reference first.");
  const nodes = [paragraph("Evidence for review", "h2")];
  for (const hit of hits) {
    const source = sources.find((s) => s.id === hit.id);
    const el = paragraph(
      "“" + hit.text + "” " + (hit.page ? "(PDF p. " + hit.page + ") " : ""),
    );
    el.append(cite(source));
    nodes.push(el);
  }
  nodes.push(
    paragraph("Which findings agree, and how did methods differ?", "h3"),
  );
  snapshot();
  insert(...nodes);
};
function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
$("md").onclick = async () => {
  await ready;
  const text = [...editor.childNodes]
    .map(
      (n) =>
        (n.nodeName === "H2" ? "## " : "") + (n.innerText ?? n.textContent),
    )
    .join("\n\n");
  download(
    "aether.md",
    new Blob([
      [
        "# " + $("title").value,
        text,
        refs.length ? "## References" : "",
        ...refs,
      ].join("\n\n"),
    ]),
  );
};
$("docx").onclick = async () => {
  await ready;
  const { word } = await import("./word.mjs");
  download("aether.docx", await word($("title").value, editor, refs));
};
$("pdf").onclick = async () => {
  await ready;
  $("printed").textContent = $("title").value;
  print();
};
load(draft);
editor.contentEditable = "true";
list();
log("Draft for " + p.name + " · Saves automatically on this device");
