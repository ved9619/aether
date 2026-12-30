import assert from "node:assert/strict";
import { retrieve, markdown } from "../static/evidence.mjs";
import { create, insert } from "../static/store.mjs";
import { scholar, bibtex, findPapers } from "../static/library.mjs";
const project = create("Sensor study");
const first = {
  id: "file",
  title: "Test PDF",
  file: true,
  pages: [
    "A study of weather.",
    "The calibration temperature was 37 degrees Celsius.",
    "Results show minimal drift.",
  ],
};
assert.ok(insert(project, first));
assert.ok(!insert(project, first));
const q = "What was the calibration temperature?";
const hits = retrieve(project.sources, q);
assert.equal(hits[0].page, 2);
assert.ok(first.pages[1].includes(hits[0].text));
project.sources[0].excluded = true;
assert.equal(retrieve(project.sources, q).length, 0);
project.sources[0].excluded = false;
insert(project, {
  id: "W123",
  title: "Example reference",
  abstract: "The calibration temperature varied across the three sites.",
  year: "2024",
  doi: "https://doi.org/10.1234/example",
  authors: ["Smith"],
});
assert.equal(retrieve(project.sources, q).length, 2);
assert.equal(retrieve(project.sources, "Compare the main findings")[0].page, 3);
assert.equal(retrieve(project.sources, "nonexistentphrase").length, 0);
project.history.push({ question: q, hits });
assert.match(markdown(project), /Test PDF · p. 2/);
const bib = bibtex([project.sources[1]]);
assert.match(bib, /10\.1234\/example/);
assert.ok(!bib.includes("arXiv"));
let url;
global.fetch = async (input) => {
  url = input;
  return {
    ok: true,
    json: async () => ({
      results: [
        {
          id: "https://openalex.org/W555",
          title: "Test",
          publication_year: 2024,
        },
      ],
      meta: { count: 321 },
    }),
  };
};
const r = await scholar("urban heat", new AbortController().signal, {
  page: 2,
  year: 2020,
});
assert.equal(r.more, true);
assert.equal(url.searchParams.get("page"), "2");
assert.equal(
  url.searchParams.get("filter"),
  "from_publication_date:2020-01-01",
);
await scholar("", new AbortController().signal, { cites: "W555" });
assert.equal(url.searchParams.get("filter"), "cites:W555");
await findPapers("urban heat", null, new AbortController().signal, () => {}, {
  provider: "OpenAlex",
  page: 3,
});
assert.equal(url.searchParams.get("page"), "3");
console.log(
  "Workspace retrieval, source boundaries, references, pagination and citation browsing passed",
);

const sample = [
  {
    id: "x",
    file: true,
    title: "Field test",
    pages: [
      "Introduction to agriculture.",
      "Limitations: One season only.",
      "Methods: Sampling plots.",
      "Results: Yield rose.",
    ],
  },
];
for (const [query, page] of [
  ["What limitations are reported?", 2],
  ["Compare methods", 3],
  ["Compare the main findings", 4],
]) {
  assert.equal(retrieve(sample, query)[0].page, page);
}
assert.equal(retrieve(sample, "quasars").length, 0);
