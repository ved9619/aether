import { Cite, plugins } from "@citation-js/core";
import "@citation-js/plugin-bibtex";
import "@citation-js/plugin-ris";
import "@citation-js/plugin-csl";
import DOMPurify from "dompurify";
export const cleanHTML = (html) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "div",
      "b",
      "i",
      "strong",
      "em",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "blockquote",
      "span",
      "u",
      "sup",
      "sub",
    ],
    ALLOWED_ATTR: ["data-ref", "contenteditable"],
    ALLOW_DATA_ATTR: false,
  });
const csl = plugins.config.get("@csl");
function author(name) {
  const parts = name.split(",").map((s) => s.trim());
  if (parts.length > 1) return { family: parts[0], given: parts[1] };
  const names = name.split(" ");
  return { family: names.pop(), given: names.join(" ") };
}
export function entry(p) {
  if (p.csl) return { ...p.csl, id: p.id };
  const x = {
    id: p.id,
    type: p.venue ? "article-journal" : "article",
    title: p.title,
    author: (p.authors || []).map(author),
  };
  for (const k of ["volume", "issue", "page"]) if (p[k]) x[k] = String(p[k]);
  if (p.year) x.issued = { "date-parts": [[Number(p.year)]] };
  if (p.venue) x["container-title"] = p.venue;
  if (p.doi) x.DOI = p.doi.replace(/^https?:\/\/doi.org\//i, "");
  else if (/^W\d+$/.test(p.id)) x.URL = "https://openalex.org/" + p.id;
  else if (p.link) x.URL = p.link;
  else if (!p.file && /^([a-z.-]+\/)?[0-9.]+$/i.test(p.id))
    x.URL = "https://arxiv.org/abs/" + p.id;
  return x;
}
export function parseRefs(raw) {
  if (!/^\s*(?:@\w+\s*[{(]|TY  - )/m.test(raw))
    throw Error("Choose a BibTeX or RIS file.");
  return new Cite(raw).data
    .filter((x) => x.title)
    .map((x) => ({
      id: "ref-" + crypto.randomUUID(),
      title: String(x.title),
      authors: (x.author || []).map(
        (a) => a.literal || [a.family, a.given].filter(Boolean).join(", "),
      ),
      year: x.issued?.["date-parts"]?.[0]?.[0] || "",
      venue: x["container-title"] || "",
      abstract: x.abstract || "",
      doi: x.DOI ? "https://doi.org/" + x.DOI : "",
      csl: x,
    }));
}
export function serializeRefs(sources, format) {
  return new Cite(sources.map(entry)).format(format);
}
export async function formatRefs(sources, ids, style) {
  if (!ids.length) return { refs: [], marks: [] };
  if (!csl.styles.has(style)) {
    const r = await fetch("./csl/" + style + ".csl");
    if (!r.ok) throw Error("Style unavailable");
    csl.styles.add(style, await r.text());
  }
  const items = sources.filter((s) => ids.includes(s.id)).map(entry);
  const engine = csl.engine(items, style, "en-US", "text");
  engine.updateItems([...new Set(ids)]);
  const prior = [],
    marks = [];
  ids.forEach((id, i) => {
    const cit = { citationItems: [{ id }], properties: { noteIndex: 0 } };
    const [, changed] = engine.processCitationCluster(cit, prior, []);
    for (const [n, text] of changed) marks[n] = text;
    prior.push([cit.citationID, 0]);
  });
  return { refs: engine.makeBibliography()[1].map((s) => s.trim()), marks };
}
