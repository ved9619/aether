import { lookup, doiOf } from "./match.mjs";
const ref = document.querySelector("#ref"),
  box = document.querySelector("#result");
const providers = ["Crossref", "Semantic Scholar"];
let run;
function clear() {
  run?.abort();
  run = null;
  box.replaceChildren();
  ref.setCustomValidity("");
}
ref.oninput = clear;
document.querySelector("#example").onclick = () => {
  clear();
  ref.value =
    "Watson, J. D. & Crick, F. H. C. (1953). Molecular Structure of Nucleic Acids: A Structure for Deoxyribose Nucleic Acid. https://doi.org/10.1038/171737a0";
  ref.focus();
};
function add(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}
function render(results) {
  box.replaceChildren();
  const matches = results
    .flatMap((r) => r.records || [])
    .filter((m) => m.level !== "none")
    .sort((a, b) => b.rank - a.rank);
  const best = matches[0],
    done = results.every((r) => r.status !== "Checking…");
  const partial = results.some((r) => !r.records);
  const level = best?.level || (!done ? "wait" : partial ? "partial" : "none");
  add(
    box,
    "h2",
    {
      found: "Matching record found",
      check: "Possible match · check details",
      none: "Not found in either index",
      partial: "Lookup incomplete",
      wait: "Checking indexes…",
    }[level],
    level,
  );
  add(
    box,
    "p",
    results.map((r) => r.source + " · " + r.status).join("   /   "),
    "fine",
  );
  if (!best && done)
    add(
      box,
      "p",
      partial
        ? "An index could not complete the search. Try again later or check the publisher."
        : "Try the title alone or confirm the DOI. A missing record does not establish that a citation was invented.",
    );
  const seen = new Set();
  for (const m of matches) {
    const p = m.paper,
      key = doiOf(p.doi || "") || p.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const card = add(box, "div", "", "record");
    add(
      card,
      "small",
      m.source.toUpperCase() +
        (m.level === "check" ? " · CHECK DETAILS" : " · MATCH"),
    );
    add(card, "h3", p.title || "Untitled record");
    add(
      card,
      "p",
      [p.authors.join(", "), p.year, p.venue].filter(Boolean).join(" · "),
    );
    for (const note of m.warnings) add(card, "p", "⚠ " + note);
    if (p.doi || p.id) {
      const link = add(
        card,
        "a",
        p.doi ? "Open DOI ↗ " + p.doi : "Open Semantic Scholar ↗",
      );
      link.href = p.doi
        ? "https://doi.org/" + encodeURI(p.doi)
        : "https://www.semanticscholar.org/paper/" + encodeURIComponent(p.id);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    if (seen.size === 3) break;
  }
}
document.querySelector("#checkForm").onsubmit = async (e) => {
  e.preventDefault();
  clear();
  const value = ref.value.trim();
  if (value.length < 4 || (value.match(/\b10\.\d{4,9}\//g) || []).length > 1) {
    ref.setCustomValidity(
      "Enter one title or one reference with a single DOI.",
    );
    ref.reportValidity();
    return;
  }
  const job = (run = new AbortController());
  const results = providers.map((source) => ({ source, status: "Checking…" }));
  render(results);
  const timeout = setTimeout(() => job.abort(), 12000);
  await Promise.all(
    results.map(async (r) => {
      try {
        r.records = await lookup(value, r.source, job.signal);
        for (const m of r.records) m.source = r.source;
        r.status = r.records.some((m) => m.level !== "none")
          ? "Record located"
          : "No close match";
      } catch (err) {
        r.status = job.signal.aborted
          ? "Timed out"
          : err.message === "Rate limited"
            ? "Rate limited"
            : "Unavailable";
      }
      if (run === job) render(results);
    }),
  );
  clearTimeout(timeout);
};
