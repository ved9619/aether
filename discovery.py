"""Evidence-grounded follow-up questions based on co-mentions within the sample."""

from collections import Counter
from itertools import combinations

from sources import words


def discover(papers, topic):
    counts = Counter(t for d in papers for t in d["terms"])
    ignored = set(words(topic)) | set(
        [
            "paper",
            "present",
            "approach",
            "proposed",
            "propose",
            "show",
            "results",
            "new",
            "also",
            "based",
            "two",
            "different",
            "work",
            "use",
            "used",
            "such",
            "both",
            "method",
            "methods",
            "data",
            "these",
            "their",
            "other",
            "model",
            "models",
            "system",
            "systems",
            "each",
            "well",
            "been",
            "only",
            "most",
            "than",
            "performance",
            "experiments",
            "provide",
            "problem",
            "task",
            "one",
        ]
    )
    candidates = sorted(
        {
            t
            for d in papers
            for t in words(d["title"])
            if t.isalpha() and len(t) > 3 and t not in ignored and counts[t] >= 3
        }
    )

    def pair_score(pair):
        a, b = pair
        shared = sum(a in d["terms"] and b in d["terms"] for d in papers)
        return (counts[a] * counts[b] / len(papers) - shared, shared)

    best = max(combinations(candidates, 2), key=pair_score, default=None)
    if not best or pair_score(best)[0] <= 0:
        return None
    a, b = best
    return {
        "question": f"How might {a} and {b} interact in this literature?",
        "detail": f"Abstracts mentioning “{a}” ({counts[a]}) and “{b}” ({counts[b]}) overlap in {pair_score(best)[1]} papers. This is an exploratory lead selected from many pairs, not evidence of novelty.",
        "sources": [
            next(d["id"] for d in papers if t in d["terms"] and other not in d["terms"])
            for t, other in (best, best[::-1])
        ],
    }
