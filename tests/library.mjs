import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, valid, terms, bibtex, passage } from "../static/library.mjs";
const catalog = JSON.parse(readFileSync("static/guides.json"));
for (const p of Object.values(catalog)) {
  assert.ok(valid(p.id) && p.year && p.title && p.authors.length);
  assert.ok(bibtex([p]).includes("abs/" + p.id));
}
for (const bad of ["x", "../", "2301.00001#x", "javascript:1", "foo/1234"])
  assert.equal(valid(bad), false);
assert.deepEqual(terms("How do graph neural networks work?"), [
  "graph",
  "neural",
  "networks",
  "work",
]);
assert.equal(
  passage("Cells are found here. Solar cells work.", "solar cells"),
  "Solar cells work.",
);
const sample = parse(
  {
    id: "10.48550/arxiv.2401.12345",
    attributes: {
      titles: [{ title: "A & B" }],
      creators: [{ name: "Z, S" }],
      publicationYear: 2024,
    },
  },
  "DataCite",
);
assert.equal(sample.id, "2401.12345");
assert.ok(bibtex([{ ...sample, note: "PRIVATE" }]).includes("A \\& B"));
assert.ok(!bibtex([{ ...sample, note: "PRIVATE" }]).includes("PRIVATE"));
assert.equal(parse({ id: "10.00000/arxiv.2401.12345" }, "DataCite"), undefined);
const open = parse(
  {
    primary_location: {
      source: { id: "https://openalex.org/S4306400194" },
      landing_page_url: "https://arxiv.org/abs/2401.12345",
    },
    title: "Sample",
    abstract_inverted_index: { example: [1], A: [0] },
  },
  "OpenAlex",
);
assert.equal(open.abstract, "A example");
console.log("Library, citations, excerpts and arXiv record checks passed");
