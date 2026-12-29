// Only packaged Python files execute. Search terms and remote records cross as JSON.
let runtime;
async function boot() {
  importScripts("./pyodide/pyodide.js");
  const engine = await loadPyodide({
    indexURL: new URL("./pyodide/", self.location).href,
  });
  const files = await fetch("./engine.json").then((r) => r.json());
  for (const [name, code] of Object.entries(files))
    engine.FS.writeFile(name, code);
  engine.runPython("import browser_lab, json");
  engine.globals.set("notify", (name, note) => postMessage({ name, note }));
  return engine;
}
onmessage = async ({ data }) => {
  try {
    postMessage({ name: "Engine", note: "Preparing Python in this browser…" });
    runtime ??= boot();
    const py = await runtime;
    py.globals.set("topic", data.plan.topic);
    const terms = JSON.parse(
      py.runPython("json.dumps(browser_lab.keywords(topic))"),
    );
    if (!terms.length) throw Error("Enter a topic with at least one keyword.");
    postMessage({
      name: "Search",
      note: "Finding arXiv papers via DataCite for “" + terms.join(" ") + "”…",
    });
    const primary = new URL("https://api.datacite.org/dois");
    primary.searchParams.set(
      "query",
      "prefix:10.48550 AND (" + terms.join(" AND ") + ")",
    );
    primary.searchParams.set("page[size]", 40);
    primary.searchParams.set(
      "fields[dois]",
      "titles,descriptions,publicationYear",
    );
    const secondary = new URL("https://api.openalex.org/works");
    secondary.searchParams.set(
      "filter",
      "primary_location.source.id:S4306400194",
    );
    secondary.searchParams.set("search", terms.join(" "));
    secondary.searchParams.set("per_page", 40);
    secondary.searchParams.set(
      "select",
      "title,primary_location,abstract_inverted_index,publication_year",
    );
    let tooFew;
    for (const [provider, url, key] of [
      ["DataCite", primary, "data"],
      ["OpenAlex", secondary, "results"],
    ]) {
      if (provider === "OpenAlex")
        postMessage({
          name: "Search",
          note: "Checking OpenAlex for arXiv abstracts…",
        });
      let records;
      try {
        const resp = await fetch(url, {
          signal: AbortSignal.timeout(16000),
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!resp.ok) throw Error("HTTP " + resp.status);
        records = (await resp.json())[key];
        if (!Array.isArray(records)) throw Error("Unexpected response");
      } catch (error) {
        postMessage({
          name: provider,
          note: "Index unavailable (" + error.message + ").",
        });
        continue;
      }
      py.globals.set("payload", JSON.stringify({ ...data, provider, records }));
      const study = JSON.parse(
        py.runPython("browser_lab.study(payload,notify)"),
      );
      py.globals.delete("payload");
      if (!study.error) {
        postMessage({ study });
        return;
      }
      tooFew = study.error;
    }
    postMessage({
      error:
        tooFew ||
        "Both metadata services are unavailable. Retry shortly or choose the frozen demo.",
    });
  } catch (e) {
    console.error(e);
    postMessage({
      error:
        e.message.length < 150
          ? e.message
          : "Could not start the research engine. Refresh and try again.",
    });
  }
};
