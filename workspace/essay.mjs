import { parseEssay, resolveList } from "./bibliography.mjs";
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
let controller;
const online = () => $("collection").value === "online";
function preview() {
  if (!online()) return;
  const { entries } = parseEssay($("essay").value);
  $("detected").textContent = entries.length
    ? entries.length +
      (entries.length === 1 ? " reference" : " references") +
      " detected · View lookup details"
    : "Include a References heading or inline DOI";
  $("queries").replaceChildren();
  for (const e of entries)
    add($("queries"), "li", "[" + e.number + "] " + (e.error || e.query));
}
function papers() {
  const box = $("papers");
  box.replaceChildren();
  box.hidden = false;
  add(
    box,
    "h2",
    sources.filter((s) => s.pages.length).length +
      " of " +
      sources.length +
      (sources.length === 1 ? " abstract available" : " abstracts available"),
  );
  for (const s of sources) {
    const row = add(box, "details", "");
    add(
      row,
      "summary",
      "[" + s.number + "] " + s.title + " · " + (s.issue || s.provider),
    );
    if (s.id) {
      const a = add(row, "a", "Open DOI ↗ " + s.id);
      a.href = "https://doi.org/" + encodeURI(s.id);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    if (s.pages.length) add(row, "p", s.pages[0]);
  }
}
function stop() {
  controller?.abort();
  controller = null;
  clearTimeout(timer);
  job?.terminate();
  job = null;
  $("start").disabled = false;
  $("stop").hidden = true;
}
function reset() {
  stop();
  results = [];
  $("papers").hidden = true;
  $("papers").replaceChildren();
  $("report").hidden = true;
  $("results").replaceChildren();
  status("");
}
function select() {
  const project = selected();
  $("automatic").hidden = !online();
  $("manualHelp").hidden = online();
  $("evidence").hidden = online() || !!project;
  preview();
  $("evidence").required = !online() && !project;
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
$("essay").addEventListener("input", preview);
select();
$("reviewForm").oninput = reset;
$("reviewForm").onreset = () => {
  reset();
  setTimeout(select);
};
$("autoDemo").onclick = () => {
  if ($("essay").value && !confirm("Replace your essay with the example?"))
    return;
  reset();
  $("essay").value =
    "The Transformer relies entirely on attention mechanisms [1]. The authors evaluated the model on two machine translation tasks (Vaswani et al., 2017). The study tracked annual rainfall in Europe [1].\n\nReferences\n[1] Vaswani et al. (2017). Attention Is All You Need. arXiv:1706.03762";
  preview();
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
    (s.number ?? h.source + 1) +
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
    ...sources
      .filter((s) => s.auto)
      .map(
        (s) =>
          "[" +
          s.number +
          "] " +
          s.title +
          " · " +
          (s.issue || s.provider) +
          (s.id ? " https://doi.org/" + s.id : ""),
      ),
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
$("reviewForm").onsubmit = async (e) => {
  e.preventDefault();
  reset();
  let essay = $("essay").value.trim(),
    mode = $("mode").value;
  const checks = $("sourceList").querySelectorAll("input");
  status("Preparing your sources…");
  if (online()) {
    const { entries, body } = parseEssay(essay);
    if (!body.trim())
      return status("Include essay sentences before the bibliography.");
    essay = body;
    const request = (controller = new AbortController());
    $("start").disabled = true;
    $("stop").hidden = false;
    const progress = (n) =>
      status("Finding cited papers · " + n + " of " + entries.length);
    progress(0);
    const found = await resolveList(entries, request.signal, progress);
    if (request.signal.aborted) return;
    sources = found;
    if (entries.length) papers();
    else {
      $("papers").hidden = false;
      add(
        $("papers"),
        "p",
        "No identifiable references. Include a References heading and the entries below it, or include DOIs. Author and year alone may refer to several papers.",
      );
    }
  } else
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
  if (!essay || (!online() && !sources.some((s) => s.pages.some(Boolean))))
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
        $("status").scrollIntoView({ block: "start" });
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
