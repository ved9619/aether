const $ = (id) => document.getElementById(id);
const terminal = ["Published", "Failed"];
const fmt = (x) => (x > 0 ? "+" : "") + x.toFixed(3);
function add(parent, tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
async function api(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error("Request failed (" + response.status + ")");
  return response.json();
}
function log(event) {
  const div = add($("events"), "div", "");
  add(div, "b", "● " + event.name);
  add(div, "span", event.note);
}
function fail(error) {
  log({ name: "Error", note: error.message });
  $("run").disabled = false;
}
let stream, active;
function display(s) {
  window.dispatchEvent(new CustomEvent("corpus", { detail: s }));
  if (document.documentElement.dataset.demo) setupCommentary(s);
  $("results").hidden = $("download").hidden = false;
  $("download").href = "/runs/" + s.id + "/bundle";
  const report = $("reportView");
  report.hidden = !s.report;
  report.open = false;
  const body = $("reportBody");
  body.replaceChildren();
  for (const block of (s.report || "").split(/\n{2,}/)) {
    if (!block.trim()) continue;
    const node = add(body, block.startsWith("#") ? "h3" : "p", "");
    const plain = block.replace(/^#+ /, "");
    let start = 0;
    // Only generated arXiv links are clickable. Titles and excerpts stay plain text.
    for (const m of plain.matchAll(
      /\[([^\n]*?)\]\((https:\/\/arxiv\.org\/abs\/[a-zA-Z0-9.\/-]+)\)/g,
    )) {
      node.append(plain.slice(start, m.index));
      const a = add(node, "a", m[1] + " ↗");
      a.href = m[2];
      a.target = "_blank";
      a.rel = "noopener";
      start = m.index + m[0].length;
    }
    node.append(plain.slice(start));
  }
  const r = s.result;
  $("tag").textContent = s.verdict.toUpperCase() + " · " + s.mode.toUpperCase();
  $("selection").hidden = !s.selection;
  $("selection").textContent = s.selection || "";
  $("metrics").replaceChildren();
  for (const [name, value] of [
    ["OVERLAP MRR", r.baseline.toFixed(3)],
    [(r.method || s.plan.method) + " MRR", r.candidate.toFixed(3)],
    ["Δ MRR", fmt(r.delta)],
    ["95% INTERVAL", r.ci.map((x) => x.toFixed(4)).join(" to ")],
  ]) {
    const box = add($("metrics"), "div", "");
    add(box, "small", name);
    add(box, "b", value);
  }
  $("chart").replaceChildren();
  $("n").textContent = r.rows.length + " QUERIES";
  const rows = r.rows
    .map((row, i) => ({
      ...row,
      ...s.data.papers.find((d) => d.id === row.id),
    }))
    .sort((a, b) => a.delta - b.delta);
  const scale = Math.max(0.01, ...rows.map((x) => Math.abs(x.delta)));
  $("filter").value = "";
  function list() {
    $("papers").replaceChildren();
    rows.forEach((row, i) => {
      if (!row.title.toLowerCase().includes($("filter").value.toLowerCase()))
        return;
      const div = add($("papers"), "div", "");
      div.id = "paper" + i;
      const a = add(div, "a", row.title + " ↗");
      a.href = "https://arxiv.org/abs/" + row.id;
      a.target = "_blank";
      a.rel = "noopener";
      add(
        div,
        "small",
        row.year + " · " + row.query.join(" ") + " · Δ " + fmt(row.delta),
      );
    });
  }
  rows.forEach((row, i) => {
    const a = add($("chart"), "a", "");
    a.href = "#paper" + i;
    a.onclick = () => {
      $("filter").value = "";
      list();
    };
    a.title = row.title + " · " + fmt(row.delta);
    a.setAttribute("aria-label", a.title);
    const h = (Math.abs(row.delta) * 47) / scale;
    Object.assign(a.style, {
      height: Math.max(1, h) + "%",
      top: 50 - (row.delta > 0 ? h : 0) + "%",
      background: row.delta < 0 ? "#e67a56" : row.delta ? "#14846c" : "#afbfba",
    });
  });
  $("filter").oninput = list;
  list();
  const evidence = $("abstracts");
  evidence.replaceChildren();
  evidence.hidden = !s.excerpts?.length;
  if (s.excerpts?.length) {
    add(evidence, "h2", "Abstract excerpts");
    add(
      evidence,
      "p",
      "Sentences matched by keyword coverage. Open each paper to check context.",
    );
    for (const item of s.excerpts) {
      const link = add(evidence, "a", item.id + " ↗");
      link.href = "https://arxiv.org/abs/" + item.id;
      link.target = "_blank";
      add(evidence, "p", "“" + item.excerpt + "”");
    }
    if (s.brief) add(evidence, "p", s.brief);
  }
  const lead = $("lead");
  lead.hidden = !s.lead;
  lead.replaceChildren();
  if (s.lead) {
    add(lead, "small", "EXPLORATORY QUESTION");
    add(lead, "h2", s.lead.question);
    add(lead, "p", s.lead.detail);
    for (const id of s.lead.sources) {
      const link = add(lead, "a", id + " ↗  ");
      link.href = "https://arxiv.org/abs/" + id;
      link.target = "_blank";
    }
  }
  $("review").textContent = [
    s.review,
    s.rationale,
    s.critique,
    "MRR averages reciprocal ranks. Only the source abstract counts as relevant. The interval uses 2,000 paired bootstrap samples.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
async function openRun(id) {
  stream?.close();
  active = id;
  $("run").disabled = true;
  $("events").replaceChildren();
  $("results").hidden = $("download").hidden = true;
  $("tag").textContent = "STUDY · " + id.slice(0, 8);
  const s = await api("/runs/" + id);
  if (active !== id) return;
  $("title").textContent = s.title;
  $("hyp").textContent = s.hypothesis
    ? "Hypothesis · " + s.hypothesis
    : "Preparing study…";
  if (terminal.includes(s.events.at(-1)?.name)) {
    s.events.forEach(log);
    if (s.report) display(s);
    $("run").disabled = false;
    return;
  }
  stream = new EventSource("/runs/" + id + "/events");
  stream.onmessage = (e) => {
    const event = JSON.parse(e.data);
    log(event);
    if (terminal.includes(event.name)) {
      stream.close();
      refresh(id).catch(fail);
    }
  };
  stream.onerror = () => {
    stream.close();
    fail(Error("Stream disconnected. Reload to check progress."));
  };
}
async function refresh(id) {
  const items = await api("/runs");
  $("history").replaceChildren();
  for (const x of items)
    add($("history"), "option", x.title + " · " + x.id.slice(0, 6)).value =
      x.id;
  if (items.length) {
    $("history").value = id || items[0].id;
    await openRun($("history").value);
  }
}
$("source").onchange = () => {
  $("topicBox").hidden = !$("source").selectedIndex;
  $("topic").required = !$("topicBox").hidden;
};
$("width").oninput = () => ($("count").value = $("width").value + " terms");
$("history").onchange = () => openRun($("history").value).catch(fail);
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  $("run").disabled = true;
  try {
    const body = JSON.stringify({
      topic: $("source").selectedIndex ? $("topic").value.trim() : "",
      width: +$("width").value,
      method: $("method").value,
      ai: $("ai").checked,
    });
    const { id } = await api("/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    await refresh(id);
  } catch (error) {
    fail(error);
  }
};
if (document.documentElement.dataset.demo) {
  $("history").hidden = true;
  $("ai").parentElement.hidden = true;
  const series = api("./series.json");
  async function demo() {
    const id = $("method").value + "-" + $("width").value;
    active = id;
    $("run").disabled = true;
    const s = await api("./" + id + ".json");
    if (active !== id) return;
    $("hyp").textContent = "Hypothesis · " + s.hypothesis;
    $("events").replaceChildren();
    s.events.forEach(log);
    display(s);
    $("tag").textContent =
      s.verdict.toUpperCase() +
      " · " +
      s.plan.method +
      " · UP TO " +
      s.plan.width +
      " TERMS";
    const points = await series;
    $("compare").hidden = s.plan.method === "Auto";
    const chart = $("series");
    chart.replaceChildren();
    function inspect(width) {
      const values = points.filter((x) => x.width === width);
      $("readout").textContent =
        width +
        (width === 1 ? " term" : " terms") +
        "  ·  Overlap " +
        values[0].baseline.toFixed(3) +
        "  ·  BM25 " +
        values[0].mrr.toFixed(3) +
        "  ·  TF-IDF " +
        values[1].mrr.toFixed(3);
      for (const btn of chart.children)
        btn.setAttribute("aria-pressed", String(+btn.value === width));
    }
    for (let width = 1; width <= 8; width++) {
      const values = points.filter((x) => x.width === width);
      const btn = add(chart, "button", "");
      btn.value = width;
      btn.setAttribute("aria-label", "Inspect " + width + " terms");
      const bars = add(btn, "span", "");
      for (const score of [values[0].baseline, values[0].mrr, values[1].mrr])
        add(bars, "i", "").style.height = score * 100 + "%";
      add(btn, "b", width);
      btn.onclick = () => inspect(width);
    }
    inspect(s.plan.width);
    $("download").href = "./" + id + ".zip";
    $("run").disabled = false;
  }
  enableResearch(demo);
} else refresh().catch(fail);
