{
  const el = (id) => document.getElementById(id);
  const lab = document.querySelector("main");
  const panel = el("explore");
  const input = el("query");
  let ranker;
  function showResults() {
    if (!ranker) return;
    const sort = el("sort").value;
    const hits = ranker(input.value)
      .filter((x) => x.matches.length && (!el("allTerms").checked || x.complete))
      .sort((a, b) => a.ranks[sort] - b.ranks[sort]);
    const list = el("hits");
    list.replaceChildren();
    el("summary").textContent = hits.length
      ? hits.length + " of 40 papers matched · sorted by " + sort
      : "No matching terms. Try “neural retrieval” or “language models”.";
    for (const hit of hits) {
      const row = add(list, "div", "");
      const info = add(row, "div", "");
      const link = add(info, "a", hit.title + " ↗");
      link.href = "https://arxiv.org/abs/" + hit.id;
      link.target = "_blank";
      link.rel = "noopener";
      add(
        info,
        "p",
        hit.year +
          "  ·  " +
          hit.matches.map(([t, f]) => t + " × " + f).join("  ·  "),
      );
      for (const method of ["BM25", "TF-IDF", "Overlap"]) {
        const cell = add(row, "div", "");
        cell.classList.toggle("selected", method === sort);
        add(cell, "small", method);
        add(cell, "b", "#" + hit.ranks[method]);
        add(
          cell,
          "span",
          method === "Overlap"
            ? hit.scores[method]
            : hit.scores[method].toFixed(3),
        );
      }
    }
  }
  async function switchView() {
    const search = location.hash === "#search";
    lab.hidden = search;
    panel.hidden = !search;
    el("views").textContent = search ? "← Experiments" : "Search papers ↗";
    el("views").href = search ? "#experiments" : "#search";
    if (!search) return;
    if (!ranker) {
      try {
        ranker = createRanker(
          await api(
            document.documentElement.dataset.demo ? "./index.json" : "/corpus",
          ),
        );
      } catch {
        el("summary").textContent =
          "Could not load the frozen corpus. Refresh to retry.";
        return;
      }
    }
    showResults();
  }
  input.oninput = showResults;
  el("allTerms").onchange = showResults;
  el("sort").onchange = showResults;
  for (const btn of document.querySelectorAll("#examples button"))
    btn.onclick = () => {
      input.value = btn.textContent;
      showResults();
    };
  window.addEventListener("hashchange", switchView);
  switchView();
}
