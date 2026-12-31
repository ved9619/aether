import {
  indexSources,
  countEvidence,
  splitEssay,
  findClaim,
  rerank,
  verdict,
} from "./claims.mjs";
const status = (message) => postMessage({ message });
let active;
async function load(device) {
  const { AutoTokenizer, AutoModelForSequenceClassification, env } =
    await import("./inference/transformers.min.js");
  env.allowLocalModels = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = new URL(
    "./inference/",
    self.location.href,
  ).href;
  const deep = device === "deep" || device === "large";
  const id = device === "large"
    ? "Xenova/DeBERTa-v3-large-mnli-fever-anli-ling-wanli"
    : deep ? "Xenova/DeBERTa-v3-base-mnli-fever-anli"
    : "Xenova/mobilebert-uncased-mnli";
  const revision = device === "large"
    ? "a70e12f8244efae07cf6fdfa935df30e3ac4a060"
    : deep ? "72a1ce83a0144efaf828b3c3844320a61197a53d"
    : "8b0ea66ab7b190bba77418ba03b67d69cfc9a1ee";
  let last = 0;
  const progress_callback = (e) => {
    const mb = Math.floor(e.loaded / 1e6);
    if (e.status === "progress" && mb > last) {
      last = mb;
      status("Loading " + device + " model · " + mb + " MB");
    }
  };
  status("Preparing " + device + " model…");
  const tokenizer = await AutoTokenizer.from_pretrained(id, { revision });
  const model = await AutoModelForSequenceClassification.from_pretrained(id, {
    device: deep ? "wasm" : device,
    dtype: device === "webgpu" ? "fp32" : "q8",
    revision,
    progress_callback,
  });
  return { device, model, tokenizer };
}
async function score(engine, claim, hit) {
  hit.deep = ["deep", "large"].includes(engine.device);
  const inputs = engine.tokenizer(hit.text, { text_pair: claim.clean });
  if (inputs.input_ids.dims[1] > 512) return;
  const { logits } = await engine.model(inputs);
  const values = Array.from(logits.data);
  const weights = values.map((v) => Math.exp(v - Math.max(...values)));
  const total = weights.reduce((a, b) => a + b, 0);
  for (const [i, label] of Object.entries(engine.model.config.id2label)) {
    if (label.toUpperCase() === "ENTAILMENT") hit.support = weights[i] / total;
    if (label.toUpperCase() === "CONTRADICTION")
      hit.contradiction = weights[i] / total;
  }
}
// Score a bounded shortlist on device. Never expand the citation scope.
async function semanticSearch(claims, deep) {
  const pending = claims.filter(
    (c) => !c.uncited && c.candidates?.length && !c.hits[0]?.exact,
  );
  if (!pending.length) return;
  status("Loading local paraphrase search…");
  const { pipeline } = await import("./inference/transformers.min.js");
  const embed = await pipeline(
    "feature-extraction",
    "Xenova/all-MiniLM-L6-v2",
    {
      revision: "751bff37182d3f1213fa05d7196b954e230abad9",
      dtype: "q8",
      device: "wasm",
    },
  );
  const cache = new Map();
  try {
    for (const [i, c] of pending.entries()) {
      status("Finding paraphrases · " + (i + 1) + " of " + pending.length);
      const texts = [c.clean, ...c.candidates.map((h) => h.text)];
      const missing = texts.filter((t) => !cache.has(t));
      for (let start = 0; start < missing.length; start += 6) {
        const batch = missing.slice(start, start + 6);
        const out = await embed(batch, { pooling: "mean", normalize: true });
        const size = out.dims.at(-1);
        batch.forEach((t, j) =>
          cache.set(t, out.data.slice(j * size, (j + 1) * size)),
        );
      }
      const vector = cache.get(c.clean);
      for (const h of c.candidates)
        h.similarity = cache
          .get(h.text)
          .reduce((sum, v, k) => sum + v * vector[k], 0);
      const quantities = c.clean.match(/\b\d+(?:\.\d+)?%?/g) || [];
      const rank = (h) =>
        (countEvidence(c.clean, h.text) ? 1 : 0) +
        h.similarity +
        0.15 * h.coverage +
        (quantities.length &&
        quantities.every((q) =>
          (
            h.text.replace(/(\d)\s+%/g, "$1%").match(/\b\d+(?:\.\d+)?%?/g) || []
          ).includes(q),
        )
          ? 0.1
          : 0);
      const sorted = c.candidates
        .filter((h) => h.similarity >= 0.55 || c.hits.includes(h) || countEvidence(c.clean, h.text))
        .sort((a, b) => rank(b) - rank(a));
      c.hits = sorted.slice(0, deep ? 6 : 3);
      if (cache.size > 1024) cache.clear();
    }
  } finally {
    await embed.dispose();
  }
}

async function run({ essay, sources, mode }) {
  status("Finding passages on this device…");
  const rows = indexSources(sources);
  const claims = splitEssay(essay).map((raw) =>
    findClaim(raw, rows, sources, mode !== "text", ["deep", "large"].includes(mode) ? 32 : 8),
  );
  if (!claims.length) throw Error("No sentences to check.");
  const send = () =>
    postMessage({
      claims: claims.map(({ candidates, ...c }) => ({ ...c, ...verdict(c) })),
      device: active?.device || "text",
    });
  send();
  if (mode !== "text") {
    try {
      await semanticSearch(claims, ["deep", "large"].includes(mode));
    } catch (error) {
      console.warn("Using lexical retrieval", error.message);
    }
  }
  const pending = claims.filter(
    (c) => !c.uncited && c.hits.length && !c.hits[0].exact,
  );
  if (mode !== "text" && pending.length) {
    let gpu = false;
    if (mode === "auto")
      try {
        gpu = !!(await navigator.gpu?.requestAdapter());
      } catch {}
    for (const device of ["deep", "large"].includes(mode)
      ? [mode]
      : gpu
        ? ["webgpu", "wasm"]
        : ["wasm"]) {
      try {
        active = await load(device === "large" ? "deep" : device);
        let count = 0;
        for (const claim of pending) {
          status(
            (device === "large" ? "Large model" : device === "deep"
              ? "Deep check"
              : device === "wasm"
                ? "CPU"
                : "WebGPU") +
              " · Comparing sentence " +
              ++count +
              " of " +
              pending.length,
          );
          for (const h of claim.hits) await score(active, claim, h);
          rerank(claim);
          if (device !== "large" && count % Math.max(5, Math.ceil(pending.length / 10)) === 0) send();
        }
        if (device === "large") {
          // Only one model in memory at a time. Double-check the leading
          // evidence after Base has evaluated and ranked all six passages.
          await active.model.dispose();
          active = await load("large");
          count = 0;
          for (const claim of pending) {
            status("Large model · Verifying " + ++count + " of " + pending.length);
            const hit = claim.hits[0];
            const second = { text: hit.text };
            await score(active, claim, second);
            hit.secondSupport = second.support ?? 0;
            hit.secondContradiction = second.contradiction ?? 1;
            // Ask Large about apparent contradictions too. A sentence
            // describing a different outcome may be neutral for this claim.
            for (const other of claim.hits.slice(1)) {
              if (!(other.contradiction >= 0.7)) continue;
              const check = { text: other.text };
              await score(active, claim, check);
              other.secondContradiction = check.contradiction ?? 1;
            }
          }
        }
        send();
        break;
      } catch (error) {
        console.warn("Local inference unavailable", device, error.name);
        active = null;
        if (device !== "webgpu") {
          postMessage({ fallback: true });
          return;
        }
        status("Switching to CPU…");
      }
    }
  }
  postMessage({
    done: true,
    used: pending.length && mode !== "text" ? active?.device : "text",
  });
}
self.onmessage = ({ data }) =>
  run(data).catch(() => postMessage({ error: true }));
