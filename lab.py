import hashlib
import io
import json
import os
import sqlite3
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from discovery import discover
from runner import prepare, run
from sources import search

ROOT = Path(__file__).parent
DB = os.getenv("AETHER_DB", str(ROOT / "runs.sqlite"))
app = FastAPI(title="Aether")
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)
pool = ThreadPoolExecutor(1)


def sql(query, *args):
    with closing(sqlite3.connect(DB)) as db, db:
        return db.execute(query, args).fetchall()


sql("create table if not exists runs(id text primary key, body text)")


def read(key):
    rows = sql("select body from runs where id=?", key)
    if not rows:
        raise HTTPException(404)
    return json.loads(rows[0][0])


class Plan(BaseModel):
    topic: str = Field("", max_length=120)
    method: Literal["BM25", "TF-IDF"] = "BM25"
    width: int = Field(3, ge=1, le=8)
    ai: bool = False


def agent(prompt):
    try:
        return "Local model · " + completion(prompt)
    except (httpx.HTTPError, KeyError, ValueError, TypeError):
        return "Local model unavailable. Check Ollama and AETHER_MODEL."


def completion(prompt):
    response = httpx.post(
        "http://127.0.0.1:11434/api/generate",
        json={
            "model": os.getenv("AETHER_MODEL", "llama3.2"),
            "prompt": prompt,
            "stream": False,
            "options": {"temperature": 0, "num_predict": 220},
        },
        timeout=90,
    )
    return response.raise_for_status().json()["response"].strip()


def study(s):
    def stage(name, note):
        s["events"].append(dict(name=name, note=note, time=time.time()))
        sql("update runs set body=? where id=?", json.dumps(s), s["id"])

    try:
        p = Plan(**s["plan"])
        stage(
            "Librarian", "Searching arXiv" if p.topic else "Loading frozen arXiv sample"
        )
        papers = search(p.topic)
        s["lead"] = discover(papers, s["title"])
        data = prepare(papers, p.method, p.width)
        s["data"] = data
        s["hypothesis"] = (
            f"{p.method} improves mean reciprocal rank over token overlap with up to {p.width} title terms."
        )
        stage("Designer", s["hypothesis"])
        if p.ai:
            s["rationale"] = agent(
                "As a retrieval scientist, suggest a mechanism and one failure condition for this hypothesis in two sentences. No citations. "
                + s["hypothesis"]
            )
        stage("Experimenter", f"Ranking {len(papers)} abstracts for each title query")
        s.update(run(data))
        r = s["result"]
        stage("Reviewer", "Checking uncertainty and inspecting rank regressions")
        lo, hi = r["ci"]
        s["verdict"] = (
            "Supported on this sample"
            if lo > 0
            else "Candidate underperformed"
            if hi < 0
            else "Inconclusive"
        )
        worst = min(r["rows"], key=lambda x: x["delta"])
        losses = sum(x["delta"] < 0 for x in r["rows"])
        s["review"] = f"{losses} of {len(papers)} queries regressed."
        if losses:
            s["review"] += (
                f" Largest drop {worst['delta']:.3f} on “{' '.join(worst['query'])}” [{worst['id']}]."
            )
        if p.ai:
            s["critique"] = agent(
                "As a skeptical reviewer criticize the following hypothesis and aggregate result in two sentences. Suggest a follow-up. No citations. "
                + s["hypothesis"]
                + str({k: v for k, v in r.items() if k != "rows"})
            )
        s["report"] = report(s)
        stage("Published", "Report and reproduction bundle ready locally")
    except Exception as exc:
        stage(
            "Failed",
            f"{type(exc).__name__}. "
            + (
                str(exc)
                if isinstance(exc, ValueError)
                else "Check arXiv, worker permissions or the local Ollama model."
            ),
        )


def report(s):
    r = s["result"]
    lead = s["lead"]
    extra = ""
    if lead:
        extra = (
            "## Exploratory question\n\n"
            + lead["question"]
            + " "
            + lead["detail"]
            + " "
            + " ".join(f"[{i}](https://arxiv.org/abs/{i})" for i in lead["sources"])
        )
    return f"""# {s["title"]}

## {s["verdict"]}

{s["hypothesis"]}

{s.get("rationale", "")}

Across {len(r["rows"])} papers, overlap MRR was {r["baseline"]:.4f} and {s["plan"]["method"]} MRR was {r["candidate"]:.4f}.
Paired difference {r["delta"]:+.4f} with 95% bootstrap interval [{r["ci"][0]:.4f}, {r["ci"][1]:.4f}].

{s["review"]}

{s.get("critique", "")}

{extra}

## Design and limits

Each query takes the first distinct content terms from a title. Only its own abstract
counts as relevant. Ties use expected reciprocal rank. We resample query pairs
2,000 times with seed 42. Shared documents, selection bias and title repetition
limit generalization. No human relevance judgments or full-text review.
Model commentary, when enabled, is unverified.

## Evidence

""" + "\n".join(
        f"- [{d['title']}](https://arxiv.org/abs/{d['id']}) · Δ {row['delta']:+.4f}"
        for d, row in zip(s["data"]["papers"], r["rows"])
    )


@app.post("/runs", status_code=202)
def create(plan: Plan):
    plan.topic = plan.topic.strip()
    key = uuid.uuid4().hex
    s = dict(
        id=key,
        title=plan.topic or "Information retrieval",
        plan=plan.model_dump(),
        events=[],
    )
    sql("insert into runs values(?,?)", key, json.dumps(s))
    pool.submit(study, s)
    return {"id": key}


@app.get("/runs")
def history():
    return [
        dict(id=k, title=t, status=e or "Queued")
        for k, t, e in sql(
            "select id,json_extract(body,'$.title'),json_extract(body,'$.events[#-1].name') from runs order by rowid desc limit 30"
        )
    ]


@app.get("/runs/{key}")
def detail(key: str):
    return read(key)


@app.get("/runs/{key}/events")
def events(key: str):
    read(key)

    def stream():
        count = 0
        for _ in range(1500):
            rows = read(key)["events"]
            for row in rows[count:]:
                yield "data: " + json.dumps(row) + "\n\n"
            count = len(rows)
            if rows and rows[-1]["name"] in ["Published", "Failed"]:
                return
            time.sleep(0.25)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/runs/{key}/bundle")
def bundle(key: str):
    s = read(key)
    if "report" not in s:
        raise HTTPException(409)
    buf = io.BytesIO()
    files = {
        "experiment.py": s["code"],
        "input.json": json.dumps(s["data"]),
        "result.json": json.dumps(s["result"]),
        "report.md": s["report"],
        "trace.json": json.dumps(
            dict(plan=s["plan"], events=s["events"], mode=s["mode"])
        ),
    }
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, value in files.items():
            z.writestr(name, value)
        z.writestr(
            "SHA256SUMS",
            "".join(
                hashlib.sha256(v.encode()).hexdigest() + "  " + k + "\n"
                for k, v in files.items()
            ),
        )
    return Response(
        buf.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": "attachment; filename=aether-" + key[:8] + ".zip"
        },
    )


@app.get("/")
def home():
    return FileResponse(ROOT / "static/index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"))
