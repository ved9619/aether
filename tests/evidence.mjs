// Run with node tests/evidence.mjs /path/to/scifact/data train|dev
import fs from "node:fs";
import { findClaim, indexSources } from "../workspace/claims.mjs";
const [, , dir, split] = process.argv;
if (!["train","dev"].includes(split)) throw Error("Specify train or dev");
const read = name => fs.readFileSync(dir + "/" + name + ".jsonl", "utf8")
  .trim().split("\n").map(line => JSON.parse(line));
const corpus = new Map(read("corpus").map(d => [String(d.doc_id), d.abstract]));
const held = new Set(read("claims_dev").flatMap(c => c.cited_doc_ids.map(String)));
const papers = new Set(), claims = new Set();
const counts = {1:0, 5:0, 10:0};
let pairs = 0;
for (const c of read("claims_" + split)) {
  if (split === "train" && c.cited_doc_ids.some(id => held.has(String(id)))) continue;
  for (const [id, sets] of Object.entries(c.evidence)) {
    if (split === "train" && held.has(id)) continue;
    const sources = [{number:1, pages:corpus.get(id),auto:true}];
    const result = findClaim(c.claim + " [1]", indexSources(sources), sources, true, 32);
    const pages = [...new Set((result.candidates || []).map(h => h.page - 1))];
    for (const k of [1,5,10])
      if (sets.some(s => s.sentences.length && s.sentences.every(n => pages.slice(0,k).includes(n))))
        counts[k]++;
    pairs++; papers.add(id); claims.add(c.id);
  }
}
console.log({split, papers:papers.size, claims:claims.size, pairs, completeRationaleHits:counts});
