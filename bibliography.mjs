import { locations, readOpenPaper, ncbiRecord } from "./fulltext.mjs";
import { doiOf, lookup, assess } from "./match.mjs";
const clean = (t) =>
  String(t || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const identifier =
  /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)?10\.\d{4,9}\/[-._;()/:a-z0-9]+|(?:arxiv:\s*|https?:\/\/arxiv\.org\/(?:abs|pdf)\/)\d{4}\.\d{4,5}(?:v\d+)?/gi;
function paperId(t) {
  const arxiv = t.match(
    /(?:arxiv:\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5})/i,
  );
  return doiOf(t) || (arxiv ? "10.48550/arxiv." + arxiv[1] : "");
}
export function parseEssay(text) {
  const parts = text
    .replace(/\r/g, "")
    .split(
      /^[ \t]*(?:#+\s*)?(?:references(?: cited)?|bibliography|works cited|reference list|footnotes|sources and notes)[ \t]*:?[ \t]*$/im,
    );
  const entries = [];
  const bibliography = (parts[1] || "").split(
    /(?:^|\n|↩[︎️]?)\s*(?:#+\s*)?(?:\[\d+\]\s*)?graduate attributes(?:\s+directly developed|\s*(?=\n|$))/i,
  )[0];
  const notes = bibliography.includes("↩");
  const lines = bibliography
    .split(notes ? /↩[︎️]?/ : /\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const marker = /^(?:\[(\d+)\]|(\d{1,4})[.)](?!\d))\s*/;
  const numbered = lines.some((x) => marker.test(x));
  for (const line of lines) {
    if (
      /^(?:appendix|acknowledg[e]?ments?|supplementary material)\b/i.test(line)
    )
      break;
    const m = line.match(marker);
    if (
      notes ||
      m ||
      (!numbered &&
        (!entries.length ||
          /^[\p{Lu}][^\n]{0,200}?\b(?:19|20)\d\d\b/u.test(line) ||
          (paperId(line) && paperId(entries.at(-1).text))))
    ) {
      entries.push({
        number: m ? Number(m[1] || m[2]) : entries.length + 1,
        text: line.slice(m?.[0].length || 0),
      });
    } else if (entries.length) entries.at(-1).text += " " + line;
  }
  for (const e of entries) {
    e.text = e.text.replace(/\s+/g, " ").trim();
    e.doi = paperId(e.text);
    e.pmcid = e.text.match(/\bPMC\d{4,}\b/i)?.[0].toUpperCase();
    const url = e.text.match(/https?:\/\/[^\s<>]+/i)?.[0];
    if (url && !e.doi && !e.pmcid && (notes || e.text.trim() === url))
      e.web = url;
    if (!e.doi && !e.pmcid && !e.web && notes) {
      const citation = e.text.match(/^(.{1,120}?\(\d{4}\)\.\s+[^.]{6,200}\.)/);
      if (citation) e.lookup = citation[1];
    }
    e.query =
      e.doi ||
      e.pmcid ||
      e.web ||
      e.lookup ||
      e.text
        .replace(/https?:\/\/\S+/g, "")
        .trim()
        .slice(0, 450);
    if (entries.filter((r) => r.number === e.number).length > 1)
      e.error = "Duplicate reference number";
  }
  let next =
    Math.max(
      0,
      ...entries.map((e) => e.number),
      ...Array.from(parts[0].matchAll(/\[(\d+)\]/g), (m) => Number(m[1])),
    ) + 1;
  // Plain-text clipboard copies can turn superscripts into word1.
  // Require an ordered series tied to existing entries, never a lone digit.
  const suffix = /\b([a-z]{4,})([1-9]\d{0,2})(?=[.!?](?:\s|$))/g;
  const mapped = [...parts[0].matchAll(suffix)].filter(m =>
    entries.some(e => e.number === Number(m[2]) && !e.error));
  const distinct = [...new Set(mapped.map(m => Number(m[2])))];
  const recover = distinct.length >= 2 && distinct.every((n, i) => n === i + 1) &&
    mapped.every((m, i) => !i || Number(m[2]) >= Number(mapped[i-1][2]));
  const recovered = recover ? mapped.length : 0;
  const normalized = parts[0]
    .replace(suffix, (token, word, n) =>
      recover && distinct.includes(Number(n)) ? word + " [" + n + "]" : token)
    .replace(/\[\^(\d+)\]/g, "[$1]")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m, i, t) => {
      const n = Number([...m].map((x) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(x)).join(""));
      return /[.!?,”’"]/.test(t[i - 1] || "") &&
        entries.some((e) => e.number === n)
        ? " [" + n + "]"
        : m;
    });
  const body = normalized.replace(identifier, (token) => {
    const doi = paperId(token);
    let e = entries.find((x) => x.doi === doi);
    if (!e) {
      e = { number: next++, doi, text: doi, query: doi };
      entries.push(e);
    }
    return (
      " [" +
      e.number +
      "]" +
      (token.endsWith(")") ? ")" : "") +
      (token.endsWith(".") ? "." : "")
    );
  });
  return { entries, body, recovered };
}
async function request(url, signal) {
  const r = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (r.status === 404) return null;
  if (!r.ok) throw Error("Index unavailable");
  return r.json();
}
async function openAlex(doi, signal) {
  const x = await request(
    "https://api.openalex.org/works/https://doi.org/" +
      encodeURI(doi) +
      "?select=id,title,publication_year,doi,is_retracted,authorships,abstract_inverted_index,ids,locations,best_oa_location",
    signal,
  );
  if (!x || doiOf(x.doi || "") !== doi) return null;
  const words = [];
  for (const [word, positions] of Object.entries(
    x.abstract_inverted_index || {},
  ))
    for (const n of positions) if (n >= 0 && n < 10000) words[n] = word;
  const authors = (x.authorships || [])
    .map((a) => a.author?.display_name)
    .filter(Boolean);
  return {
    title: clean(x.title),
    doi,
    authors,
    family: authors[0]?.split(" ").at(-1),
    year: x.publication_year,
    abstract: clean(words.join(" ")),
    retracted: x.is_retracted,
    provider: "OpenAlex",
    links: locations(x),
  };
}
async function arxivRecord(doi, signal) {
  const record = (
    await request("https://api.datacite.org/dois/" + encodeURI(doi), signal)
  )?.data?.attributes;
  if (!record || doiOf(record.doi || "") !== doi || !record.titles?.[0]?.title)
    return;
  if (
    record.relatedIdentifiers?.some((r) => r.relationType === "IsObsoletedBy")
  )
    return;
  const authors = (record.creators || []).map((a) => a.name).filter(Boolean);
  return {
    doi,
    title: clean(record.titles[0].title),
    authors,
    family:
      record.creators?.[0]?.familyName ||
      authors[0]?.split(",")[0].split(" ").at(-1),
    year: record.publicationYear,
    provider: "DataCite",
    abstract: clean(
      record.descriptions?.find((d) => d.descriptionType === "Abstract")
        ?.description || "",
    ),
  };
}
export async function resolveEntry(entry, signal, full = false) {
  const base = {
    number: entry.number,
    title: entry.text,
    authors: [],
    pages: [],
    id: entry.doi,
    auto: true,
  };
  const fail = (issue) => ({ ...base, issue });
  if (entry.error || !entry.query)
    return fail(entry.error || "Missing citation details");
  try {
    if (entry.web) return fail("Web source · paste a passage to check it");
    if (entry.pmcid && !entry.doi) {
      const paper = await ncbiRecord(entry.pmcid, signal, full);
      if (!paper) return fail("PMC record unavailable");
      if (
        !entry.text
          .toLowerCase()
          .includes(paper.title.toLowerCase().replace(/[.!?]$/, "")) &&
        entry.text.replace(/https?:\/\/\S+|PMC\d+/gi, "").trim().length > 20
      )
        return fail("Check the supplied title against the PMC record");
      return { ...base, ...paper };
    }
    let doi = entry.doi,
      paper;
    if (!doi && entry.lookup) {
      try {
        const guides = await request("./guides.json", signal);
        const matches = Object.values(guides).filter(
          (g) =>
            g.title.length >= 12 &&
            entry.lookup.toLowerCase().includes(g.title.toLowerCase()) &&
            entry.lookup.includes(String(g.year)) &&
            entry.lookup
              .toLowerCase()
              .includes(g.authors[0].split(",")[0].toLowerCase()),
        );
        if (matches.length === 1) doi = "10.48550/arxiv." + matches[0].id;
      } catch {
        if (signal.aborted) throw Error();
      }
    }
    if (!doi) {
      const candidates = (await lookup(entry.query, "Crossref", signal)).filter(
        (m) =>
          m.level === "found" ||
          (m.rank === 2 &&
            !m.warnings.length &&
            m.paper.family &&
            m.paper.year &&
            entry.query.includes(String(m.paper.year)) &&
            entry.query.toLowerCase().includes(m.paper.family.toLowerCase())),
      );
      if (!candidates.length) return fail("No confident title match");
      if (new Set(candidates.map((m) => m.paper.doi)).size > 1)
        return fail("Multiple editions matched");
      paper = candidates[0].paper;
      doi = doiOf(paper.doi || "");
    }
    if (!doi) return fail("No DOI found");
    base.id = doi;
    // Bound remote index waits so arXiv can still use its direct PDF.
    const indexSignal = full && doi.startsWith("10.48550/arxiv.")
      ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
      : signal;
    let indexed,
      offline = false;
    try {
      indexed = await openAlex(doi, indexSignal);
    } catch {
      if (signal.aborted) throw Error();
    }
    if (indexed?.retracted) return fail("Retracted paper excluded");
    if (!indexed?.abstract && !paper) {
      try {
        paper = doi.startsWith("10.48550/arxiv.")
          ? await arxivRecord(doi, indexSignal)
          : (await lookup(doi, "Crossref", signal)).find(
              (m) => m.level === "found",
            )?.paper;
      } catch {
        offline = true;
      }
    }
    let p = indexed?.abstract ? indexed : paper || indexed;
    if ((!p?.abstract || (full && !indexed?.links?.pmcid && !indexed?.links?.pdfs?.length)) && !doi.startsWith("10.48550/")) {
      try {
        const u = new URL(
          "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
        );
        u.searchParams.set("query", 'DOI:"' + doi + '"');
        u.searchParams.set("format", "json");
        u.searchParams.set("resultType", "core");
        const d = await request(u, AbortSignal.any([signal, AbortSignal.timeout(4500)]));
        const record = d?.resultList?.result?.find(
          (r) => doiOf(r.doi || "") === doi && (r.abstractText || (full && r.pmcid)),
        );
        if (record) {
          if (
            record.pubTypeList?.pubType?.some((t) =>
              /retracted publication/i.test(t),
            )
          )
            return fail("Retracted paper excluded");
          p = {
            ...p,
            title: p?.title || clean(record.title),
            year: p?.year || record.pubYear,
            authors:
              p?.authors ||
              record.authorList?.author?.map((a) => a.fullName) ||
              [],
            abstract: p?.abstract || record.abstractText,
            provider: p?.abstract ? p.provider : "Europe PMC",
            pmcid: record.pmcid,
          };
        }
      } catch {
        if (signal.aborted) throw Error();
      }
    }
    const arxiv = doi.match(/^10\.48550\/arxiv\.(\d{4}\.\d{4,5})$/i)?.[1];
    if (!p && full && arxiv && offline && !signal.aborted) {
      // Still require the title on the PDF first page in readOpenPaper.
      const guide = (await request("./guides.json", signal).catch(() => null))?.[arxiv];
      if (guide?.id === arxiv) {
        p = { ...guide, provider: "Local catalog", family: guide.authors[0].split(",")[0] };
      } else {
        const title = entry.text.replace(identifier, "")
          .match(/\((?:19|20)\d{2}\)\.?\s+(.+?)\.?\s*$/)?.[1];
        if (title?.length >= 20 && title.split(/\s+/).length >= 4)
          p = { title, authors: [], provider: "arXiv PDF" };
      }
      if (p) base.note = "Index unavailable. Check the citation details against the PDF.";
    }
    if (!p) return fail(offline ? "Index unavailable" : "Record unavailable");
    p = { ...p, title: clean(p.title) };
    if (entry.doi) {
      const extra = entry.text
        .replace(identifier, "")
        .replace(/[^\p{L}]/gu, "");
      if (extra.length > 12) {
        const citation = entry.text.replace(identifier, "");
        const check = t => assess(t + " " + doi, { ...p, doi }).warnings;
        let warnings = check(citation);
        // A possessive on an organization acronym can vary by citation style.
        if (warnings.length && /\b[A-Z]{2,}['’]s\b/.test(citation)) {
          const alternative = check(citation.replace(/\b([A-Z]{2,})['’]s\b/g, "$1"));
          if (!alternative.length) {
            warnings = [];
            base.note = "Minor title variation. Check the wording against the linked record.";
          }
        }
        if (!arxiv && warnings.length === 1 && warnings[0] === "Year differs") {
          const year = citation.match(/\b(?:19|20)\d{2}\b/)?.[0];
          try {
            const record = (await request("https://api.crossref.org/works/" +
              encodeURI(doi), signal))?.message;
            const print = record?.["published-print"]?.["date-parts"]?.[0]?.[0];
            if (record?.DOI?.toLowerCase() === doi && print && String(print) === year) {
              warnings = [];
              base.note = "Crossref confirms the print year " + year +
                ". The indexed publication year is " + p.year + ".";
            }
          } catch { /* Keep unconfirmed mismatches blocked. */ }
        }
        if (warnings.length) {
          if (!arxiv || warnings.some((w) => w !== "Year differs"))
            return fail("Citation details differ from DOI record");
          base.note = [base.note, "The arXiv record lists " + p.year +
            ". Check whether your citation uses a later publication year."].filter(Boolean).join(" ");
        }
      }
    }
    const abstract = clean(p.abstract);
    return {
      ...base,
      title: p.title || entry.text,
      authors: p.authors,
      year: p.year,
      provider: p.provider || "Crossref",
      pages: abstract ? [abstract] : [],
      links: { ...indexed?.links, pmcid: indexed?.links?.pmcid || p.pmcid },
      issue: abstract ? "" : "No accessible abstract",
    };
  } catch {
    return fail(signal.aborted ? "Lookup timed out" : "Index unavailable");
  }
}
export async function resolveList(entries, signal, progress, full = false) {
  const out = [];
  let cursor = 0,
    completed = 0;
  async function next() {
    while (!signal.aborted && cursor < entries.length) {
      const i = cursor++;
      const child = new AbortController(),
        cancel = () => child.abort();
      signal.addEventListener("abort", cancel, { once: true });
      let timer = setTimeout(cancel, 14000);
      try {
        const source = (out[i] = await resolveEntry(
          entries[i],
          child.signal,
          full,
        ));
        clearTimeout(timer);
        if (full && source.links && !child.signal.aborted) {
          timer = setTimeout(cancel, 40000);
          const paper = await readOpenPaper(source, source.links, child.signal);
          if (paper) Object.assign(source, paper, { issue: "" });
          else
            source.note = child.signal.aborted
              ? "Full text timed out"
              : "No readable open copy found";
        }
        delete source.links;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      }
      if (!signal.aborted) progress(++completed);
    }
  }
  await Promise.all([next(), next()]);
  return out;
}
