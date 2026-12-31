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
  "www.rips-irsp.com",
  "rips-irsp.com",
  "dipot.ulb.ac.be",
  "www.tandfonline.com",
  "link.springer.com",
  "hal.science",
  "europepmc.org",
]);
export function locations(x) {
  const pmcid = x.ids?.pmcid?.match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  const pdfs = [];
  for (const loc of [x.best_oa_location, ...(x.locations || [])]) {
    if (!loc?.is_oa) continue;
    const candidate = loc.pdf_url || loc.landing_page_url;
    if (!candidate) continue;
    try {
      const u = new URL(candidate);
      if (u.hostname === "arxiv.org" && /^\/abs\/\d{4}\.\d{4,5}(v\d+)?$/.test(u.pathname))
        u.pathname = u.pathname.replace("/abs/", "/pdf/");
      else if (!loc.pdf_url && !/\.pdf$/i.test(u.pathname)) continue;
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
export function article(xml, doi, pmcid) {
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
    (!doi && !pmcid) ||
    (doi && id !== doi) ||
    (pmcid &&
      meta
        ?.querySelector('article-id[pub-id-type="pmcid"]')
        ?.textContent.trim() !== pmcid) ||
    doc.querySelector("parsererror") ||
    meta?.closest("article")?.getAttribute("article-type") === "retraction"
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
export async function ncbiRecord(pmcid, signal, full, doi = "") {
  if (!/^PMC\d+$/.test(pmcid)) return null;
  const endpoint =
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=" +
    pmcid.slice(3) +
    "&retmode=xml";
  const xml = new TextDecoder().decode(await bytes(endpoint, signal, 10e6));
  if (/<!ENTITY/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const meta = doc.querySelector("article > front > article-meta");
  const get = (selector) => meta?.querySelector(selector)?.textContent.trim();
  const id = get('article-id[pub-id-type="doi"]')?.toLowerCase() || "";
  if (
    doc.querySelector("parsererror") ||
    get('article-id[pub-id-type="pmcid"]') !== pmcid ||
    (doi && id !== doi) ||
    meta.closest("article").getAttribute("article-type") === "retraction"
  )
    return null;
  const title = get("article-title");
  if (!title) return null;
  const authors = Array.from(
    meta.querySelectorAll('contrib[contrib-type="author"] surname'),
    (e) => e.textContent.trim(),
  );
  const abstract = compact(get("abstract") || "");
  const body = full && article(xml, id, pmcid);
  return {
    id,
    title,
    authors,
    year: get("pub-date year"),
    provider: "NCBI",
    recordURL: "https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/",
    pages: abstract ? [abstract] : [],
    issue: body || abstract ? "" : "No readable text",
    ...(body
      ? {
          ...body,
          provider: "NCBI",
          link: "https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/",
        }
      : {}),
  };
}
export async function readOpenPaper(source, links, signal) {
  const arxiv = source.id.match(/^10\.48550\/arxiv\.(\d{4}\.\d{4,5})$/i)?.[1];
  const urls = new Set(links.pdfs || []);
  if (arxiv) urls.add("https://arxiv.org/pdf/" + arxiv);
  if (/^PMC\d+$/.test(links.pmcid)) {
    const id = links.pmcid;
    const version = id + ".1";
    const mirrors = [
      ["Europe PMC", "https://www.ebi.ac.uk/europepmc/webservices/rest/" + id + "/fullTextXML?format=xml"],
      ["PMC Open Access", "https://pmc-oa-opendata.s3.amazonaws.com/" + version + "/" + version + ".xml"],
    ];
    // Give each mirror its own budget. Require the requested DOI in the body metadata.
    if (source.id && !signal.aborted) {
      const stop = new AbortController();
      try {
        return await Promise.any(mirrors.map(async ([provider, url]) => {
          const child = AbortSignal.any([signal, stop.signal, AbortSignal.timeout(7000)]);
          const data = await bytes(url, child, 10e6);
          const found = article(new TextDecoder().decode(data), source.id);
          if (!found) throw Error("Unverified article");
          return { ...found, provider, link: "https://pmc.ncbi.nlm.nih.gov/articles/" + id + "/" };
        }));
      } catch { /* Try NCBI and then the indexed PDFs. */ }
      finally { stop.abort(); }
    }
    if (source.id && !signal.aborted) {
      try {
        const paper = await ncbiRecord(id, AbortSignal.any([signal, AbortSignal.timeout(6000)]), true, source.id);
        if (paper?.kind) {
          const { pages, labels, kind, provider, link } = paper;
          return { pages, labels, kind, provider, link };
        }
      } catch {}
    }
  }
  for (const link of [...urls].slice(0, 3)) {
    if (signal.aborted) break;
    try {
      const found = await pdfPaper(
        await bytes(link, AbortSignal.any([signal, AbortSignal.timeout(12000)]), 25e6),
        source,
        signal,
      );
      if (found) return { ...found, link };
    } catch {}
  }
  return null;
}
