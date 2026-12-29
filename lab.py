import json
import os
import sqlite3
import time
import uuid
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

from research import analyze, archive
from runner import run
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
    method: Literal["BM25", "TF-IDF", "Auto"] = "BM25"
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
        analyze(s, p, papers, stage, run, agent)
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
    return Response(
        archive(s),
        media_type="application/zip",
        headers={
            "Content-Disposition": "attachment; filename=aether-" + key[:8] + ".zip"
        },
    )


@app.get("/corpus")
def corpus():
    from sources import STOP

    return {"papers": search(""), "stop": sorted(STOP)}


@app.get("/")
def home():
    return FileResponse(ROOT / "static/index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"))
