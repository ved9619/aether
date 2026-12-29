export const clean = (t) =>
  String(t || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi.org\//, "")
    .trim();
export function duplicates(a, b) {
  if (a.id === b.id) return true;
  const x = normalize(a.doi),
    y = normalize(b.doi);
  if (x && y) return x === y;
  return (
    a.title?.length > 12 &&
    normalize(a.title) === normalize(b.title) &&
    String(a.year) === String(b.year)
  );
}
export const uniqueRefs = (list) =>
  list.filter((p, i) => !list.slice(0, i).some((x) => duplicates(p, x)));
export function landing(p) {
  if (/^https:\/\/doi\.org\//i.test(p.doi)) return p.doi;
  if (/^https:\/\//i.test(p.link)) return p.link;
  if (/^W\d+$/.test(p.id)) return "https://openalex.org/" + p.id;
  if (/^(?:[a-z.-]+\/\d{7}|\d{4}\.\d{4,5})$/i.test(p.id))
    return "https://arxiv.org/abs/" + p.id;
  return "";
}
const cache = new Map();
export async function cached(url, signal) {
  const key = String(url),
    existing = cache.get(key);
  if (existing && Date.now() - existing.at < 300000) return existing.body;
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok)
    throw Error(
      res.status === 429
        ? "The index is busy. Try another index or retry later."
        : "Index returned " + res.status + ". Try another index.",
    );
  const body = await res.json();
  if (cache.size >= 15) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), body });
  return body;
}
const doiURL = (id) => (id ? "https://doi.org/" + normalize(id) : "");
export async function otherIndex(scope, query, signal, { year, page, order }) {
  const offset = (page - 1) * 20;
  if (scope === "crossref") {
    const url = new URL("https://api.crossref.org/works");
    url.searchParams.set("query.bibliographic", query);
    url.searchParams.set("rows", 20);
    url.searchParams.set("offset", offset);
    if (year)
      url.searchParams.set("filter", "from-pub-date:" + year + "-01-01");
    if (order)
      url.searchParams.set(
        "sort",
        order.startsWith("cited") ? "is-referenced-by-count" : "published",
      );
    const data = (await cached(url, signal)).message;
    const papers = data.items
      .filter((w) => w.DOI && w.title?.[0])
      .map((w) => ({
        id: "doi:" + normalize(w.DOI),
        doi: doiURL(w.DOI),
        title: clean(w.title[0]),
        year: w.published?.["date-parts"]?.[0]?.[0] || "",
        authors: (w.author || []).map(
          (a) => a.name || [a.family, a.given].filter(Boolean).join(", "),
        ),
        abstract: clean(w.abstract),
        venue: w["container-title"]?.[0],
        source: "Crossref",
        citations: w["is-referenced-by-count"],
        volume: w.volume,
        issue: w.issue,
        page: w.page,
        type: w.type,
      }));
    return {
      papers,
      total: data["total-results"],
      more: offset + 20 < data["total-results"] && page < 500,
    };
  }
  if (scope === "semantic") {
    const url = new URL(
      "https://api.semanticscholar.org/graph/v1/paper/search",
    );
    url.searchParams.set("query", query);
    url.searchParams.set("limit", 20);
    url.searchParams.set("offset", offset);
    if (year) url.searchParams.set("year", year + "-");
    url.searchParams.set(
      "fields",
      "title,abstract,authors,year,externalIds,venue,citationCount,openAccessPdf",
    );
    const d = await cached(url, signal);
    return {
      papers: (d.data || []).map((w) => ({
        id: "s2:" + w.paperId,
        link: "https://www.semanticscholar.org/paper/" + w.paperId,
        doi: doiURL(w.externalIds?.DOI),
        title: clean(w.title),
        authors: w.authors.map((a) => a.name),
        abstract: clean(w.abstract),
        year: w.year,
        source: "Semantic Scholar",
        venue: w.venue,
        citations: w.citationCount,
        url: w.openAccessPdf?.url?.startsWith("https://")
          ? w.openAccessPdf.url
          : null,
      })),
      total: d.total || 0,
      more: !!d.next && page < 50,
    };
  }
  const u = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  const q = [
    "(" + query + ")",
    scope === "pubmed" ? "SRC:MED" : "",
    year ? "FIRST_PDATE:[" + year + "-01-01 TO 2100-12-31]" : "",
  ]
    .filter(Boolean)
    .join(" AND ");
  u.searchParams.set("query", q);
  u.searchParams.set("format", "json");
  u.searchParams.set("pageSize", 20);
  u.searchParams.set("resultType", "core");
  if (order)
    u.searchParams.set(
      "sort",
      order.startsWith("cited") ? "CITED desc" : "P_PDATE_D desc",
    );
  const tokenKey = "aether:cursor:" + u.toString() + ":";
  if (page > 1) {
    const cursor = sessionStorage.getItem(tokenKey + page);
    if (!cursor)
      throw Error(
        "This medical index needs the previous page. Restart at page one.",
      );
    u.searchParams.set("cursorMark", cursor);
  }
  const d = await cached(u, signal);
  if (d.nextCursorMark)
    sessionStorage.setItem(tokenKey + (page + 1), d.nextCursorMark);
  const papers = (d.resultList?.result || []).map((w) => ({
    id: "ep:" + w.source + ":" + w.id,
    link: "https://europepmc.org/article/" + w.source + "/" + w.id,
    doi: doiURL(w.doi),
    title: clean(w.title),
    year: w.pubYear,
    authors: (w.authorList?.author || [])
      .map((a) => a.fullName || a.collectiveName)
      .filter(Boolean),
    abstract: clean(w.abstractText),
    source: w.source === "MED" ? "PubMed via Europe PMC" : "Europe PMC",
    venue: w.journalInfo?.journal?.title,
    volume: w.journalInfo?.volume,
    issue: w.journalInfo?.issue,
    page: w.pageInfo,
    citations: w.citedByCount,
    retracted: (w.pubTypeList?.pubType || []).some((t) =>
      /^retracted publication$/i.test(t),
    ),
    url: w.pmcid ? "https://europepmc.org/articles/" + w.pmcid : null,
  }));
  return {
    papers,
    total: d.hitCount,
    more: !!d.nextCursorMark && offset + 20 < d.hitCount,
  };
}
