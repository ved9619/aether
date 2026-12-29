"""Reproduce with python3 -I -S experiment.py < input.json"""

import json
import math
import random
import sys
from collections import Counter
from statistics import mean


def evaluate(data):
    docs = data["papers"]
    n = len(docs)
    df = Counter(t for d in docs for t in d["terms"])
    lengths = [sum(d["terms"].values()) for d in docs]
    avg = mean(lengths)

    def weight(t):
        return math.log((n + 1) / (1 + df[t])) + 1

    def norm(v):
        return math.sqrt(sum((weight(t) * f) ** 2 for t, f in v.items())) or 1

    norms = [norm(d["terms"]) for d in docs]

    def scores(i, q, method):
        v = docs[i]["terms"]
        if method == "Overlap":
            return len(q & v.keys())
        if method == "TF-IDF":
            return sum(weight(t) ** 2 * v.get(t, 0) for t in sorted(q)) / (
                norms[i] * norm(dict.fromkeys(sorted(q), 1))
            )
        k = 1.2 * (0.25 + 0.75 * lengths[i] / avg)
        return sum(
            math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
            * 2.2
            * v.get(t, 0)
            / (v.get(t, 0) + k)
            for t in sorted(q)
        )

    rows = []
    for i, d in enumerate(docs):
        q = set(d["query"])
        row = {"id": d["id"], "query": d["query"]}
        for method in ("Overlap", data["method"]):
            s = [scores(j, q, method) for j in range(n)]
            # Expected reciprocal rank under uniform tie breaking.
            first = 1 + sum(x > s[i] for x in s)
            row[method] = mean(1 / r for r in range(first, first + s.count(s[i])))
        row["delta"] = row[data["method"]] - row["Overlap"]
        rows.append(row)
    diffs = [r["delta"] for r in rows]
    rng = random.Random(42)
    boot = sorted(mean(rng.choices(diffs, k=n)) for _ in range(2000))
    return dict(
        rows=rows,
        baseline=mean(r["Overlap"] for r in rows),
        candidate=mean(r[data["method"]] for r in rows),
        delta=mean(diffs),
        ci=[boot[49], boot[1949]],
    )


if __name__ == "__main__":
    print(json.dumps(evaluate(json.load(sys.stdin))))
