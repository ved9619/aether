{
  const el = (id) => document.getElementById(id);
  const lab = document.querySelector("main");
  const panel = el("explore");
  const input = el("query");
  let ranker,
    current,
    count = 40;
  const picker = el("searchCorpus");
  window.addEventListener("corpus", ({ detail }) => {
    current = detail;
    picker.hidden = false;
    picker.options[0].textContent = "Study · " + detail.title;
    picker.selectedIndex = 0;
    input.value = detail.title;
    ranker = null;
    if (!panel.hidden) switchView();
  });
  picker.onchange = () => {
    ranker = null;
    switchView();
  };
  function showResults() {
    if (!ranker) return;
    const sort = el("sort").value;
    const hits = ranker(input.value)
      .filter(
        (x) => x.matches.length && (!el("allTerms").checked || x.complete),
      )
      .sort((a, b) => a.ranks[sort] - b.ranks[sort]);
    const list = el("hits");
    list.replaceChildren();
    el("summary").textContent = hits.length
      ? hits.length + " of " + count + " papers matched · sorted by " + sort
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
        const base = await api(
          document.documentElement.dataset.demo ? "./index.json" : "/corpus",
        );
        if (current && !picker.selectedIndex) base.papers = current.data.papers;
        count = base.papers.length;
        el("corpusLabel").textContent =
          "SEARCH PLAYGROUND · " + count + " ARXIV PAPERS";
        ranker = createRanker(base);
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
