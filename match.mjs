const normalize = (s) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const doiOf = (s) => {
  let id =
    s.match(/\b10\.\d{4,9}\/[^\s"<>?#]+/i)?.[0]?.replace(/[.,;:]+$/, "") || "";
  while (id.endsWith(")") && id.split(")").length > id.split("(").length)
    id = id.slice(0, -1);
  return id.toLowerCase();
};
function reference(input) {
  const doi = doiOf(input);
  const rest = input
    .replace(
      /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)?10\.\d{4,9}\/[^\s]+/gi,
      "",
    )
    .trim();
  return { doi, rest, words: normalize(rest) };
}
export function assess(input, paper) {
  const { doi, rest, words } = reference(input);
  const title = normalize(paper.title);
  const exact = title && (" " + words + " ").includes(" " + title + " ");
  const same = !!doi && doi === doiOf(paper.doi || "");
  const tokens = [...new Set(title.split(" ").filter((t) => t.length > 1))];
  const coverage =
    tokens.filter((t) => words.split(" ").includes(t)).length /
    Math.max(1, tokens.length);
  const year = rest.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const warnings = [];
  if (doi && !same) warnings.push("DOI differs or is missing");
  if (
    year &&
    paper.year &&
    year !== String(paper.year) &&
    !title.includes(year)
  )
    warnings.push("Year differs");
  if (same && words && !exact)
    warnings.push("Check the supplied text against this title");
  if (exact && words.indexOf(title) > 0 && paper.family) {
    const before = words.slice(0, words.indexOf(title));
    if (/\p{L}/u.test(before) && !before.includes(normalize(paper.family)))
      warnings.push("Check the lead author");
  }
  const strong = same || (exact && (tokens.length >= 4 || title.length >= 28));
  const rank = same ? 3 : exact ? 2 : coverage;
  const level =
    strong && !warnings.length
      ? "found"
      : same || exact || (coverage >= 0.65 && tokens.length >= 3)
        ? "check"
        : "none";
  return { paper, level, rank, warnings };
}
export async function lookup(input, source, signal) {
  const { doi, rest } = reference(input);
  const cross = source === "Crossref";
  const key = encodeURIComponent(doi);
  const query = encodeURIComponent(rest);
  const url = cross
    ? "https://api.crossref.org/works" +
      (doi ? "/" + key : "?rows=5&query.bibliographic=" + query)
    : "https://api.semanticscholar.org/graph/v1/paper/" +
      (doi ? "DOI:" + key + "?" : "search/match?query=" + query + "&") +
      "fields=title,year,authors,externalIds";
  const res = await fetch(url, {
    signal,
    referrerPolicy: "no-referrer",
    credentials: "omit",
    cache: "no-store",
  });
  if (res.status === 404) return [];
  if (!res.ok) throw Error(res.status === 429 ? "Rate limited" : "Unavailable");
  const data = await res.json();
  const list = cross
    ? doi
      ? [data.message]
      : data.message.items
    : doi
      ? [data]
      : data.data;
  return list
    .map((x) =>
      cross
        ? {
            title: x.title?.[0] || "",
            abstract: x.abstract || "",
            doi: x.DOI,
            year: x.published?.["date-parts"]?.[0]?.[0],
            family: x.author?.[0]?.family,
            authors: (x.author || [])
              .slice(0, 4)
              .map(
                (a) => a.name || [a.given, a.family].filter(Boolean).join(" "),
              ),
            venue: x["container-title"]?.[0],
          }
        : {
            title: x.title || "",
            doi: x.externalIds?.DOI,
            year: x.year,
            family: x.authors?.[0]?.name?.split(" ").at(-1),
            authors: (x.authors || []).slice(0, 4).map((a) => a.name),
            id: x.paperId,
          },
    )
    .filter((x) => x.title || x.doi)
    .map((x) => assess(input, x))
    .sort((a, b) => b.rank - a.rank);
}
