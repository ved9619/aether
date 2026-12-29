import assert from "node:assert/strict";
import {
  findClaim,
  splitEssay,
  indexSources,
  verdict,
} from "../workspace/claims.mjs";
const sources = [
  {
    authors: ["J. Lee"],
    year: 2022,
    pages: ["Introduction.", "The filter reduced noise by 20%."],
  },
  { pages: ["The filter reduced noise by 80%."] },
];
const rows = indexSources(sources);
function check(raw, level) {
  const c = findClaim(raw, rows, sources);
  if (c.hits.length) c.hits[0].support = 0.99;
  assert.equal(verdict(c).level, level, raw);
  return c;
}
assert.equal(
  check("The filter reduced noise by 20% [1].", "match").hits[0].page,
  2,
);
check("The filter reduced noise by 80% [1].", "review");
check("The filter did not reduce noise by 20% (Lee, 2022).", "review");
check("The filter reduced noise by 80% [3].", "missing");
check("The filter reduced noise by 80% [1, 2].", "review");
check("Sailing involves water.", "missing");
assert.equal(
  splitEssay("First claim. Next sentence.\nReferences\nLee (2022)").length,
  2,
);
console.log(
  "Claim boundaries, citation scope, numeric and negation checks passed",
);

assert.deepEqual(splitEssay("First claim. [2] Next sentence."), [
  "First claim [2].",
  "Next sentence.",
]);
