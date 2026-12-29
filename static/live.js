function enableResearch(demo) {
  const source = $("source"),
    form = document.querySelector("form"),
    history = $("history");
  const note = add(form, "p", "");
  note.style.color = "#cce6dc";
  const status = add(form, "div", "");
  status.setAttribute("role", "status");
  status.style.marginTop = "12px";
  let worker, blob, timer;
  const saved = new Map();
  const blank = add(history, "option", "Recent studies");
  blank.value = "";
  function remember(s) {
    saved.set(s.id, s);
    if (saved.size > 5) saved.delete(saved.keys().next().value);
    history.replaceChildren(blank);
    for (const x of [...saved.values()].reverse())
      add(
        history,
        "option",
        x.title + " · " + x.plan.method + " / " + x.plan.width,
      ).value = x.id;
    history.hidden = false;
  }
  try {
    for (const item of JSON.parse(
      sessionStorage.getItem("aether:studies") || "[]",
    ))
      remember(item);
  } catch {}
  function change() {
    const live = source.selectedIndex === 1;
    $("topicBox").hidden = !live;
    $("topic").required = live;
    $("run").textContent = live ? "Run live research ↗" : "View study ↗";
    note.textContent = live
      ? "Up to 40 arXiv papers. Keywords go to DataCite and, if needed, OpenAlex. Analysis runs in this browser. The last five studies stay in this tab."
      : "Explore 24 studies on the frozen sample.";
    status.textContent = "";
  }
  function busy(value) {
    for (const c of form.querySelectorAll("input,select,button"))
      c.disabled = value;
    history.disabled = value;
  }
  function render(s) {
    $("liveExamples")?.remove();
    $("events").replaceChildren();
    s.events.forEach(log);
    $("compare").hidden = true;
    $("title").textContent = s.title;
    $("hyp").textContent = s.provenance + " · Hypothesis · " + s.hypothesis;
    display(s);
    $("tag").textContent =
      s.verdict.toUpperCase() + " · " + s.data.papers.length + " ARXIV PAPERS";
    if (blob) URL.revokeObjectURL(blob);
    blob = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(s.zip), (c) => c.charCodeAt(0))], {
        type: "application/zip",
      }),
    );
    $("download").href = blob;
    $("download").download = "aether-" + s.id + ".zip";
    history.value = s.id;
    if (innerWidth <= 820) $("title").parentElement.scrollIntoView();
  }
  history.onchange = () => {
    const s = saved.get(history.value);
    if (!s) return;
    source.selectedIndex = 1;
    $("topic").value = s.title;
    $("method").value = s.plan.method;
    $("width").value = s.plan.width;
    $("width").oninput();
    change();
    render(s);
  };
  function failed(message) {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    busy(false);
    status.textContent = message;
    $("tag").textContent = "SEARCH INCOMPLETE";
    $("hyp").textContent = message;
    log({ name: "Error", note: message });
  }
  function run() {
    const topic = $("topic").value.trim();
    if (!topic) {
      status.textContent = "Enter a research topic.";
      return;
    }
    const plan = {
      topic,
      method: $("method").value,
      width: +$("width").value,
      ai: false,
    };
    busy(true);
    $("events").replaceChildren();
    $("results").hidden = $("download").hidden = true;
    $("title").textContent = topic;
    $("tag").textContent = "LIVE RESEARCH";
    $("hyp").textContent = "Starting study…";
    status.textContent = "Starting study…";
    try {
      worker ??= new Worker("./worker.js");
      timer = setTimeout(
        () => failed("The request timed out. Please try again."),
        90000,
      );
      worker.onerror = () =>
        failed("Could not load the browser engine. Refresh and try again.");
      worker.onmessage = ({ data }) => {
        if (data.error || data.study?.error)
          return failed(data.error || data.study.error);
        if (!data.study) {
          log(data);
          $("hyp").textContent = status.textContent = data.note;
          return;
        }
        clearTimeout(timer);
        busy(false);
        status.textContent = "Study ready";
        remember(data.study);
        try {
          sessionStorage.setItem(
            "aether:studies",
            JSON.stringify([...saved.values()]),
          );
        } catch {
          status.textContent =
            "Study ready. Export before refreshing this page.";
        }
        render(data.study);
      };
      worker.postMessage({
        id: crypto.randomUUID(),
        plan,
        date: new Date().toISOString(),
      });
    } catch (e) {
      failed(e.message);
    }
  }
  source.onchange = change;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (source.selectedIndex === 1) return run();
    busy(true);
    history.value = "";
    $("download").removeAttribute("download");
    $("title").textContent = "Information retrieval";
    try {
      await demo();
    } catch (e) {
      fail(e);
    } finally {
      busy(false);
    }
  };
  source.selectedIndex = location.hash === "#demo" ? 0 : 1;
  change();
  if (!source.selectedIndex) form.requestSubmit();
  else {
    $("title").textContent = "Explore arXiv";
    $("tag").textContent = "LIVE RESEARCH";
    $("hyp").textContent =
      "Enter a topic to find papers, read matching excerpts and compare retrieval methods. Or try an example below.";
    const examples = add($("hyp").parentElement, "div", "");
    examples.id = "liveExamples";
    $("hyp").after(examples);
    for (const topic of [
      "Graph neural networks",
      "Machine translation",
      "Solar cells",
    ]) {
      const button = add(examples, "button", topic);
      button.onclick = () => {
        source.selectedIndex = 1;
        change();
        $("topic").value = topic;
        form.requestSubmit();
      };
    }
    form.addEventListener("submit", () => examples.remove(), { once: true });
  }
}
