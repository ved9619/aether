import json
import re
import urllib.parse
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

import httpx

STOP = set(
    [
        "the",
        "a",
        "and",
        "or",
        "to",
        "of",
        "at",
        "from",
        "is",
        "this",
        "that",
        "an",
        "it",
        "its",
        "be",
        "has",
        "have",
        "on",
        "in",
        "for",
        "we",
        "with",
        "by",
        "using",
        "as",
        "are",
        "can",
        "our",
        "how",
        "does",
        "do",
        "which",
        "what",
        "than",
        "more",
        "via",
    ]
)


def words(s):
    return [
        w for w in re.findall("[a-z0-9]+", s.lower()) if len(w) > 1 and w not in STOP
    ]


def parse(raw):
    papers = {}
    for e in ET.fromstring(raw).findall("{*}entry"):

        def field(k):
            return " ".join((e.findtext("{*}" + k) or "").split())

        key = field("id").split("/abs/")[-1]
        if not re.fullmatch(r"(?:[a-zA-Z.-]+/)?[0-9.]+(?:v\d+)?", key):
            continue
        counts = Counter(words(field("summary")))
        if len(counts) >= 10 and words(field("title")):
            papers[key] = dict(
                id=key,
                title=field("title"),
                year=field("published")[:4],
                terms=dict(counts),
            )
    if len(papers) < 5:
        raise ValueError("Fewer than five usable papers. Try a broader topic.")
    return list(papers.values())


def search(topic):
    if not topic:
        return json.loads(Path(__file__).with_name("demo.json").read_text())
    q = " AND ".join("all:" + w for w in words(topic)[:5])
    if not q:
        raise ValueError("Enter search keywords.")
    url = (
        "https://export.arxiv.org/api/query?search_query="
        + urllib.parse.quote(q)
        + "&max_results=40"
    )
    return parse(httpx.get(url, timeout=20).raise_for_status().content)
