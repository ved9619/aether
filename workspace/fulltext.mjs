// Download only public repository documents, without cookies or a referrer.
const repositories = new Set([
  "arxiv.org",
  "export.arxiv.org",
  "aclanthology.org",
  "openaccess.thecvf.com",
  "proceedings.mlr.press",
  "papers.nips.cc",
  "proceedings.neurips.cc",
  "jmlr.org",
  "www.jmlr.org",
  "openreview.net",
  "zenodo.org",
  "www.biorxiv.org",
  "www.medrxiv.org",
  "journals.plos.org",
  "www.frontiersin.org",
  "www.nature.com",
  "www.mdpi.com",
  "link.springer.com",
  "hal.science",
  "europepmc.org",
]);
export function locations(x) {
  const pmcid = x.ids?.pmcid?.match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  const pdfs = [];
  for (const loc of x.locations || []) {
    if (!loc.is_oa || !loc.pdf_url) continue;
    try {
      const u = new URL(loc.pdf_url);
      if (
        u.protocol !== "https:" ||
        u.port ||
        u.username ||
        u.password ||
        !repositories.has(u.hostname)
      )
        continue;
      if (u.hostname === "arxiv.org")
        u.pathname = u.pathname.replace(/\.pdf$/i, "");
      pdfs.push(u.href);
    } catch {}
  }
  return { pmcid: pmcid ? "PMC" + pmcid : null, pdfs: [...new Set(pdfs)] };
}
async function bytes(url, signal, limit) {
  const r = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (!r.ok || !r.body) throw Error("Unavailable");
  const reader = r.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    if (Number(r.headers.get("Content-Length")) > limit)
      throw Error("Too large");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw Error("Too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
const compact = (t) => t.replace(/\s+/g, " ").trim();
export function article(xml, doi) {
  if (/<!ENTITY/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const meta = doc.querySelector("article > front > article-meta");
  const id = meta
    ?.querySelector('article-id[pub-id-type="doi"]')
    ?.textContent.trim()
    .toLowerCase();
  const body = doc.querySelector("article > body");
  if (
    !body ||
    id !== doi ||
    doc.querySelector("parsererror") ||
    doc.documentElement.getAttribute("article-type") === "retraction"
  )
    return null;
  const pages = [],
    labels = [];
  function group(label, lines) {
    if (!lines.length) return;
    pages.push(lines.join("\n"));
    labels.push(label);
  }
  const paras = (node) =>
    Array.from(node.querySelectorAll("p"), (p) =>
      compact(p.textContent),
    ).filter(Boolean);
  const abstract = meta.querySelector("abstract");
  if (abstract) group("Abstract", paras(abstract));
  const start = pages.length;
  let section = "",
    lines = [];
  for (const p of body.querySelectorAll("p")) {
    if (p.closest("ref-list,table-wrap,fig,supplementary-material,fn-group"))
      continue;
    const title = p.closest("sec")?.querySelector(":scope > title");
    const label = title ? compact(title.textContent) : "Article body";
    if (section !== label) {
      group(section, lines);
      section = label;
      lines = [];
    }
    const text = compact(p.textContent);
    if (text) lines.push(text);
  }
  group(section, lines);
  if (pages.slice(start).join("").length < 300) return null;
  return { pages, labels, provider: "Europe PMC", kind: "article" };
}
const norm = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "");
export function matchesTitle(text, title) {
  const key = norm(title);
  return key.length >= 8 && norm(text.slice(0, 6000)).includes(key);
}
async function pdfPaper(data, source, signal) {
  if (!new TextDecoder().decode(data.slice(0, 1024)).includes("%PDF-"))
    return null;
  const pdf = await import("./pdf/pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./pdf/pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  const task = pdf.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const cancel = () => task.destroy().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 200) return null;
    const pages = [];
    let length = 0,
      refs = false;
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal.aborted) return null;
      const pg = await doc.getPage(n);
      const content = await pg.getTextContent();
      let text = content.items
        .map((t) => (t.str || "") + (t.hasEOL ? "\n" : " "))
        .join("");
      pg.cleanup();
      if (n === 1 && !matchesTitle(text, source.title)) return null;
      if (n > 1 && n >= doc.numPages * 0.4) {
        const end = text.search(
          /(^|\n)\s*(?:\d+\.?\s*)?(?:references|bibliography)\s*\n/i,
        );
        if (end >= 0) {
          text = text.slice(0, end);
          refs = true;
        }
      }
      text = compact(text.replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1"));
      length += text.length;
      if (length > 2000000) return null;
      pages.push(text);
      if (refs) break;
    }
    if (length < 1000 || !pages.slice(1).some((t) => t.length > 200))
      return null;
    return { pages, kind: "pdf", file: true, provider: "PDF" };
  } finally {
    signal.removeEventListener("abort", cancel);
    await task.destroy().catch(() => {});
  }
}
export async function readOpenPaper(source, links, signal) {
  const arxiv = source.id.match(/^10\.48550\/arxiv\.(\d{4}\.\d{4,5})$/i)?.[1];
  const urls = new Set(links.pdfs || []);
  if (arxiv) urls.add("https://arxiv.org/pdf/" + arxiv);
  if (/^PMC\d+$/.test(links.pmcid)) {
    const url =
      "https://www.ebi.ac.uk/europepmc/webservices/rest/" +
      links.pmcid +
      "/fullTextXML?format=xml";
    try {
      const found = article(
        new TextDecoder().decode(await bytes(url, signal, 10e6)),
        source.id,
      );
      if (found)
        return {
          ...found,
          link: "https://europepmc.org/articles/" + links.pmcid,
        };
    } catch {}
  }
  for (const link of [...urls].slice(0, 3)) {
    if (signal.aborted) break;
    try {
      const found = await pdfPaper(
        await bytes(link, signal, 25e6),
        source,
        signal,
      );
      if (found) return { ...found, link };
    } catch {}
  }
  return null;
}
