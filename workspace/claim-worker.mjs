import {
  indexSources,
  abstractWindows,
  countEvidence,
  expandCounts,
  splitEssay,
  findClaim,
  rerank,
  verdict,
} from "./claims.mjs";
const status = (message) => postMessage({ message });
let active;
async function withDownloadRetry(start) {
  try {
    return await start();
  } catch (error) {
    if (!/failed to fetch|networkerror|load failed|fetch failed/i.test(error.message))
      throw error;
    status("Model download interrupted. Retrying once…");
    await new Promise(resolve => setTimeout(resolve, 1500));
    return start();
  }
}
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
  const inputs = engine.tokenizer(expandCounts(hit.text), { text_pair: expandCounts(claim.clean) });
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
// Text and page references remain separate in the report. A pair must
// support the claim in both orders and belong to the same cited work.
async function combineEvidence(engine, claim) {
  const [first, ...rest] = claim.hits;
  if (!first || first.fragment || claim.uncited || claim.multiple ||
      verdict(claim).level !== "review" || !(first.contradiction < 0.1) ||
      first.common < 3 || first.similarity < 0.6 ||
      /\b(only|exclusively|all|never|every|always|solely)\b/i.test(claim.clean)) return;
  const numbers = claim.clean.match(/\b\d+(?:\.\d+)?%/g) || [];
  const same = h => numbers.length === 1 &&
    h.text.match(/\b\d+(?:\.\d+)?%/g)?.includes(numbers[0]);
  for (const [index, h] of rest.entries()) {
    if (h.source !== first.source || h.fragment || h.common < 3 ||
        !(h.contradiction < 0.1)) continue;
    const repeated = same(first) && same(h) && first.page === h.page;
    if (!repeated && !(h.support >= 0.8 && h.similarity >= 0.6)) continue;
    const a = {text: first.text + " " + h.text};
    const b = {text: h.text + " " + first.text};
    const threshold = repeated ? 0.85 : 0.97;
    await score(engine, claim, a);
    if (!(a.support >= threshold && a.contradiction < 0.04)) continue;
    await score(engine, claim, b);
    if (!(b.support >= threshold && b.contradiction < 0.04)) continue;
    first.paired = index + 2;
    // A much weaker hit about another topic shouldn't override two
    // independently strong passages unless it still conflicts in context.
    if (first.support >= 0.95 && h.support >= 0.95) {
      for (const other of rest) {
        if (!(other.contradiction >= 0.7 && other.source === first.source &&
              other.common < Math.min(first.common,h.common) &&
              other.similarity < Math.min(first.similarity,h.similarity))) continue;
        // Three strong excerpts can outweigh a low-coverage passage
        // without a competing value or explicit negation.
        const consensus = claim.hits.filter(x => x.source === first.source &&
          x.support >= 0.95 && x.contradiction < 0.02 && x.common > other.common);
        if (consensus.length >= 3 && other.coverage <= 0.3 &&
            other.contradiction < 0.9 && !/\d/.test(claim.clean) &&
            !/\b(?:not|no|never|without|neither|instead|unlike)\b/i.test(other.text)) {
          other.contrastChecked = true;
          continue;
        }
        const context = {text: other.text + " " + first.text};
        await score(engine, claim, context);
        if (context.support >= 0.95 && context.contradiction < 0.02)
          other.contrastChecked = true;
      }
    }
    break;
  }
}
// For borderline results require agreement in both passage orders.
// Keep the original excerpts separate so page links remain exact.
async function corroborate(engine, claim) {
  const [first, ...others] = claim.hits;
  if (!first || first.deep || first.fragment || claim.multiple || claim.uncited ||
      !(first.support >= 0.8 && first.contradiction < 0.1 && first.similarity >= 0.65) ||
      verdict(claim).level !== "review" ||
      /\b(?:only|every|always|exclusively|never|all|none)\b/i.test(claim.clean)) return;
  for (const [i, h] of others.entries()) {
    if (h.source !== first.source || h.fragment || h.common < 3 ||
        !(h.support >= 0.6 && h.contradiction < 0.1)) continue;
    const forward = { text: first.text + " " + h.text };
    const reverse = { text: h.text + " " + first.text };
    await score(engine, claim, forward);
    if (!(forward.support >= 0.95)) continue;
    await score(engine, claim, reverse);
    if (reverse.support >= 0.95) {
      first.paired = i + 2;
      // A comparison can describe the opposite property of a different
      // subject. Verify the main clause before treating that as neutral.
      const subject = claim.clean.match(/^([A-Z][\w-]{2,})\s/)?.[1];
      if (!subject) break;
      for (const other of others) {
        if (!(other.contradiction >= 0.7) || !/^Unlike\b/.test(other.text)) continue;
        const marker = ", " + subject + " ";
        const start = other.text.lastIndexOf(marker);
        if (start < 0) continue;
        const main = { text: other.text.slice(start + 2) };
        await score(engine, claim, main);
        if (main.support >= 0.6 && main.contradiction < 0.05)
          other.contrastChecked = true;
      }
      break;
    }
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
  const embed = await withDownloadRetry(() => pipeline(
    "feature-extraction",
    "Xenova/all-MiniLM-L6-v2",
    {
      revision: "751bff37182d3f1213fa05d7196b954e230abad9",
      dtype: "q8",
      device: "wasm",
    },
  ));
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
        (h.anchor ? 0.2 : 0) +
        (h.anchor && /\b(?:and|alongside|as well as)\b/i.test(h.text) &&
          /\b(?:train\w*|pre-?train\w*|corpus)\b/i.test(h.text) &&
          /\btrain\w*/i.test(c.clean) ? 0.3 : 0) +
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
        .filter((h) => h.anchor || h.similarity >= 0.55 || c.hits.includes(h) || countEvidence(c.clean, h.text))
        .sort((a, b) => rank(b) - rank(a));
      c.hits = sorted.filter(h => !h.window).slice(0, deep ? 6 : 3);
      // Keep all single-sentence checks. Only accept a window as extra evidence
      // when both sentences contribute and the complete quote is closely related.
      const windowHit = sorted.find(h => h.window && h.similarity >= 0.62);
      if (windowHit && c.hits.length) c.hits.push(windowHit);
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
      if (["deep", "large"].includes(mode))
        for (const c of claims) c.candidates?.push(...abstractWindows(c, sources));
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
        active = await withDownloadRetry(() => load(device === "large" ? "deep" : device));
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
          if (device === "deep") await combineEvidence(active, claim);
          else await corroborate(active, claim);
          if (device !== "large" && count % Math.max(5, Math.ceil(pending.length / 10)) === 0) send();
        }
        if (device === "large") {
          // Only one model in memory at a time. Double-check the leading
          // evidence after Base has evaluated and ranked all six passages.
          await active.model.dispose();
          active = await withDownloadRetry(() => load("large"));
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
