export const valid = (id) =>
  typeof id === "string" && /^(?:[a-z.-]+\/\d{7}|\d{4}\.\d{4,5})$/i.test(id);
export const unique = (xs) => [...new Set(xs)];
const clean = (t) =>
  String(t || "")
    .replace(/\s+/g, " ")
    .trim();
export function parse(record, source) {
  let title, id, year, authors, abstract;
  if (source === "DataCite") {
    const a = record.attributes || {};
    if (!record.id?.toLowerCase().startsWith("10.48550/arxiv.")) return;
    id = record.id.slice(15);
    title = a.titles?.[0]?.title;
    year = a.publicationYear;
    authors = (a.creators || []).map((x) => x.name);
    abstract = a.descriptions?.find(
      (x) => x.descriptionType === "Abstract",
    )?.description;
  } else {
    const loc = record.primary_location;
    if (loc?.source?.id !== "https://openalex.org/S4306400194") return;
    id = loc.landing_page_url?.match(/^https?:\/\/arxiv\.org\/abs\/(.+)$/)?.[1];
    title = record.title;
    year = record.publication_year;
    authors = (record.authorships || []).map((x) => x.author?.display_name);
    const words = [];
    for (const [word, slots] of Object.entries(
      record.abstract_inverted_index || {},
    ))
      for (const i of slots) if (i >= 0 && i < 10000) words[i] = word;
    abstract = words.join(" ");
  }
  if (!valid(id) || !clean(title)) return;
  return {
    id,
    title: clean(title),
    authors: authors.map(clean).filter(Boolean),
    year: /^\d{4}$/.test(year) ? String(year) : "",
    abstract: clean(abstract),
    source,
  };
}
export function terms(query) {
  const stop =
    "a an and are as at be by can could do does for from how in is it of on or the this to what when where which who why with would".split(
      " ",
    );
  return unique(query.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((x) => !stop.includes(x))
    .slice(0, 6);
}
export async function findPapers(query, ids, signal, notify, options = {}) {
  const keys = terms(query);
  if (!ids && !keys.length)
    throw Error("Enter a topic using keywords, for example “solar cells”.");
  const dc = new URL("https://api.datacite.org/dois");
  dc.searchParams.set(
    "query",
    ids
      ? "doi:(" +
          ids.map((i) => '"10.48550/arxiv.' + i + '"').join(" OR ") +
          ")"
      : "prefix:10.48550 AND (" + keys.join(" AND ") + ")",
  );
  dc.searchParams.set(
    "fields[dois]",
    "titles,descriptions,creators,publicationYear",
  );
  dc.searchParams.set("page[size]", 40);
  const oa = new URL("https://api.openalex.org/works");
  oa.searchParams.set(
    "filter",
    "primary_location.source.id:S4306400194" +
      (ids ? ",doi:" + ids.map((i) => "10.48550/arxiv." + i).join("|") : ""),
  );
  if (!ids) oa.searchParams.set("search", keys.join(" "));
  oa.searchParams.set("per_page", 40);
  oa.searchParams.set(
    "select",
    "title,primary_location,abstract_inverted_index,publication_year,authorships",
  );
  if (!ids) {
    dc.searchParams.set("page[number]", options.page || 1);
    oa.searchParams.set("page", options.page || 1);
    if (options.year) {
      dc.searchParams.set(
        "query",
        dc.searchParams.get("query") +
          " AND publicationYear:[" +
          options.year +
          " TO *]",
      );
      oa.searchParams.set(
        "filter",
        oa.searchParams.get("filter") +
          ",from_publication_date:" +
          options.year +
          "-01-01",
      );
    }
  }
  const found = new Map();
  let responded = false;
  const providers = [
    ["DataCite", dc, "data"],
    ["OpenAlex", oa, "results"],
  ];
  // DOI lookups work best on DataCite. OpenAlex supports relevance search.
  if (!ids) providers.reverse();
  for (const [source, url, key] of providers) {
    if (options.provider && source !== options.provider) continue;
    notify("Searching arXiv via " + source + "…");
    try {
      const res = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(11000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      });
      if (!res.ok) continue;
      const data = await res.json();
      const records = data[key];
      if (!Array.isArray(records)) continue;
      responded = true;
      for (const record of records) {
        const paper = parse(record, source);
        if (paper && (!ids || ids.includes(paper.id)) && !found.has(paper.id))
          found.set(paper.id, paper);
      }
      if (ids ? found.size === ids.length : found.size > 0) {
        options.total = data.meta?.count ?? data.meta?.total;
        options.provider = source;
        options.more = (options.page || 1) * 40 < options.total;
        break;
      }
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  if (!responded)
    throw Error(
      "The research indexes are unavailable. Try again shortly or open a reading guide.",
    );
  return [...found.values()];
}
function tex(t) {
  return clean(t).replace(
    /[\\{}$%&#_~^]/g,
    (c) =>
      ({
        "\\": "\\textbackslash{}",
        "~": "\\textasciitilde{}",
        "^": "\\textasciicircum{}",
      })[c] || "\\" + c,
  );
}
export function bibtex(papers) {
  return papers
    .map((p) =>
      [
        "@misc{" +
          (isWork(p.id) ? "openalex" : "arxiv") +
          p.id.replace(/[^a-z0-9]/gi, "") +
          ",",
        "  title = {{" + tex(p.title) + "}},",
        p.authors.length
          ? "  author = {" + p.authors.map(tex).join(" and ") + "},"
          : "",
        p.year ? "  year = {" + p.year + "}," : "",
        isWork(p.id)
          ? p.venue
            ? "  howpublished = {" + tex(p.venue) + "},"
            : ""
          : "  archivePrefix = {arXiv},",
        isWork(p.id)
          ? p.doi
            ? "  doi = {" +
              tex(p.doi.replace(/^https:\/\/doi\.org\//, "")) +
              "},"
            : ""
          : "  eprint = {" + p.id + "},",
        "  url = {" + paperLink(p) + "}",
        "}",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

export function passage(abstract, query) {
  const keys = terms(query);
  const lines = abstract.split(/(?<=[.!?])\s+/);
  let best = "",
    score = 0;
  for (const line of lines) {
    const tokens = new Set(line.toLowerCase().match(/[a-z0-9]+/g) || []);
    const coverage = keys.filter((t) => tokens.has(t)).length;
    if (coverage > score) {
      score = coverage;
      best = line;
    }
  }
  return best;
}

export const isWork = (id) => /^W\d+$/.test(id);
export function paperLink(p) {
  if (!isWork(p.id)) return "https://arxiv.org/abs/" + p.id;
  return /^https:\/\/doi\.org\//i.test(p.doi)
    ? p.doi
    : "https://openalex.org/" + p.id;
}
export async function scholar(
  query,
  signal,
  { page = 1, year, cites, ids, order } = {},
) {
  const url = new URL("https://api.openalex.org/works");
  const filters = [];
  if (ids) filters.push("openalex:" + ids.join("|"));
  else if (isWork(cites)) filters.push("cites:" + cites);
  else url.searchParams.set("search", query);
  if (year) filters.push("from_publication_date:" + year + "-01-01");
  if (filters.length) url.searchParams.set("filter", filters.join(","));
  if (order) url.searchParams.set("sort", order);
  url.searchParams.set("per_page", ids ? 40 : 20);
  url.searchParams.set("page", page);
  url.searchParams.set(
    "select",
    "id,title,doi,cited_by_count,publication_year,primary_location,open_access,authorships,abstract_inverted_index",
  );
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok)
    throw Error(
      "OpenAlex returned " + res.status + ". Try again later or choose arXiv.",
    );
  const d = await res.json();
  const papers = [];
  for (const work of d.results) {
    const id = work.id?.split("/").pop();
    if (!isWork(id) || !work.title) continue;
    const tokens = [];
    for (const [word, positions] of Object.entries(
      work.abstract_inverted_index || {},
    ))
      for (const n of positions) if (n >= 0 && n < 10000) tokens[n] = word;
    const oa = work.open_access?.oa_url;
    papers.push({
      id,
      title: clean(work.title),
      year: work.publication_year || "",
      source: "OpenAlex",
      venue: work.primary_location?.source?.display_name || "",
      doi: work.doi || "",
      url: /^https:\/\//.test(oa) ? oa : null,
      authors: (work.authorships || [])
        .map((x) => x.author?.display_name)
        .filter(Boolean),
      abstract: clean(tokens.join(" ")),
      citations: work.cited_by_count,
    });
  }
  return {
    papers,
    total: d.meta.count,
    more: page * 20 < d.meta.count && page < 500,
  };
}
