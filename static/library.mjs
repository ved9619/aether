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
export async function findPapers(query, ids, signal, notify) {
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
  const found = new Map();
  let responded = false;
  const providers = [
    ["DataCite", dc, "data"],
    ["OpenAlex", oa, "results"],
  ];
  // DOI lookups work best on DataCite. OpenAlex supports relevance search.
  if (!ids) providers.reverse();
  for (const [source, url, key] of providers) {
    notify("Searching arXiv via " + source + "…");
    try {
      const res = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(11000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      });
      if (!res.ok) continue;
      const records = (await res.json())[key];
      if (!Array.isArray(records)) continue;
      responded = true;
      for (const record of records) {
        const paper = parse(record, source);
        if (paper && (!ids || ids.includes(paper.id)) && !found.has(paper.id))
          found.set(paper.id, paper);
      }
      if (ids ? found.size === ids.length : found.size > 0) break;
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
        "@misc{arxiv" + p.id.replace(/[^a-z0-9]/gi, "") + ",",
        "  title = {{" + tex(p.title) + "}},",
        p.authors.length
          ? "  author = {" + p.authors.map(tex).join(" and ") + "},"
          : "",
        p.year ? "  year = {" + p.year + "}," : "",
        "  archivePrefix = {arXiv},",
        "  eprint = {" + p.id + "},",
        "  url = {https://arxiv.org/abs/" + p.id + "}",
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
