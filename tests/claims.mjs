import assert from "node:assert/strict";
import {
  rerank,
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
check("The filter reduced noise by 80% [3].", "unavailable");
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

const citations = [
  {
    auto: true,
    number: 1,
    authors: ["A. Lee"],
    year: 2023,
    pages: [
      "Experiments on three image classification tasks show our model outperforms the baseline.",
      "3.1 Architecture Encoder: The encoder has N = 6 identical layers. Each layer has two parts.",
    ],
  },
];
const indexed = indexSources(citations);
function assess(raw) {
  const claim = findClaim(raw, indexed, citations);
  return verdict(claim);
}
const mismatch = assess("The encoder has 12 identical layers [1].");
assert.equal(mismatch.level, "contradicted");
assert.match(mismatch.reason, /12 identical layers.*6 identical layers/);
assert.equal(assess("Each layer has two parts [1].").level, "match");
assert.equal(
  assess("We tested the model on three image classification tasks (Lee, 2023).")
    .level,
  "match",
);
assert.equal(
  assess("We tested the model on four image classification tasks [1].").level,
  "review",
);
assert.equal(
  assess("The decoder has 12 identical layers [1].").level,
  "review",
);
assert.equal(
  assess("The encoder has about 12 identical layers [1].").level,
  "review",
);
assert.equal(assess("The encoder has 12 identical layers.").level, "uncited");

const synthetic = [
  {
    pages: [
      "Regular attendance was associated with improved exam performance.",
      "The wetland survey recorded 48 species.",
      "The library served 120 visitors.",
    ],
  },
];
function evaluateSentence(sentence) {
  const c = findClaim(sentence, indexSources(synthetic), synthetic);
  if (c.hits.length) c.hits[0].support = 0.99;
  return verdict(c).level;
}
assert.equal(
  evaluateSentence("Regular attendance caused improved exam performance [1]."),
  "review",
);
assert.equal(
  evaluateSentence("The wetland survey recorded 84 species [1]."),
  "contradicted",
);
assert.equal(
  evaluateSentence("The library always served 120 visitors [1]."),
  "review",
);
const alternative = {
  clean: "Harvests increased after irrigation.",
  hits: [
    { text: "Irrigation costs and harvests.", support: 0.12, coverage: 0.8 },
    { text: "Harvests rose after irrigation.", support: 0.99, coverage: 0.7 },
  ],
};
rerank(alternative);
assert.equal(alternative.hits[0].support, 0.99);
assert.equal(verdict(alternative).level, "match");

// The semantic shortlist must respect mapped citations and missing sources.
const scoped = findClaim("Harvest yields grew [1].", rows, sources, true);
assert.ok(scoped.candidates.length);
assert.ok(scoped.candidates.every((h) => h.source === 0));
assert.equal(
  findClaim("Harvest yields grew [9].", rows, sources, true).candidates,
  undefined,
);
const semanticHit = {
  text: "Participants recorded benefits following rehabilitation.",
  common: 3,
  coverage: 0.38,
  similarity: 0.81,
  support: 0.98,
};
const semanticClaim = {
  clean: "Participants saw benefits after rehabilitation.",
  hits: [semanticHit],
};
assert.equal(verdict(semanticClaim).level, "match");
assert.equal(
  verdict({ ...semanticClaim, hits: [{ ...semanticHit, support: 0.3 }] }).level,
  "review",
);
assert.equal(
  verdict({
    ...semanticClaim,
    clean: "Participants did not see benefits after rehabilitation.",
  }).level,
  "review",
);
assert.equal(
  verdict({
    ...semanticClaim,
    clean: "Participants in more densely populated areas saw benefits.",
  }).level,
  "review",
);

const paired = {
  clean: "The survey covered 40 students and 20 teachers.",
  hits: [
    {
      text: "The survey covered 20 students and 40 teachers.",
      coverage: 1,
      support: 0.999,
      similarity: 0.99,
      deep: true,
    },
  ],
};
assert.equal(verdict(paired).level, "review");
assert.equal(
  verdict({
    ...paired,
    clean: "The survey covered 20 students and 40 teachers.",
  }).level,
  "match",
);

// A zero-point scale label isn't a denial of the measurement.
const scaleClaim = {
  clean: "A rating of 10 indicated the worst pain.",
  hits: [{
    text: "The scale measured pain (0 = no pain; 10 = the worst pain).",
    deep: true, support: 0.99, similarity: 0.81, common: 4, coverage: 0.7,
    contradiction: 0.001,
  }],
};
assert.equal(verdict(scaleClaim).level, "match");
scaleClaim.hits[0].text = "A rating of 10 did not indicate the worst pain.";
assert.notEqual(verdict(scaleClaim).level, "match");

const stats = {
  clean: "The standard deviation of scores was 2.49.",
  hits: [{ ...scaleClaim.hits[0], text: "The mean score was 2.49 (SD 1.18)." }],
};
assert.equal(verdict(stats).level, "review");
stats.clean = "The standard deviation of scores was 1.18.";
assert.equal(verdict(stats).level, "match");

const comparison = {
  clean: "Group A was more active than Group B.",
  hits: [{ ...scaleClaim.hits[0], text: "Group B was less active than Group A." }],
};
assert.equal(verdict(comparison).level, "match");
comparison.clean = "Group B was more active than Group A.";
assert.equal(verdict(comparison).level, "review");
const survey = {
  clean: "The model adjusted for participation in sports.",
  hits: [{ ...scaleClaim.hits[0], text: "We adjusted for sports participation (no or yes)." }],
};
assert.equal(verdict(survey).level, "match");
survey.clean = "We observed an inverse correlation between training and speed.";
survey.hits[0].text = "Training and speed showed a positive correlation.";
assert.equal(verdict(survey).level, "review");

const dual = {
  clean: "The lens has positive spherical aberration.",
  hits: [{
    ...scaleClaim.hits[0], text: "The lens has negative spherical aberration.",
    secondSupport: 0.93, secondContradiction: 0.01,
  }],
};
assert.equal(verdict(dual).level, "review");
dual.clean = "The model improved fit.";
dual.hits[0].text = "The model produced worse fit.";
assert.equal(verdict(dual).level, "review");
dual.hits[0].text = "The model fit improved.";
dual.hits[0].secondSupport = 0.21;
assert.equal(verdict(dual).level, "review");
dual.hits[0].secondSupport = 0.94;
assert.equal(verdict(dual).level, "match");

// An apparent contradiction about another outcome must be reviewed by
// the second classifier before it can be set aside.
dual.hits.push({
  text: "The outcome did not improve.", common: 1, similarity: 0.76,
  coverage: 0.5, contradiction: 0.9,
});
assert.equal(verdict(dual).level, "review");
dual.hits[1].secondContradiction = 0.01;
assert.equal(verdict(dual).level, "match");
dual.hits[1].secondContradiction = 0.91;
assert.equal(verdict(dual).level, "review");
const reversal = {
  clean: "Digital payments reduced revenue.",
  hits: [{ ...dual.hits[0], text: "Digital payments enhanced revenue." }],
};
assert.equal(verdict(reversal).level, "review");

assert.deepEqual(splitEssay("An Introduction to Research\n\nEvidence matters [1]."), ["Evidence matters [1]."]);
assert.equal(splitEssay("An Introduction [1].\n\nEvidence matters.").length, 2);
const countCheck = {
  clean: "The original instrument contained twelve identical filters.",
  hits: [{ text: "The instrument contains a stack of N = 6 identical filters." }],
};
assert.equal(verdict(countCheck).level, "conflict");
countCheck.hits[0].text = "The network contains a stack of N = 6 identical filters.";
assert.equal(verdict(countCheck).level, "review");

const { expandCounts } = await import("../workspace/claims.mjs");
assert.equal(expandCounts("340M parameters"), "340 million parameters");
assert.equal(expandCounts("5M solution"), "5M solution");
const sizeClaim = {
  clean: "The study included 5 billion records.",
  hits: [{...scaleClaim.hits[0], text: "The study included 5M records."}],
};
assert.equal(verdict(sizeClaim).level, "review");
sizeClaim.clean = "The study included 5 million records.";
assert.equal(verdict(sizeClaim).level, "match");
const citedWork = [{number: 1, year: 2020, authors: ["Lee, J."], auto: true,
  pages: ["The design improves stability."]}];
const attributed = findClaim("The design introduced by Lee et al. (2020) improves stability [1].",
  indexSources(citedWork), citedWork);
assert.equal(attributed.clean, "The design improves stability.");
const wrongAuthor = findClaim("The design introduced by Doe et al. (2020) improves stability [1].",
  indexSources(citedWork), citedWork);
assert.equal(verdict(wrongAuthor).level, "unavailable");
stats.clean = "The average score was 1.18 with a standard deviation of 2.49.";
assert.equal(verdict(stats).level, "review");
stats.clean = "The average score was 2.49 with a standard deviation of 1.18.";
assert.equal(verdict(stats).level, "match");

const groupsCheck = {
  clean: "The survey excludes part-time workers.",
  hits: [{...scaleClaim.hits[0], text: "The survey includes part-time workers."}],
};
assert.equal(verdict(groupsCheck).level, "review");
groupsCheck.clean = "Deviations were at most 3 units.";
groupsCheck.hits[0].text = "Deviations were not greater than 3 units.";
assert.equal(verdict(groupsCheck).level, "match");
groupsCheck.clean = "Deviations were greater than 3 units.";
assert.notEqual(verdict(groupsCheck).level, "match");
const timeLimit = {
  clean: "The team used 2012 despite having newer records.",
  hits: [{...scaleClaim.hits[0], text: "2012 was the latest year with usable records."}],
};
assert.equal(verdict(timeLimit).level, "review");
timeLimit.clean = "The latest available year was 2012.";
assert.equal(verdict(timeLimit).level, "match");
const eligibility = {
  clean: "Applicants must have both a degree and work experience.",
  hits: [{...scaleClaim.hits[0], text: "Applicants need a degree or work experience."}],
};
assert.equal(verdict(eligibility).level, "review");
eligibility.hits[0].text = "Applicants need both a degree and work experience.";
assert.equal(verdict(eligibility).level, "match");

for (const [sentence, passage, reason] of [
  ["Welch's test handles unequal variances and loses very little power when variances are equal",
   "Welch's test controls errors when the assumption of equal variances is not met and loses little robustness when assumptions are met.", /statistical power/],
  ["Estimation with effect sizes and confidence intervals, rather than a binary significant/not significant verdict, is recommended",
   "Recommended practices include estimation based on effect sizes and confidence intervals.", /both sides/],
]) {
  const source = [{ pages: [passage] }];
  const result = verdict(findClaim(sentence + " [1].", indexSources(source), source));
  assert.equal(result.level, "review");
  assert.match(result.reason, reason);
}

const part = "Patient satisfaction increased after treatment";
const compound = {clean:part + ", but hospital admissions decreased after discharge.",
  hits:[{text:part+".", support:0.1}]};
assert.equal(verdict(compound).level,"partial");
assert.equal(verdict({...compound, uncited:true}).level,"uncited");
assert.equal(verdict({...compound, multiple:true}).level,"review");
assert.equal(verdict({clean:"Income rather than employment predicted the outcome.",
  hits:[{text:"Income predicted the outcome."}]}).reason.includes("both sides"), true);

import { abstractWindows } from "../workspace/claims.mjs";
const abstract = "The survey recorded travel time. Riders reported shorter commutes.";
const open = [{auto:true, number:1, pages:[abstract]}];
const linked = findClaim("Survey riders reported shorter travel time [1].",indexSources(open),open,true);
assert.deepEqual(abstractWindows(linked,open).map(h => h.text), [abstract]);
assert.deepEqual(abstractWindows(linked,[{auto:true,pages:[abstract.replace(". ",".\n")]}]),[]);
assert.deepEqual(abstractWindows({...linked,multiple:true},open),[]);
assert.deepEqual(abstractWindows({...linked,uncited:true},open),[]);

const measured = {clean:"Atlas-7 has 12 million sensors.", hits:[
  {page:1, deep:true, support:0.94, contradiction:0.01,
    text:"We tested the 12 million sensor Atlas-7 alongside its predecessors."},
  {page:2, support:0.92, contradiction:0.01, text:"Atlas-7 has 12 million sensors in this configuration."},
  {page:3, contradiction:0.92, text:"We used smaller devices with 4 million sensors compared with Atlas-7."},
]};
assert.equal(verdict(measured).level,"match");
measured.hits[2].text="Atlas-7 actually has 4 million sensors.";
assert.notEqual(verdict(measured).level,"match");
measured.clean="Atlas-7 has 22 million sensors.";
assert.notEqual(verdict(measured).level,"match");
