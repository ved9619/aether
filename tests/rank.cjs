const assert = require("node:assert/strict");
const rank = require("../static/rank.js")(require("../_site/index.json"));
let count = 0;
for (const method of ["BM25", "TF-IDF"]) {
  for (let w = 1; w <= 8; w++) {
    const study = require("../_site/" + method + "-" + w + ".json");
    for (const row of study.result.rows) {
      const hits = rank(row.query.join(" "));
      for (const key of ["Overlap", method]) {
        const pos = hits.find((h) => h.id === row.id).ranks[key];
        const ties = hits.filter((h) => h.ranks[key] === pos);
        const rr =
          ties.reduce((sum, _, i) => sum + 1 / (pos + i), 0) / ties.length;
        assert.ok(Math.abs(rr - row[key]) < 1e-10, row.id + " " + key);
        count++;
      }
    }
  }
}
console.log(count + " browser scores match Python");
