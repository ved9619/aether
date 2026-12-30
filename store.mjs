import { duplicates } from "./catalog.mjs";
// Separate stores keep autosaving a note from copying a whole PDF.
let db;
function open() {
  if (!db)
    db = new Promise((resolve, reject) => {
      const req = indexedDB.open("aether-projects", 1);
      req.onupgradeneeded = () => {
        for (const name of ["projects", "files"])
          req.result.createObjectStore(name);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return db;
}
export async function store(method, key, value, table = "projects") {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const tx = conn.transaction(
      table,
      ["get", "getAll"].includes(method) ? "readonly" : "readwrite",
    );
    const obj = tx.objectStore(table);
    const request =
      method === "put"
        ? obj.put(value, key)
        : method === "getAll"
          ? obj.getAll()
          : obj[method](key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
export const create = (name) => ({
  id: crypto.randomUUID(),
  name: name.trim(),
  sources: [],
  history: [],
  notes: "",
  updated: Date.now(),
});
export function insert(project, p) {
  if (project.sources.some((x) => duplicates(x, p))) return false;
  project.sources.push({
    ...p,
    status: "To read",
    tags: "",
    note: p.note || "",
    pages: p.pages || [p.abstract || ""],
  });
  return true;
}
export async function save(p) {
  p.updated = Date.now();
  await store("put", p.id, p);
}
export async function addPaper(parent, paper) {
  const box = document.createElement("div");
  box.className = "projectPick";
  parent.append(box);
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Choose project");
  const projects = await store("getAll");
  projects.forEach((p) => select.add(new Option(p.name, p.id)));
  select.add(new Option("New project", ""));
  const input = document.createElement("input");
  input.placeholder = "Project name";
  input.maxLength = 90;
  select.onchange = () => (input.hidden = !!select.value);
  select.onchange();
  const btn = document.createElement("button");
  btn.textContent = "Add paper";
  btn.className = "primary";
  box.append(select, input, btn);
  btn.onclick = async () => {
    if (!select.value && !input.value.trim()) return input.focus();
    btn.disabled = true;
    try {
      const p = select.value
        ? await store("get", select.value)
        : create(input.value);
      const added = (Array.isArray(paper) ? paper : [paper]).filter((item) =>
        insert(p, item),
      ).length;
      await save(p);
      const link = document.createElement("a");
      link.href = "./projects.html#" + p.id;
      link.textContent = "Open " + p.name + " →";
      box.replaceChildren(
        added ? added + " added." : "Already in this project.",
        link,
      );
    } catch {
      btn.disabled = false;
      btn.textContent = "Could not save. Retry";
    }
  };
}
