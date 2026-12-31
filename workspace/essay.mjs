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
  match: "Supported",
  review: "Needs review",
  partial: "Partially supported",
  contradicted: "Contradicted",
  conflict: "Possible conflict",
  missing: "Insufficient evidence",
  unavailable: "Source unavailable",
  uncited: "No citation linked",
};
let job,
  projects = [],
  sources = [],
  results = [],
  timer;
const selected = () => projects.find((p) => p.id === $("collection").value);
let controller;
const online = () => $("collection").value === "online";
const quick = $("quickCheck");
if (quick) {
  $("mode").addEventListener("change", preview);
  $("settingsToggle").onclick = () => {
    const settings = $("checkSettings");
    settings.hidden = !settings.hidden;
    $("settingsToggle").setAttribute("aria-expanded", String(!settings.hidden));
  };
  $("reviewForm").addEventListener(
    "invalid",
    (e) => {
      if ($("checkSettings").contains(e.target) && $("checkSettings").hidden)
        $("settingsToggle").click();
    },
    true,
  );
}
function preview() {
  if (quick) {
    const words = $("essay").value.match(/\S+/g)?.length || 0;
    $("wordCount").textContent = words + (words === 1 ? " word" : " words");
    const empty = !$("essay").value.trim();
    $("firstUse").textContent =
      $("mode").value === "large"
        ? "DeBERTa Base + Large runs on CPU. The first download is about 940 MB. Use a desktop with ample memory. If browser storage is limited, the download may repeat."
        : $("mode").value === "deep"
        ? "Deep check runs locally on CPU. The first check downloads about 290 MB and may take several minutes."
        : "The first AI check downloads about 71–143 MB. Choose Deep check in Settings for complex paraphrases or Passages only to skip AI.";
    $("firstUse").hidden = empty || $("mode").value === "text";
    $("clearEssay").hidden = empty;
    $("preview").hidden = empty;
    $("lookupHint").hidden = !online();
    $("lookupNotice").hidden = !online();
    $("autoDemo").hidden = !online();
  }
  if (!online()) return;
  const { entries, body, recovered } = parseEssay($("essay").value);
  $("detected").textContent = entries.length
    ? entries.length +
      (entries.length === 1 ? " reference" : " references") +
      " detected · View lookup details"
    : "Include a References heading or inline DOI";
  if (entries.length && !/\[\d|\([^()]*\b(?:19|20)\d{2}/.test(body))
    $("detected").textContent =
      entries.length +
      " references found but no inline citations. Add [1] or (Author, year) after claims.";
  if (recovered) $("detected").textContent =
    entries.length + " references · " + recovered + " inferred footnotes · Check numbering";
  $("queries").replaceChildren();
  for (const e of entries)
    add($("queries"), "li", "[" + e.number + "] " + (e.error || e.query));
}
function coverage(s) {
  if (s.kind === "pdf") return "Full text · PDF";
  if (s.kind === "article") return "Full text · " + s.provider;
  return s.issue || "Abstract only · " + s.provider;
}
function linkTo(node, s, page) {
  if (!s.link) return;
  const link = add(
    node,
    "a",
    page && s.file ? "Open page " + page + " ↗" : "Open full paper ↗",
  );
  link.href = s.link + (page && s.file ? "#page=" + page : "");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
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
      (sources.length === 1 ? " paper with evidence" : " papers with evidence"),
  );
  const full = sources.filter((s) => s.kind).length;
  const abstracts = sources.filter((s) => s.pages.length && !s.kind).length;
  add(
    box,
    "p",
    full +
      " full text · " +
      abstracts +
      " abstract only · " +
      (sources.length - full - abstracts) +
      " unavailable",
  );
  for (const s of sources) {
    const row = add(box, "details", "");
    add(row, "summary", "[" + s.number + "] " + s.title + " · " + coverage(s));
    if (s.id) {
      const a = add(row, "a", "Open DOI ↗ " + s.id);
      a.href = "https://doi.org/" + encodeURI(s.id);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    if (s.note) add(row, "p", s.note);
    if (s.recordURL && !s.link) {
      const record = add(row, "a", "View record on PMC ↗");
      record.href = s.recordURL;
      record.target = "_blank";
      record.rel = "noopener noreferrer";
    }
    if (s.link) {
      add(row, "br", "");
      linkTo(row, s);
    } else if (s.pages.length) add(row, "p", s.pages[0]);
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
  $("recheckDeep").hidden = true;
  $("recheckDeep").onclick = null;
  results = [];
  $("papers").hidden = true;
  $("papers").replaceChildren();
  $("report").hidden = true;
  $("claimFilter").value = "all";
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
    "The encoder is composed of a stack of 12 identical layers [1]. Each layer has two sub-layers [1]. The authors evaluated the model on two machine translation tasks (Vaswani et al., 2017).\n\nReferences\n[1] Vaswani et al. (2017). Attention Is All You Need. arXiv:1706.03762";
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
  preview();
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
  preview();
};
function evidence(h) {
  const s = sources[h.source];
  return (
    "[" +
    (s.number ?? h.source + 1) +
    "] " +
    s.title +
    (s.labels
      ? " · " + s.labels[h.page - 1]
      : s.file
        ? " · Page " + h.page
        : s.id
          ? " · Abstract"
          : "")
  );
}
function suggestSearch(item, text) {
  const panel = add(item, "details", "", "context");
  add(panel, "summary", "Find possible sources");
  add(panel, "p", "Edit the keywords before searching. Discover sends the terms below to research indexes and may save them in browser history. Suggestions are not verified citations.");
  const input = add(panel, "input", "");
  input.setAttribute("aria-label", "Search keywords");
  input.maxLength = 120;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.value = [...new Set(text.toLowerCase().match(/\p{L}{5,}/gu) || [])]
    .filter(t => !/^(these|those|could|would|which|their|there|about|study|found|using|shows)$/.test(t))
    .slice(0, 5).join(" ").slice(0,120);
  const button = add(panel, "button", "Send keywords to Discover ↗");
  button.type = "button";
  button.onclick = () => {
    const q = input.value.trim();
    if (!q) return input.focus();
    window.open("./discover.html#" + new URLSearchParams({q}), "_blank", "noopener,noreferrer");
  };
}
function filterClaims() {
  const value = $("claimFilter").value;
  let shown = 0;
  for (const row of $("results").children) {
    const level = row.className;
    row.hidden = !(
      value === "all" ||
      value === level ||
      (value === "cited" && level !== "uncited") ||
      (value === "linked" && !["uncited", "unavailable"].includes(level)) ||
      (value === "attention" &&
        ["conflict", "contradicted", "review", "partial", "missing"].includes(level))
    );
    if (!row.hidden) shown++;
  }
  $("filterLabel").hidden = results.length < 5 && value === "all";
  $("filterCount").textContent =
    value === "all"
      ? ""
      : shown +
        " of " +
        results.length +
        " shown. Export includes all sentences.";
  updateExpansion();
}
$("claimFilter").onchange = filterClaims;
function updateExpansion() {
  const rows = [...$("results").children].filter((row) => !row.hidden);
  $("expandClaims").hidden = !rows.length;
  $("expandClaims").textContent = rows.every((row) => row.open)
    ? "Collapse all"
    : "Expand all";
}
$("results").addEventListener("toggle", updateExpansion, true);
$("expandClaims").onclick = () => {
  const rows = [...$("results").children].filter((row) => !row.hidden);
  const expand = rows.some((row) => !row.open);
  for (const row of rows) row.open = expand;
  updateExpansion();
};
function draw(claims) {
  if (!results.length && claims.length >= 10) {
    const cited = claims.filter(c => c.level !== "uncited").length;
    if (cited && cited < claims.length / 2) $("claimFilter").value = "cited";
  }
  results = claims;
  const open = new Set(
    [...$("results").children].flatMap((el, i) => (el.open ? [i] : [])),
  );
  const unmapped = claims.filter((c) => c.level === "uncited").length;
  $("citationHelp").hidden = !unmapped;
  $("citationHelp").textContent =
    "No citation linked for " + unmapped + " of " + claims.length + " sentences. These were skipped." +
    " Add [1] or (Author, year) next to each sourced claim. Copied footnote links may lose their numbers.";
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
    if (c.level === "uncited") suggestSearch(item, c.clean);
    for (const hit of c.hits) {
      add(item, "h3", evidence(hit));
      add(item, "blockquote", hit.text);
      const s = sources[hit.source];
      if (s.link) {
        const context = add(item, "details", "", "context");
        add(
          context,
          "summary",
          s.file ? "Read this page" : "Read this section",
        );
        context.ontoggle = () => {
          if (!context.open || context.childElementCount > 1) return;
          const text = s.pages[hit.page - 1];
          const pos = text.indexOf(hit.text);
          const para = add(context, "p", "");
          if (pos < 0) para.textContent = text;
          else {
            para.append(text.slice(0, pos));
            const mark = add(para, "mark", hit.text);
            para.append(text.slice(pos + hit.text.length));
            para.scrollTop = Math.max(
              0,
              mark.getBoundingClientRect().top -
                para.getBoundingClientRect().top -
                65,
            );
          }
        };
        linkTo(item, s, hit.page);
      }
    }
  });
  filterClaims();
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
          coverage(s) +
          (s.id ? " https://doi.org/" + s.id : "") +
          (s.link ? " · " + s.link : ""),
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
    if (!entries.length) {
      status(
        "No references detected. Add a References heading and your bibliography, include a DOI or arXiv ID, or choose Paste source text under Evidence.",
      );
      if (quick && $("checkSettings").hidden) $("settingsToggle").click();
      $("status").scrollIntoView({ block: "nearest" });
      return;
    }
    essay = body;
    const request = (controller = new AbortController());
    $("start").disabled = true;
    $("stop").hidden = false;
    const progress = (n) =>
      status(
        ($("readFull").checked
          ? "Finding and reading open papers · "
          : "Finding abstracts · ") +
          n +
          " of " +
          entries.length,
      );
    progress(0);
    let found;
    try {
      found = await resolveList(
        entries,
        request.signal,
        progress,
        $("readFull").checked,
      );
    } catch {
      if (request.signal.aborted) return;
      stop();
      status(
        "Paper lookup failed. Retry, turn off full text, or paste a source passage.",
      );
      return;
    }
    if (request.signal.aborted) return;
    sources = found;
    papers();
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
  analyze(essay, mode);
};
function analyze(essay, mode) {
  $("recheckDeep").hidden = true;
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
      timer = setTimeout(fail, mode === "large" ? 600000 : mode === "deep" ? 300000 : 120000);
    };
    arm();
    worker.onerror = () => {
      if (job === worker) fail();
    };
    worker.onmessage = ({ data }) => {
      if (job !== worker) return;
      arm();
      if (data.message) status(data.message);
      if (data.claims) draw(data.claims);
      if (data.fallback || data.error) return fail();
      if (data.done) {
        stop();
        if (["webgpu", "wasm"].includes(data.used) && results.some(c => c.level === "review")) {
          $("recheckDeep").hidden = false;
          $("recheckDeep").onclick = () => {
            $("mode").value = "deep";
            preview();
            analyze(essay, "deep");
          };
        }
        const engine = {
          webgpu: "Local AI · WebGPU",
          large: "DeBERTa Base + Large · CPU",
          deep: "Deep check · DeBERTa · CPU",
          wasm: "Local AI · CPU",
          text: "Passages only · no model needed",
        }[data.used];
        const linked = results.filter(c => !["uncited", "unavailable"].includes(c.level));
        if (!linked.length && results.length) {
          status(results.every(c => c.uncited)
            ? "No citations linked. AI did not run. Add [1] or (Author, year) after a sourced claim."
            : "No linked source text available. Check the references or paste source passages.");
          return;
        }
        status(
          engine +
            " · " +
            results.length +
            " sentences scanned · " +
            results.filter((c) => !["uncited", "unavailable"].includes(c.level))
              .length +
            " checked against readable sources",
        );
        if (!$("status").closest("[hidden]"))
          $("status").scrollIntoView({ block: "start" });
      }
    };
    worker.postMessage({ essay, sources, mode });
  } catch {
    fail();
  }
}
try {
  projects = await store("getAll");
  for (const p of projects) $("collection").add(new Option(p.name, p.id));
  if (!quick && location.hash === "#draft" && projects.length) {
    $("collection").value =
      localStorage.getItem("aether-active") || projects[0].id;
    select();
    if (selected()) $("draft").click();
  }
} catch {
  status("Project storage unavailable. Paste a passage to continue.");
}
