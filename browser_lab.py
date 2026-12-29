"""Bridge for DataCite's arXiv records and the in-browser Python runtime."""

import base64
import json
import re
import time
from collections import Counter
from pathlib import Path
from types import SimpleNamespace
from experiment import evaluate
from research import analyze, archive
from sources import keywords, words


def parse_records(records):
    papers = {}
    for record in records:
        attrs = record.get("attributes") or {}
        doi = record.get("id", "").lower()
        if not doi.startswith("10.48550/arxiv."):
            continue
        key = doi.removeprefix("10.48550/arxiv.")
        if not re.fullmatch(r"(?:[a-z.-]+/\d{7}|\d{4}\.\d{4,5})", key):
            continue
        title = next(
            (t.get("title", "") for t in attrs.get("titles") or [] if t.get("title")),
            "",
        )
        abstract = next(
            (
                t.get("description", "")
                for t in attrs.get("descriptions") or []
                if t.get("descriptionType") == "Abstract" and t.get("description")
            ),
            "",
        )
        counts = Counter(words(abstract))
        if len(counts) >= 10 and words(title):
            papers[key] = dict(
                id=key,
                title=" ".join(title.split()),
                year=str(attrs.get("publicationYear", "")),
                abstract=" ".join(abstract.split()),
                terms=dict(counts),
            )
    return list(papers.values())


def execute(data):
    return dict(
        mode="Browser Python",
        code=Path("experiment.py").read_text(),
        result=evaluate(data),
    )


def study(payload, notify):
    raw = json.loads(payload)
    p = SimpleNamespace(**raw["plan"])
    papers = parse_records(raw["records"])
    if len(papers) < 5:
        return json.dumps(
            {
                "error": f"Found {len(papers)} usable abstracts. Try fewer or broader keywords. At least five are needed."
            }
        )
    s = dict(
        id=raw["id"],
        title=p.topic,
        plan=raw["plan"],
        events=[],
        provenance="arXiv metadata via DataCite · "
        + raw["date"]
        + " · search terms "
        + " ".join(keywords(p.topic)),
    )

    def stage(name, note):
        s["events"].append(dict(name=name, note=note, time=time.time()))
        notify(name, note)

    stage("Librarian", f"Loaded {len(papers)} arXiv records via DataCite")
    analyze(s, p, papers, stage, execute)
    s["zip"] = base64.b64encode(archive(s)).decode()
    del s["code"]
    return json.dumps(s)
