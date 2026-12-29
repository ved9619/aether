import { store } from "./store.mjs";
const $ = (id) => document.getElementById(id);
const status = (t) => ($("status").textContent = t);
const add = (node, tag, text, cls = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  node.append(e);
  return e;
};
const labels = {
  match: "Match",
  review: "Needs review",
  conflict: "Possible conflict",
  missing: "No match",
};
let job,
  projects = [],
  sources = [],
  results = [],
  timer;
const selected = () => projects.find((p) => p.id === $("collection").value);
function stop() {
  clearTimeout(timer);
  job?.terminate();
  job = null;
  $("start").disabled = false;
  $("stop").hidden = true;
}
function reset() {
  stop();
  results = [];
  $("report").hidden = true;
  $("results").replaceChildren();
  status("");
}
function select() {
  const project = selected();
  $("evidence").hidden = !!project;
  $("evidence").required = !project;
  $("draft").hidden = !project;
  $("sourceList").hidden = !project;
  $("sourceList").replaceChildren();
  for (const s of project?.sources || []) {
    const li = add($("sourceList"), "li", "");
    const label = add(li, "label", "");
    const check = add(label, "input", "");
    check.type = "checkbox";
    check.disabled = !s.pages?.some((t) => t.trim());
    check.checked = !s.excluded && !check.disabled;
    label.append(
      " " +
        s.title +
        (check.disabled ? " · No text" : s.file ? " · File" : " · Abstract"),
    );
  }
}
$("collection").onchange = select;
$("reviewForm").oninput = reset;
$("reviewForm").onreset = () => {
  reset();
  setTimeout(select);
};
$("demo").onclick = () => {
  if (
    ($("essay").value || $("evidence").value) &&
    !confirm("Replace your pasted text with the sample?")
  )
    return;
  reset();
  $("collection").value = "";
  select();
  $("essay").value =
    "The solar panels generated more power in summer [1]. The solar panels generated less power in summer [1]. The study tracked 80 rooftops [1]. Electricity bills fell across the city [1].";
  $("evidence").value =
    "In summer the solar panels generated more power than in winter. The study tracked 40 rooftops.";
};
$("draft").onclick = async () => {
  const p = selected();
  const data = JSON.parse(localStorage.getItem("aether:draft:" + p.id) || "{}");
  if (!data.html) return status("No draft saved for this project.");
  if (
    $("essay").value &&
    !confirm("Replace the text in this box with the saved draft?")
  )
    return;
  const { cleanHTML } = await import("./refs.mjs");
  if (p !== selected()) return;
  const box = document.createElement("div");
  box.innerHTML = cleanHTML(data.html);
  for (const el of box.querySelectorAll("[data-ref]"))
    el.replaceWith(
      " [" + (1 + p.sources.findIndex((s) => s.id === el.dataset.ref)) + "]",
    );
  for (const el of box.querySelectorAll("br,p,div,li,h1,h2,h3")) el.after("\n");
  reset();
  $("essay").value = box.textContent.trim();
};
function evidence(h) {
  const s = sources[h.source];
  return (
    "[" +
    (h.source + 1) +
    "] " +
    s.title +
    (s.file ? " · Page " + h.page : s.id ? " · Abstract" : "")
  );
}
function draw(claims) {
  results = claims;
  const open = new Set(
    [...$("results").children].flatMap((el, i) => (el.open ? [i] : [])),
  );
  $("stats").replaceChildren();
  for (const [level, label] of Object.entries(labels)) {
    const count = claims.filter((c) => c.level === level).length;
    if (count) add($("stats"), "span", count + " · " + label, level);
  }
  $("results").replaceChildren();
  claims.forEach((c, i) => {
    const item = add($("results"), "details", "", c.level);
    item.open = open.has(i);
    const summary = add(item, "summary", "");
    add(summary, "b", labels[c.level]);
    add(summary, "span", c.raw);
    add(item, "p", c.reason);
    for (const hit of c.hits) {
      add(item, "h3", evidence(hit));
      add(item, "blockquote", hit.text);
    }
  });
  $("report").hidden = false;
}
$("download").onclick = () => {
  const report = [
    "Aether · Evidence review",
    $("status").textContent,
    "Verify each excerpt in context.",
    ...results.map((c) =>
      [
        labels[c.level] + " · " + c.raw,
        c.reason,
        ...c.hits.map((h) => evidence(h) + "\n" + h.text),
      ].join("\n"),
    ),
  ].join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([report], { type: "text/plain" }));
  a.download = "evidence-review.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
$("stop").onclick = () => {
  stop();
  status("Stopped. Any visible results are preliminary.");
};
$("reviewForm").onsubmit = (e) => {
  e.preventDefault();
  reset();
  const essay = $("essay").value.trim(),
    mode = $("mode").value;
  const checks = $("sourceList").querySelectorAll("input");
  status("Preparing your sources…");
  sources = selected()
    ? selected().sources.map((s, i) => ({
        title: s.title,
        id: s.id,
        authors: s.authors,
        year: s.year,
        file: s.file,
        pages: checks[i].checked ? s.pages : [],
      }))
    : [{ title: "Pasted source", pages: [$("evidence").value.trim()] }];
  if (!essay || !sources.some((s) => s.pages.some(Boolean)))
    return status("Enter essay text and include at least one readable source.");
  $("start").disabled = true;
  $("stop").hidden = false;
  const fail = () => {
    stop();
    status(
      results.length
        ? "AI unavailable. Showing preliminary passage matches. Try CPU only or passages only."
        : "Could not start. Try a shorter section or a current browser.",
    );
  };
  try {
    const worker = (job = new Worker("./claim-worker.mjs", { type: "module" }));
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(fail, 120000);
    };
    arm();
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (job !== worker) return;
      arm();
      if (data.message) status(data.message);
      if (data.claims) draw(data.claims);
      if (data.fallback || data.error) return fail();
      if (data.done) {
        stop();
        const engine = {
          webgpu: "Local AI · WebGPU",
          wasm: "Local AI · CPU",
          text: "Passages only · no model needed",
        }[data.used];
        status(
          engine +
            " · " +
            results.length +
            (results.length === 1 ? " sentence checked" : " sentences checked"),
        );
        $("status").scrollIntoView({ block: "nearest" });
      }
    };
    worker.postMessage({ essay, sources, mode });
  } catch {
    fail();
  }
};
try {
  projects = await store("getAll");
  for (const p of projects) $("collection").add(new Option(p.name, p.id));
  if (location.hash === "#draft" && projects.length) {
    $("collection").value =
      localStorage.getItem("aether-active") || projects[0].id;
    select();
    if (selected()) $("draft").click();
  }
} catch {
  status("Project storage unavailable. Paste a passage to continue.");
}
