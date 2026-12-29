import assert from "node:assert/strict";
import { doiOf, assess } from "../workspace/match.mjs";
const p = {
  doi: "10.1234/Test(1)",
  title: "Examples of reproducible research methods",
  year: 2024,
  family: "Lee",
};
assert.equal(doiOf("(https://doi.org/10.1234/Test(1))."), "10.1234/test(1)");
for (const [text, expected] of [
  [p.doi, "found"],
  [p.title, "found"],
  ["Lee (2024). " + p.title, "found"],
  ["Fake title " + p.doi, "check"],
  ["Smith (2024). " + p.title, "check"],
  ["Lee (2014). " + p.title, "check"],
  [p.title + " 10.9999/unrelated", "check"],
  ["Completely unrelated record", "none"],
  ["Examples of reproducible research", "check"],
])
  assert.equal(assess(text, p).level, expected, text);
assert.equal(assess("Introduction", { title: "Introduction" }).level, "check");
console.log("Reference matching passed");
