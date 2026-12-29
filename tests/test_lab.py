import io, json, os, subprocess, sys, tempfile, unittest, zipfile, hashlib
from unittest.mock import patch
from fastapi.testclient import TestClient
from experiment import evaluate
from sources import search, parse
from runner import prepare
from discovery import discover

tmp = tempfile.TemporaryDirectory()
os.environ["AETHER_DB"] = tmp.name + "/test.sqlite"
import lab

client = TestClient(lab.app)


class Lab(unittest.TestCase):
    def test_ties(self):
        d = prepare(search("")[:2], "BM25", 1)
        for p in d["papers"]:
            p["query"] = ["unknownxyz"]
        r = evaluate(d)
        self.assertEqual(r["candidate"], 0.75)
        self.assertEqual(r["ci"], [0, 0])

    def test_tfidf(self):
        d = prepare(search(""), "TF-IDF", 3)
        self.assertEqual(evaluate(d), evaluate(d))

    def test_sources(self):
        papers = search("")
        lead = discover(papers, "information retrieval")
        self.assertTrue(set(lead["sources"]) <= {p["id"] for p in papers})
        with self.assertRaises(ValueError):
            parse("<feed/>")

    def test_validation(self):
        self.assertEqual(client.post("/runs", json={"method": "exec"}).status_code, 422)
        self.assertEqual(client.post("/runs", json={"width": 0}).status_code, 422)
        self.assertEqual(client.get("/runs/missing").status_code, 404)

    def test_failure(self):
        key = client.post("/runs", json={"topic": "!!!"}).json()["id"]
        self.assertIn("Failed", client.get("/runs/" + key + "/events").text)
        self.assertEqual(client.get("/runs/" + key + "/bundle").status_code, 409)

    @patch("lab.httpx.post")
    def test_model(self, post):
        post.return_value.raise_for_status.return_value.json.return_value = {
            "response": "ablation"
        }
        self.assertIn("ablation", lab.agent("test"))
        post.side_effect = lab.httpx.ConnectError("offline")
        self.assertIn("unavailable", lab.agent("test"))

    def test_replay(self):
        url = "/runs/" + client.post("/runs", json={}).json()["id"]
        self.assertIn("Published", client.get(url + "/events").text)
        z = zipfile.ZipFile(io.BytesIO(client.get(url + "/bundle").content))
        for line in z.read("SHA256SUMS").decode().splitlines():
            digest, name = line.split()
            self.assertEqual(hashlib.sha256(z.read(name)).hexdigest(), digest)
        output = subprocess.check_output(
            [sys.executable, "-I", "-S", "-c", z.read("experiment.py").decode()],
            input=z.read("input.json"),
        )
        self.assertEqual(json.loads(output), json.loads(z.read("result.json")))
        self.assertAlmostEqual(json.loads(output)["delta"], 0.051, places=3)

    def test_selection_does_not_use_test_queries(self):
        data = prepare(search(""), "Auto", 3)
        result = evaluate(data)
        held = {r["id"] for r in result["rows"]}
        self.assertEqual(len(held), 20)
        for paper in data["papers"]:
            if paper["id"] in held:
                paper["query"] = ["unseen"]
        other = evaluate(data)
        self.assertEqual(result["development"], other["development"])
        self.assertEqual(result["method"], other["method"])
        self.assertEqual(other["delta"], 0)

    def test_question_evidence(self):
        from sources import evidence, keywords

        question = "How does graph search affect graph retrieval?"
        self.assertEqual(keywords(question), ["graph", "search", "retrieval"])
        entry = "<entry><id>https://arxiv.org/abs/2501.0000{}v1</id><title>Graph search</title><summary>Prior findings vary widely across many diverse experimental settings. Graph search improves retrieval.</summary></entry>"
        papers = parse(
            "<feed>" + "".join(entry.format(i) for i in range(5)) + "</feed>"
        )
        hits = evidence(papers, question)
        self.assertEqual(len(hits), 3)
        for hit in hits:
            self.assertEqual(hit["excerpt"], "Graph search improves retrieval.")
            self.assertIn(hit["id"], {p["id"] for p in papers})
        self.assertNotIn("abstract", papers[0])
