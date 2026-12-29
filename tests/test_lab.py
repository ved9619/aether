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

    def test_browser_replay(self):
        import browser_lab, base64

        records = [
            {
                "id": f"10.48550/arxiv.2501.{n:05}",
                "attributes": {
                    "titles": [{"title": f"Graph retrieval {n}"}],
                    "descriptions": [
                        {
                            "descriptionType": "Abstract",
                            "description": "Graph retrieval across diverse large networks improves document ranking through repeated training.",
                        }
                    ],
                },
            }
            for n in range(10)
        ]
        payload = dict(
            id="test",
            date="2026-01-01",
            plan=dict(topic="graph", method="Auto", width=3, ai=False),
            records=records,
        )
        state = json.loads(browser_lab.study(json.dumps(payload), lambda *_: None))
        z = zipfile.ZipFile(io.BytesIO(base64.b64decode(state["zip"])))
        self.assertEqual(evaluate(json.loads(z.read("input.json"))), state["result"])
        self.assertEqual(len(state["result"]["rows"]), 5)
        self.assertIn("DataCite", state["report"])
        payload["records"] = [records[0]] * 10
        self.assertIn(
            "error", json.loads(browser_lab.study(json.dumps(payload), lambda *_: None))
        )

    def test_openalex_reconstruction_and_filtering(self):
        import browser_lab

        source = {"id": "https://openalex.org/S4306400194"}
        location = {
            "source": source,
            "landing_page_url": "https://arxiv.org/abs/2501.01234",
        }
        work = {
            "primary_location": location,
            "title": "Graph learning",
            "abstract_inverted_index": {
                "learning": [1, 4],
                "Graph": [0],
                "through": [2],
                "machine": [3],
            },
        }
        wrong_host = dict(
            work,
            primary_location=dict(
                location, landing_page_url="https://example.org/abs/2501.01234"
            ),
        )
        wrong_source = dict(
            work, primary_location=dict(location, source={"id": "other"})
        )
        records = list(browser_lab.openalex_records([wrong_host, wrong_source, work]))
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["id"], "10.48550/arxiv.2501.01234")
        self.assertEqual(
            records[0]["attributes"]["descriptions"][0]["description"],
            "Graph learning through machine learning",
        )
