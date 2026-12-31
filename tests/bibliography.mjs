import assert from "node:assert/strict";
import { parseEssay, resolveList } from "../workspace/bibliography.mjs";
const x = parseEssay(
  "Secret claim [7]. Another (Lee, 2020).\nReferences\n[7] 10.1234/xyz\n[9] Lee (2020). Real World Test Study.\nJournal.",
);
assert.deepEqual(
  x.entries.map((e) => e.number),
  [7, 9],
);
assert.ok(!x.body.includes("Journal"));
assert.equal(
  parseEssay("Example (https://doi.org/10.1234/test).").entries[0].doi,
  "10.1234/test",
);
assert.equal(parseEssay("Secret [1].").entries.length, 0);
assert.equal(
  parseEssay(
    "Example.\nWorks Cited\nLee, A. (2021). Title\nKim, A. (2019). Other",
  ).entries.length,
  2,
);
const urls = [];
global.fetch = async (url) => {
  urls.push(url);
  if (url.includes("crossref"))
    return Response.json({
      message: {
        items: [
          {
            DOI: "10.1234/lee",
            title: ["Real World Test Study"],
            author: [{ family: "Lee" }],
            published: { "date-parts": [[2020]] },
          },
        ],
      },
    });
  return Response.json({
    doi: url.split("doi.org/")[1].split("?")[0],
    title: "Real World Test Study",
    authorships: [{ author: { display_name: "A Lee" } }],
    publication_year: 2020,
    abstract_inverted_index: { test: [1], Example: [0] },
  });
};
const list = await resolveList(
  x.entries,
  new AbortController().signal,
  () => {},
);
assert.deepEqual(
  list.map((p) => p.pages[0]),
  ["Example test", "Example test"],
);
assert.ok(!urls.join("").includes("Secret"));
console.log("Bibliography extraction and lookup passed");

import { findClaim, verdict, indexSources } from "../workspace/claims.mjs";
const rows = indexSources(list);
const check = (text) => verdict(findClaim(text, rows, list));
assert.equal(check("Example test [7].").level, "match");
assert.equal(check("Example test [8].").level, "unavailable");
assert.equal(check("Example test.").level, "uncited");
list[0].issue = "No accessible abstract";
assert.equal(check("Example test [7].").level, "unavailable");
import { locations, matchesTitle } from "../workspace/fulltext.mjs";
const links = locations({
  ids: { pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/1817752" },
  locations: [
    { is_oa: true, pdf_url: "https://arxiv.org/pdf/1706.03762.pdf" },
    { is_oa: false, pdf_url: "https://arxiv.org/pdf/1000.00000" },
    { is_oa: true, pdf_url: "https://example.com/other.pdf" },
    { is_oa: true, pdf_url: "http://127.0.0.1/test.pdf" },
  ],
});
assert.deepEqual(links, {
  pmcid: "PMC1817752",
  pdfs: ["https://arxiv.org/pdf/1706.03762"],
});
assert.ok(
  matchesTitle("Attention Is All\nYou Need", "Attention Is All You Need"),
);
assert.ok(!matchesTitle("An unrelated article", "Attention Is All You Need"));

import { resolveEntry } from "../workspace/bibliography.mjs";
const doiId = "10.48550/arxiv.1234.56789";
global.fetch = async (url) =>
  url.includes("datacite.org")
    ? Response.json({
        data: {
          attributes: {
            doi: doiId,
            titles: [{ title: "Independent test title" }],
            publicationYear: 2024,
            creators: [{ name: "Smith, J." }],
            descriptions: [
              { descriptionType: "Abstract", description: "A test abstract." },
            ],
          },
        },
      })
    : new Response(null, { status: 404 });
const fallback = await resolveEntry(
  { number: 1, doi: doiId, text: doiId, query: doiId },
  new AbortController().signal,
);
assert.equal(fallback.provider, "DataCite");
assert.deepEqual(fallback.pages, ["A test abstract."]);
const wrong = doiId + "1";
assert.ok(
  (
    await resolveEntry(
      { number: 1, doi: wrong, text: wrong, query: wrong },
      new AbortController().signal,
    )
  ).issue,
);

const footnotes = parseEssay(
  "A result.¹ Another finding [^2]. CO² remains.\nFootnotes\n10.1234/article ↩ Smith, S. (2020). Independent article. https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/ ↩ Public page https://example.org ↩",
);
assert.deepEqual(
  footnotes.entries.map((e) => e.number),
  [1, 2, 3],
);
assert.equal(footnotes.entries[0].doi, "10.1234/article");
assert.equal(footnotes.entries[1].pmcid, "PMC1234567");
assert.equal(footnotes.entries[2].web, "https://example.org");
assert.match(footnotes.body, /result\. \[1\]/);
assert.match(footnotes.body, /finding \[2\]/);
assert.match(footnotes.body, /CO²/);

const lookup = async (title) => {
  const { entries } = parseEssay("An example [1].\nReferences\n[1] Lee et al. (2021). " + title + ". arXiv:2001.12345");
  return resolveEntry(entries[0], new AbortController().signal, true);
};
global.fetch = async (url) => {
  if (url !== "./guides.json") throw Error("Offline");
  return Response.json({"2001.12345": {
    id: "2001.12345", title: "Research on River Systems", year: 2020, authors: ["Lee, Jane"],
  }});
};
const recovered = await lookup("Research on River Systems");
assert.ok(recovered.links);
assert.match(recovered.note, /2020/);
assert.equal((await lookup("Unrelated Work on Trees")).links, undefined);

const pasted = parseEssay("We observed differences1. Another result followed2.\nReferences\nFirst work ↩ Second work ↩ Graduate Attributes Directly developed Critical Thinker");
assert.equal(pasted.recovered, 2);
assert.equal(pasted.entries.length, 2);
assert.equal(pasted.body.trim(), "We observed differences [1]. Another result followed [2].");
assert.equal(parseEssay("A model1.\nReferences\nFirst work ↩").recovered, 0);
assert.equal(parseEssay("Example2. Earlier1.\nReferences\nFirst ↩ Second ↩").recovered, 0);

assert.deepEqual(locations({
  best_oa_location: {is_oa:true, landing_page_url:"https://arxiv.org/abs/2401.12345v2"},
  locations: [
    {is_oa:true, pdf_url:"https://arxiv.org/pdf/2401.12345v2.pdf"},
    {is_oa:true, landing_page_url:"https://zenodo.org/records/22/files/article.pdf"},
    {is_oa:true, landing_page_url:"https://zenodo.org/records/22"},
    {is_oa:true, pdf_url:"https://user@zenodo.org/article.pdf"},
    {is_oa:true, pdf_url:"https://arxiv.org.example.org/a.pdf"},
  ],
}).pdfs, ["https://arxiv.org/pdf/2401.12345v2","https://zenodo.org/records/22/files/article.pdf"]);
