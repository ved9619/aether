import {
  indexSources,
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
  const id = "Xenova/mobilebert-uncased-mnli";
  const revision = "8b0ea66ab7b190bba77418ba03b67d69cfc9a1ee";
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
    device,
    dtype: device === "webgpu" ? "fp32" : "q8",
    revision,
    progress_callback,
  });
  return { device, model, tokenizer };
}
async function score(engine, claim, hit) {
  const inputs = engine.tokenizer(hit.text, { text_pair: claim.clean });
  if (inputs.input_ids.dims[1] > 512) return;
  const { logits } = await engine.model(inputs);
  const values = Array.from(logits.data);
  const weights = values.map((v) => Math.exp(v - Math.max(...values)));
  const total = weights.reduce((a, b) => a + b, 0);
  for (const [i, label] of Object.entries(engine.model.config.id2label)) {
    if (label === "ENTAILMENT") hit.support = weights[i] / total;
    if (label === "CONTRADICTION") hit.contradiction = weights[i] / total;
  }
}
async function run({ essay, sources, mode }) {
  status("Finding passages on this device…");
  const rows = indexSources(sources);
  const claims = splitEssay(essay).map((raw) => findClaim(raw, rows, sources));
  if (!claims.length) throw Error("No sentences to check.");
  const send = () =>
    postMessage({
      claims: claims.map((c) => ({ ...c, ...verdict(c) })),
      device: active?.device || "text",
    });
  send();
  const pending = claims.filter((c) => c.hits.length && !c.hits[0].exact);
  if (mode !== "text" && pending.length) {
    let gpu = false;
    if (mode === "auto")
      try {
        gpu = !!(await navigator.gpu?.requestAdapter());
      } catch {}
    for (const device of gpu ? ["webgpu", "wasm"] : ["wasm"]) {
      try {
        if (active?.device !== device) active = await load(device);
        let count = 0;
        for (const claim of pending) {
          status(
            (device === "wasm" ? "CPU" : "WebGPU") +
              " · Comparing sentence " +
              ++count +
              " of " +
              pending.length,
          );
          for (const h of claim.hits) await score(active, claim, h);
          rerank(claim);
          if (count % Math.max(5, Math.ceil(pending.length / 10)) === 0) send();
        }
        send();
        break;
      } catch (error) {
        console.warn("Local inference unavailable", device, error.name);
        active = null;
        if (device === "wasm") {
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
