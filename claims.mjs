// Keep displayed evidence verbatim. Expand count units only for comparison.
const stop = new Set(
  "a an the to of and or for it as is was were at in by from with on are have has had that this these there using study paper showed found results after during both much also can could would should".split(
    " ",
  ),
);
// Group inflections for retrieval only. The model still reads the verbatim text.
const roots = new Map();
for (const group of [
  "evaluate evaluated evaluating evaluation evaluations assessed assess tested testing",
  "optimization optimise optimize optimized optimised optimizing",
  "increase increases increased increasing rose rise risen grew",
  "decrease decreases decreased decreasing fell fall declined reduced reduction",
  "train training trained",
  "parallel parallelism parallelize parallelized parallelization parallelizable",
  "recurrence recurrent",
  "convolution convolutions convolutional",
  "easy easier easily",
  "deep deeper deepest depth",
  "learn learns learning learned learnt",
  "associate associated association associations linked correlated correlation",
  "compare compared comparing comparison",
  "perform performed performance",
  "pretrain pretraining pretrained",
  "participant participants subject subjects",
  "report reported reporting reports",
  "receive received receiving",
  "use used uses using",
]) {
  const forms = group.split(" ");
  for (const token of forms) roots.set(token, forms[0]);
}
// Expand magnitude suffixes only in count contexts. Do not convert
// measurements like 5 M solutions or identifiers like GPT-3.
export function expandCounts(text) {
  return text.replace(/\b(\d+(?:\.\d+)?)([MBK])(?=\s+(?:parameters|users|people|examples|records|participants|tokens|samples|images|words|documents|accounts)\b)/g,
    (_, value, unit) => value + " " + ({M:"million",B:"billion",K:"thousand"})[unit]);
}
const words = (text) =>
  new Set(
    (
      expandCounts(text)
        .toLowerCase()
        .replace(/\bpre[- ]train/g, "pretrain")
        .match(/[\p{L}\p{N}]+/gu) || []
    )
      .filter((x) => !stop.has(x))
      .map((x) => roots.get(x) || (x.length > 4 ? x.replace(/s$/, "") : x)),
  );
const normalize = (t) =>
  t
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "")
    .trim();
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "sentence" })
    : null;
function sentences(text) {
  return text
    .split(/\n+/)
    .flatMap((line) =>
      segmenter
        ? Array.from(segmenter.segment(line), (s) => s.segment)
        : line.split(/(?<=[.!?])\s+/),
    )
    .map((x) => x.trim())
    .filter(Boolean);
}
const statistics = new WeakMap();
export function indexSources(sources) {
  const rows = [];
  sources.forEach((s, i) =>
    s.pages.forEach((page, n) => {
      for (const line of sentences(page)) {
        for (let start = 0; start < line.length; start += 600) {
          const text = line.slice(start, start + 660);
          rows.push({
            text,
            source: i,
            page: n + 1,
            keys: words(text),
            fragment: line.length > 660,
          });
          if (start + 660 >= line.length) break;
        }
      }
    }),
  );
  // Binary term frequencies prevent keyword repetition dominating short passages.
  const stats = sources.map(() => ({ n: 0, length: 0, df: new Map() }));
  for (const row of rows) {
    const stat = stats[row.source];
    stat.n++;
    stat.length += row.keys.size;
    for (const key of row.keys) stat.df.set(key, (stat.df.get(key) || 0) + 1);
  }
  statistics.set(rows, stats);
  return rows;
}
// Context windows are additional candidates only. Preserve exact offsets so
// a combined quote cannot silently cross a section, page or paragraph.
export function abstractWindows(claim, sources) {
  if (claim.multiple || claim.uncited || !claim.candidates?.length) return [];
  const first = claim.candidates[0];
  const source = sources[first.source];
  if (!source?.auto || source.kind || source.pages.length !== 1) return [];
  const page = source.pages[0];
  const query = words(claim.clean);
  const result = [];
  for (const paragraph of page.split(/\n+/)) {
    let prev, start, offset = 0;
    for (const line of sentences(paragraph)) {
      const at = paragraph.indexOf(line, offset);
      if (at < 0) break;
      offset = at + line.length;
      const terms = words(line);
      const overlap = [...query].filter(k => terms.has(k)).length;
      if (prev && offset - start <= 650) {
        const text = paragraph.slice(start, offset);
        const keys = words(text);
        const common = [...query].filter(k => keys.has(k)).length;
        if (common >= 2 && common > prev && common > overlap)
          result.push({text, common, coverage:common / query.size, page:1,
            source:first.source, window:true, fragment:false, exact:false});
      }
      prev = overlap;
      start = at;
    }
  }
  return result.sort((a,b) => b.common - a.common).slice(0, 3);
}
export function splitEssay(text) {
  // Ignore a standalone title-case heading, never a cited or punctuated claim.
  const first = text.trim().match(/^([^\n]+)\n\s*\n(?=\S)/);
  if (first && /^(?:[A-Z][a-zA-Z-]*|\b(?:a|an|and|of|in|on|to|for|the)\b)(?: +(?:[A-Z][a-zA-Z-]*|a|an|and|of|in|on|to|for|the)){1,13}$/.test(first[1]))
    text = text.trim().slice(first[0].length);
  return sentences(
    text
      .trim()
      .replace(/([.!?])\s+(\[[\d,\s–-]+\])(?=\s|$)/g, " $2$1")
      .split(/^\s*(?:references|bibliography|works cited)\s*:?\s*$/im)[0],
  ).filter((line) => /[\p{L}\p{N}]/u.test(line));
}
export function findClaim(raw, rows, sources, semantic = false, limit = 8) {
  const refs = [...raw.matchAll(/\[([\d,\s–-]+)\]/g)];
  const ids = refs.flatMap((m) =>
    m[1].split(",").flatMap((part) => {
      const [a, b] = part.split(/[–-]/).map(Number);
      if (b !== undefined && (b < a || b - a > sources.length)) return [-1];
      return Array.from({ length: (b ?? a) - a + 1 }, (_, n) =>
        sources.findIndex((s, i) => (s.number ?? i + 1) === a + n),
      );
    }),
  );
  const authorRefs = [...raw.matchAll(/\(([^()]*?\b(?:19|20)\d{2}[a-z]?)\)/gi)];
  for (const ref of authorRefs) {
    for (const part of ref[1].split(";")) {
      const year = part.match(/\d{4}/)?.[0];
      const author = /^\d{4}[a-z]?$/i.test(part.trim())
        ? raw
            .slice(0, ref.index)
            .trim()
            .replace(/ et al\.$/i, "")
            .split(/\s+/)
            .at(-1) || ""
        : part;
      const candidates = sources
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => {
          const family = s.authors?.[0]?.split(",")[0]?.split(" ").at(-1);
          return (
            family &&
            String(s.year) === year &&
            words(author).has([...words(family)][0])
          );
        });
      ids.push(candidates.length === 1 ? candidates[0].i : -1);
    }
  }
  const clean = [...refs, ...authorRefs]
    .reduce((t, m) => t.replace(m[0], ""), raw)
    .replace(/\b(?:introduced|proposed|developed) by [A-Z][\p{L}'-]+ et al\.\s{2,}/gu,
      phrase => authorRefs.length && ids.length && ids.every(id => id >= 0 && id === ids[0]) ? " " : phrase)
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
  const keys = words(clean);
  const base = { raw, clean, hits: [], multiple: new Set(ids).size > 1 };
  if (ids.some((i) => !sources[i]))
    return {
      ...base,
      unavailable: true,
      reason:
        "Citation could not be mapped. Check the source numbers or author and year.",
    };
  const blocked = ids.map((i) => sources[i]).find((s) => s.issue);
  if (blocked)
    return {
      ...base,
      unavailable: true,
      reason: "Reference [" + blocked.number + "] · " + blocked.issue,
    };
  base.uncited = !ids.length && sources.some((s) => s.auto);
  if (keys.size < 2 || clean.length > 650)
    return {
      ...base,
      reason: "Use a complete, shorter sentence for this check.",
    };
  const hits = [];
  const anchors = /\b(only|exclusively|solely)\b/i.test(clean) ? [...new Set(clean.match(/\b[A-Z][\p{L}]{4,}\b/gu) || [])]
    .filter(t => !clean.startsWith(t) && !/^[A-Z]+$/.test(t)) : [];
  for (const row of rows) {
    if (ids.length && !ids.includes(row.source)) continue;
    const stat = statistics.get(rows)?.[row.source];
    let common = 0, weight = 0;
    for (const k of keys) if (row.keys.has(k)) {
      common++;
      if (stat) weight += Math.log((stat.n + 1) / (stat.df.get(k) + 0.5));
    }
    const bm25 = stat && weight ? weight * 2.2 /
      (1 + 1.2 * (0.25 + 0.75 * row.keys.size * stat.n / stat.length)) : 0;
    const exact = !row.fragment && normalize(row.text) === normalize(clean);
    const coverage = common / keys.size;
    if (base.uncited && !exact && (common < 3 || coverage < 0.55)) continue;
    if (
      !exact &&
      (common < 2 || coverage < 0.25) &&
      !(
        semantic &&
        !base.multiple &&
        !base.uncited &&
        (common || (stat?.n ?? rows.length) <= 40)
      )
    )
      continue;
    const { text, source, page, fragment } = row;
    const anchor = anchors.some(t => row.keys.has(t.toLowerCase()));
    hits.push({
      anchor,
      bm25,
      source,
      page,
      text,
      exact,
      coverage,
      common,
      fragment,
      score: exact ? 2 : (anchor ? 0.3 : 0) + coverage + (0.2 * common) / row.keys.size,
    });
  }
  hits.sort((a, b) => b.score - a.score);
  // Reciprocal rank fusion changes retrieval only, never NLI confidence.
  let candidates;
  if (semantic) {
    const ranks = new Map([...hits].sort((a,b) => b.bm25 - a.bm25).map((h,i) => [h,i]));
    const fused = new Map(hits.map((h,i) => [h, (i === 0 ? 1 : 0) +
      1 / (12 + i) + 1.2 / (12 + ranks.get(h))]));
    candidates = [...hits].sort((a,b) => fused.get(b) - fused.get(a)).slice(0, limit);
  }
  const lexical = hits.filter(
    (h) => h.exact || (h.common >= 2 && h.coverage >= 0.25),
  );
  return {
    ...base,
    candidates,
    hits: lexical.slice(0, 3),
    reason: lexical.length
      ? ""
      : "No close passage in the selected text. Check the source or try its full text.",
  };
}
// Compare a single explicit count only when the surrounding statement agrees.
// Keep percentages, ranges and unrelated measurements in manual review.
const smallCounts = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
function countText(text) {
  return text.replace(/\b[a-z]+\b/gi, (word) => {
    const n = smallCounts.indexOf(word.toLowerCase());
    return n < 0 ? word : String(n);
  });
}
// Prefer a passage naming the same subject and counted object even if
// the source and essay disagree on the count.
export function countEvidence(clean, text) {
  const frame = /\b([a-z]{3,}) (?:consists? of|consisted of|contains?|contained|has|had|(?:is|was) (?:made up|composed) of) (?:a stack of )?(?:[a-z] = )?(\d+) ((?:[a-z-]+ ){0,2}[a-z-]+)$/;
  const a = countText(normalize(clean)).match(frame);
  const b = countText(normalize(text)).match(frame);
  if (!a || !b || a[1] !== b[1] || a[3] !== b[3] || a[2] === b[2]) return;
  return { level: "conflict", reason: "Check the " + a[1] + " count. Your sentence says " +
    a[2] + " " + a[3] + ". The passage says " + b[2] + "." };
}
function countFrame(text) {
  const line = normalize(text).replace(/\b[a-z]\s*=\s*(?=\d)/g, "");
  const match = line.match(/^([^\d%]+ )([1-9]\d*) ([a-z][a-z -]*)$/);
  if (
    !match ||
    /\b(?:roughly|nearly|around|minimum|maximum|at most|more|less|about|over|under|approximately|at least|up to|not|than|or|between|may|might)\b/.test(
      line,
    )
  )
    return;
  return { prefix: match[1], value: match[2], unit: match[3] };
}

function directEvidence(clean, text) {
  const claim = countFrame(clean);
  if (!claim) return;
  const passage = normalize(text);
  // PDF extractors sometimes prepend a section number and heading.
  const start = passage.lastIndexOf(claim.prefix);
  if (
    start >= 0 &&
    (!start || /^\d[\d.]* [^.!?]+: $/.test(passage.slice(0, start)))
  ) {
    const source = countFrame(passage.slice(start));
    if (
      source &&
      source.prefix === claim.prefix &&
      source.unit === claim.unit &&
      source.value !== claim.value
    )
      return {
        level: "contradicted",
        reason: `Your sentence says ${claim.value} ${claim.unit}. The source says ${source.value} ${source.unit}.`,
      };
  }
}

function evaluationEvidence(clean, text) {
  const task = normalize(clean).match(
    /^(?:(?:the authors|we) (?:tested|evaluated|assessed) (?:the|their) model|the model was (?:tested|evaluated|assessed)) on ((?:two|three|four|five|six|seven|eight|nine|ten|[1-9]\d*) (?:[a-z-]+ ){1,5}(?:tasks|benchmarks|datasets))$/,
  )?.[1];
  if (!task) return;
  const source = normalize(text);
  const prefix = "experiments on " + task + " ";
  if (
    source.startsWith(prefix) &&
    /^(?:show|showed|demonstrate|demonstrated) (?:that )?(?:these|our|the|this) models?\b/.test(
      source.slice(prefix.length),
    )
  )
    return {
      level: "match",
      reason: `The source reports experiments on ${task}. This supports the evaluation described in your sentence.`,
    };
}

// Only promote an alternative if it could independently pass the same safeguards.
function strongEvidence(hit) {
  if (hit.fragment) return false;
  if (hit.deep) {
    // Similarity alone cannot establish entailment. In deep mode require
    // agreement on meaning, and stronger inference for weaker retrieval.
    return (
      (hit.similarity >= 0.7 && hit.support >= 0.88 && hit.common >= 6 &&
        hit.contradiction < 0.02 && /\d/.test(hit.text)) ||
      (hit.similarity >= 0.82 && hit.support >= 0.85 && hit.common >= 5) ||
      (hit.similarity >= 0.57 && hit.support >= 0.975 && hit.common >= 4) ||
      (hit.similarity >= 0.72 && hit.support >= 0.9) ||
      (hit.similarity >= 0.6 && hit.support >= 0.97 && hit.common >= 2) ||
      (hit.similarity == null && hit.support >= 0.97 && hit.coverage >= 0.65)
    );
  }
  if (!(hit.support >= 0.9)) return false;
  // A long paraphrase can contain many extra words. Require multiple shared
  // content terms plus stronger inference before accepting lower overlap.
  return (
    (hit.similarity >= 0.63 && hit.common >= 2 && hit.support >= 0.95) ||
    hit.coverage >= 0.55 ||
    (hit.common >= 5 && hit.coverage >= 0.45 && hit.support >= 0.95)
  );
}
// A named system and a comparison group may have different sizes.
// Require a directly bound quantity and corroboration from a second passage.
function namedQuantity(claim, best) {
  const frame = normalize(claim.clean).match(/^([a-z][\w-]{1,30}) (?:has|had|contains|contained) (\d+(?:\.\d+)? (?:million|billion|thousand|trillion)) ([a-z]{3,})s$/);
  if (!frame || !best.deep || best.fragment || best.window ||
      !(best.support >= 0.9 && best.contradiction < 0.03)) return;
  const [,name,value,unit] = frame;
  if (!/\d/.test(name)) return;
  const direct = normalize(best.text).replace(/\b([a-z]+) \1\b/g,"$1");
  if (!direct.includes("the " + value + " " + unit + " " + name + " ") ||
      /\b(no|not|never|without|unlike|hypothetical|would|could|might|incorrect\w*)\b/.test(direct)) return;
  const confirm = claim.hits.find(h => h.source === best.source && h.page !== best.page &&
    !h.fragment && !h.window && h.text !== best.text && h.support >= 0.9 && h.contradiction < 0.03 &&
    normalize(h.text).split(/[^a-z0-9_-]/).includes(name) &&
    new RegExp("\\b" + value.replace(".", "\\.") + " " + unit + "s?\\b").test(normalize(h.text)));
  if (!confirm) return;
  const conflicts = claim.hits.filter(h => h.contradiction >= 0.7);
  if (conflicts.some(h => {
    const text = normalize(h.text);
    const parts = text.split(/\b(?:compare(?:d|s)? (?:their (?:performance|results|accuracy) )?(?:with|to)|in comparison (?:with|to))\s+/);
    return parts.length !== 2 || parts[1]?.split(/ in | on | under | during /)[0] !== name || parts[0].includes(name) ||
      !/\b(?:smaller|larger|other|alternative|different)\s+\w+/.test(parts[0]) ||
      /\b(?:not|no|never|without)\b/.test(text);
  })) return;
  return {level:"match",reason:"Passage 1 gives the count for the named system. Passage " +
    (claim.hits.indexOf(confirm)+1) + " also reports this quantity. Check the comparison groups separately."};
}
function competingEvidence(claim, best) {
  return claim.hits.some(
    (h) =>
      h.contradiction >= 0.7 && !(best.paired && h.contrastChecked) &&
      !(best.secondSupport >= 0.5 && h.secondContradiction < 0.08 &&
        h.common < best.common && h.similarity < best.similarity) &&
      !(
        best.similarity > 0.65 &&
        h.similarity < best.similarity -
          (best.deep && best.support >= 0.98 && best.similarity >= 0.8 ? 0.12 : 0.2) &&
        h.coverage < best.coverage
      ),
  );
}
export function rerank(claim) {
  const top = claim.hits[0];
  if (
    !top ||
    top.exact ||
    claim.multiple ||
    claim.uncited ||
    directEvidence(claim.clean, top.text) ||
    countEvidence(claim.clean, top.text) ||
    evaluationEvidence(claim.clean, top.text)
  )
    return;
  const rank = (h) => h.support * 0.75 + h.coverage * 0.25;
  const candidates = claim.hits.filter(
    (h) =>
      strongEvidence(h) &&
      !competingEvidence(claim, h) &&
      verdict({ ...claim, hits: [h] }).level === "match",
  );
  const best = candidates.sort((a, b) => rank(b) - rank(a))[0];
  if (best && best !== top)
    claim.hits = [best, ...claim.hits.filter((h) => h !== best)];
}
// A sentence can contain all the right numbers but attach them to the wrong
// groups. Compare labels in the short span following each quantity.
function swappedQuantities(claim, passage) {
  const groups = (t) =>
    Array.from(t.matchAll(/\b(\d[\d,]*(?:\.\d+)?)\s+([^\d.;:]+)/g), (m) => ({
      value: m[1].replaceAll(",", ""),
      terms: words(m[2].split(/\s+/).slice(0, 4).join(" ")),
    }));
  const stated = groups(claim),
    evidence = groups(passage);
  if (stated.length < 2 || evidence.length < 2) return false;
  return stated.some((s) => {
    const overlap = (e) => [...s.terms].some((t) => e.terms.has(t));
    return (
      evidence.some((e) => e.value === s.value) &&
      !evidence.some((e) => e.value === s.value && overlap(e)) &&
      evidence.some((e) => e.value !== s.value && overlap(e))
    );
  });
}
// Only split explicit independent clauses. Never promote a whole claim from a part.
export function clauses(text) {
  const parts = text.split(/;\s+|,\s+(?:and|but|whereas|while)\s+/i);
  return parts.length === 2 && parts.every(t =>
    words(t).size >= 3 && /\b(?:is|are|was|were|has|have|had|\w{3,}ed)\b/i.test(t))
    ? parts : [];
}
export function verdict(claim) {
  const result = wholeVerdict(claim);
  if (result.level !== "review" || claim.multiple) return result;
  const parts = clauses(claim.clean);
  if (parts.length) {
    const matches = parts.map(t => claim.hits.find(h =>
      !h.fragment && normalize(h.text) === normalize(t)));
    if (matches.filter(Boolean).length === 1) {
      const i = matches.findIndex(Boolean);
      return {level:"partial", reason:"The source contains “" + parts[i] +
        "”. Check the remaining statement separately: “" + parts[1-i] + "”."};
    }
  }
  return result;
}
function wholeVerdict(claim) {
  if (claim.unavailable) return { level: "unavailable", reason: claim.reason };
  if (claim.uncited)
    return {
      level: "uncited",
      reason:
        "No inline citation was mapped. Add [1] or an author and year to identify the source. Any excerpts below are suggestions only.",
    };
  if (!claim.hits.length) return { level: "missing", reason: claim.reason };
  const best = claim.hits[0];
  const unsure = (reason) => ({ level: "review", reason });
  if (claim.multiple)
    return unsure("Several references cited. Review each source separately.");
  if (best.exact)
    return {
      level: "match",
      reason: "Same sentence in the source. Check the surrounding context.",
    };
  if (!best.fragment) {
    const count = directEvidence(claim.clean, best.text);
    if (count) return count;
    const difference = countEvidence(claim.clean, best.text);
    if (difference) return difference;
    const evaluation = evaluationEvidence(claim.clean, best.text);
    if (evaluation && !claim.hits.some((h) => h.contradiction >= 0.7))
      return evaluation;
  }
  const numbers = (t) =>
    t.replace(/(\d)\s+%/g, "$1%").match(/[-+]?\d+(?:[.,]\d+)*%?/g) || [];
  const neg = (t) =>
    /\b(no|never|not(?! only\b)|lack(?:s|ed|ing)?|omit(?:s|ted|ting)?|non[- ]?(?:significant|randomi[sz]ed|randomi[sz]ation)|without|neither|none|cannot|failed to|(?<!^)rather than|(?:fish|pain|odor|speech|sugar|home|job|child|caregiver)less)\b|n['’]t\b/i.test(
      t,
    );
  // The same sentence often reports a mean and its dispersion.
  // A value occurring anywhere in the passage is insufficient.
  const dispersion = /\b(?:standard deviation|SD|standard error|SE)\b/i;
  if (dispersion.test(claim.clean) && numbers(claim.clean).length) {
    const label = claim.clean.match(dispersion)[0].toLowerCase();
    const pattern = /^(sd|standard deviation)$/.test(label)
      ? /\b(?:standard deviation|SD)\b\s*(?:of|was|is|=|:)?\s*([-+]?\d+(?:[.,]\d+)*%?)/gi
      : /\b(?:standard error|SE)\b\s*(?:of|was|is|=|:)?\s*([-+]?\d+(?:[.,]\d+)*%?)/gi;
    const values = [...best.text.matchAll(pattern)].map((m) => m[1]);
    // Bind values to their labels before comparing. The mean and SD may
    // both occur in both sentences but have exchanged roles.
    const stated = [...claim.clean.matchAll(pattern)].map(m => m[1]);
    if (!stated.length && numbers(claim.clean).length === 1)
      stated.push(...numbers(claim.clean));
    if (!stated.length || stated.some(n => !values.includes(n)))
      return unsure("Check which number is the standard deviation or standard error.");
  }
  if (swappedQuantities(claim.clean, best.text))
    return unsure(
      "The quantities may refer to different groups or measures. Check each value against its label.",
    );
  const magnitudes = (t) => [...expandCounts(t).matchAll(/\b(\d+(?:\.\d+)?)\s+(thousand|million|billion|trillion)\b/gi)]
    .map(m => m[0].toLowerCase().replace(/\s+/g, " "));
  if (magnitudes(claim.clean).some(x => !magnitudes(best.text).includes(x)) && !(best.contradiction >= 0.85))
    return unsure("The quantity or its scale differs. Compare the full values and units.");
  const mismatch = numbers(claim.clean).some(
    (n) => !numbers(best.text).includes(n),
  );
  if (mismatch && best.contradiction >= 0.85)
    return {
      level: "conflict",
      reason:
        "A quantity differs and the model flags a possible contradiction. Compare the units and values in the passage.",
    };
  if (mismatch)
    return unsure("A number or percentage differs from the closest passage.");
  if (best.anchor && best.contradiction >= 0.8 &&
      /\b(?:only|exclusively|solely)\b/i.test(claim.clean) &&
      /\b(?:and|alongside|as well as)\b/i.test(best.text))
    return { level: "conflict", reason: "The claim says only one source was used. Check the additional items listed in the passage." };
  // A comparison of subgroups is unsafe if its qualifier cannot be aligned.
  const qualifier = claim.clean.match(
    /\b(?:more|less|higher|lower|greater|smaller)\s+([a-z]+ly)\b(?=\s+[a-z]+(?:ed|ing)\b)/i,
  );
  if (qualifier && !normalize(best.text).includes(qualifier[0].toLowerCase()))
    return unsure(
      "Check the subgroup comparison. The passage uses different wording for the direction or degree.",
    );
  const direction = (text) => {
    const pairs = new Map();
    for (const [, word, noun] of text
      .toLowerCase()
      .matchAll(
        /\b(higher|lower|more|less|increased|decreased|greater|smaller)\s+([a-z]{4,})/g,
      ))
      pairs.set(noun, /^(higher|more|increased|greater)$/.test(word));
    return pairs;
  };
  // Reversing both the subjects and the comparative preserves meaning.
  const comparison = (s) => s.toLowerCase().match(
    /^([\w -]+?) (?:is|was|were|are) (more|less) (\w+) than ([\w -]+?)(?:[.,]|$)/,
  );
  const a = comparison(claim.clean), b = comparison(best.text);
  const inverted = best.deep && best.support >= 0.97 && a && b &&
    a[1] === b[4] && a[4] === b[1] && a[3] === b[3] && a[2] !== b[2];
  // High similarity can survive a reversal of a single adjective.
  // A disjunction in eligibility criteria does not establish that
  // every condition must hold simultaneously.
  if (/\b(?:requir\w*|mandatory|necessary|must|need\w*)\b/i.test(claim.clean) &&
      /\bboth\b.+\band\b/i.test(claim.clean) && /\bor\b/i.test(best.text))
    return unsure("The passage lists alternatives. Check whether both conditions are required.");
  const temporalBounds = [
    [/\b(?:most recent|latest|last)\s+(?:available\s+)?(?:year|period|date|wave|survey|record|data)\b/i,
     /\b(?:more recent|newer|later|subsequent)\s+(?:available\s+)?(?:years?|periods?|dates?|waves?|surveys?|records?|data)\b/i],
    [/\b(?:earliest|first)\s+(?:available\s+)?(?:year|period|date|wave|survey|record|data)\b/i,
     /\b(?:earlier|prior|previous)\s+(?:available\s+)?(?:years?|periods?|dates?|waves?|surveys?|records?|data)\b/i],
  ];
  if (temporalBounds.some(([limit, beyond]) =>
    limit.test(best.text) && beyond.test(claim.clean)))
    return unsure("The source gives a time boundary. Check whether the claim assumes information beyond that boundary.");
  const polarities = [
    [/\binclud(?:e[ds]?|ing)\b/i, /\bexclud(?:e[ds]?|ing)\b/i],
    [/\b(enhanc\w+|increas\w+|boost\w*|rais\w+|grow\w*)\b/i,
     /\b(reduc\w+|decreas\w+|declin\w+|lower\w*|diminish\w*)\b/i],
    [/\bpositive\b/i, /\bnegative\b/i],
    [/\b(improv\w*|better)\b/i, /\b(wors\w*|deteriorat\w*)\b/i],
    [/\b(similar|homogene\w*)\b/i, /\b(maximi[sz]\w* differences|dissimilar|heterogene\w*)\b/i],
  ];
  for (const [up, down] of polarities) {
    const sign = (s) => Number(up.test(s)) - Number(down.test(s));
    if (sign(best.text) * sign(claim.clean) < 0)
      return unsure("The claim and passage use opposing descriptions. Check the direction.");
  }
  const other = direction(best.text);
  if (
    !inverted && [...direction(claim.clean)].some(
      ([k, v]) => other.has(k) && other.get(k) !== v,
    )
  )
    return unsure(
      "The direction of the comparison differs. Check which group or measure increased.",
    );
  if (
    /\bonly (?:when|if|after|for|among)\b/i.test(best.text) &&
    !/\bonly\b/i.test(claim.clean) &&
    !(best.secondSupport >= 0.6 && /\bbut not\b/i.test(claim.clean) &&
      /\bbut not\b/i.test(best.text.replace(/,/g, "")))
  )
    return unsure(
      "The source limits this finding to a particular condition. Verify that the claim preserves it.",
    );
  // Explain incomplete evidence before treating conditional wording as a reversal.
  if (/\bpower\b/i.test(claim.clean) && /\brobustness\b/i.test(best.text) &&
      !/\bpower\b/i.test(best.text))
    return unsure("The passage discusses robustness. It does not establish the claim about statistical power. Check the full paper for a power comparison.");
  const contrast = claim.clean.split(/\brather than\b/i);
  if (contrast.length === 2 && !neg(contrast[0]) && !neg(best.text))
    return unsure("Check both sides of the comparison. The closest passage may support the first part without establishing the alternative was rejected.");
  // Compare negation in the relevant clause. "Not greater than"
  // expresses an upper bound, while "whether ... or not" is conditional.
  let scoped = best.text;
  if (best.deep && best.support >= 0.95 && best.contradiction < 0.02) {
    if (/\bat most\b/i.test(claim.clean))
      scoped = scoped.replace(/\bnot (?:greater|more) than\b/gi, "at most");
    if (/\b(?:unchanged|same|unaffected)\b/i.test(claim.clean) &&
        /\bwhether\b[^.!?]*\bor not\b/i.test(scoped))
      scoped = scoped.replace(/\bor not\b/gi, "");
    const range = claim.clean.match(/\bbetween (\d+) and (\d+)\b/i);
    if (range) {
      const bands = scoped.split(/,\s*(?:and\s+)?(?=\d+\s*[-–]\s*\d+)/);
      const selected = bands.filter(t => new RegExp("\\b" + range[1] +
        "\\s*[-–]\\s*" + range[2] + "\\b").test(t));
      if (bands.length > 1 && selected.length === 1 && !neg(bands[0].split(/\d+\s*[-–]/)[0]))
        scoped = selected[0];
    }
  }
  if (
    neg(claim.clean) !== neg(
      best.deep && best.support >= 0.97
        ? scoped
            .replace(/\(\s*(?:no\s*(?:or|\/|,)\s*yes|yes\s*(?:or|\/|,)\s*no)\s*\)/gi, "")
            .replace(/\b0\s*=\s*no\s+(?=\w)/gi, "0 = ")
        : scoped,
    ) &&
    !(
      best.deep &&
      best.support >= 0.95 &&
      /\b(?:challenge[sd]?|disputes?|rejects?) the (?:idea|view|notion|assumption) that\b/i.test(
        claim.clean,
      ) &&
      neg(best.text)
    )
  )
    return unsure(
      "Negation differs. Check whether the claim reverses the finding.",
    );
  if (
    /\b(?:cause[ds]?|causing|prevents?|prevented|proves?|proven)\b/i.test(
      claim.clean,
    ) &&
    /\b(?:correlat\w*|associat\w*|observational|linked)\b/i.test(best.text)
  )
    return unsure("An association alone cannot establish cause and effect.");
  if (
    /\b(?:all|every|always|only|exclusively|entirely)\b/i.test(claim.clean) &&
    !/\b(?:all|every|always|only|exclusively|entirely)\b/i.test(best.text) &&
    !(best.contradiction >= 0.85)
  )
    return unsure(
      "The claim uses an absolute qualifier that may be stronger than the source.",
    );
  if (
    best.contradiction >= 0.85 &&
    /\b(may|might|could|possibly)\b/i.test(claim.clean)
  )
    return unsure(
      "The model is uncertain about a qualified claim. Check the original wording.",
    );
  if (best.contradiction >= 0.85)
    return {
      level: "conflict",
      reason:
        "Local AI flagged a possible contradiction. Read both passages carefully.",
    };
  // Check correlation direction independently of semantic similarity.
  const sign = (s) => {
    if (!/\bcorrelat\w*/i.test(s)) return;
    const negative = /\b(inverse|negative|negatively|inversely)\b/i.test(s);
    const positive = /\b(positive|positively)\b/i.test(s);
    if (negative !== positive) return negative ? -1 : 1;
  };
  const expected = sign(claim.clean), reported = sign(best.text);
  if (expected && reported && expected !== reported)
    return unsure("The reported correlation has the opposite direction.");
  // Neutral and contradiction are different outcomes. Only defer to
  // Base on neutral readings with substantial independent text overlap.
  const neutral = best.secondSupport >= 0.25 && best.secondContradiction < 0.03 &&
    best.support >= 0.92 && best.contradiction < 0.02 && best.coverage >= 0.55 &&
    best.similarity >= 0.72 && best.common >= 4;
  if (best.secondSupport != null && !neutral &&
      (best.secondContradiction >= 0.15 || best.secondSupport < 0.4))
    return unsure("The second model could not confirm this evidence.");
  // Evidence from both classifiers can compensate for low lexical
  // similarity. Require a strong shared vocabulary for moderate scores.
  const corroborated = !best.fragment && best.secondContradiction < 0.05 &&
    best.contradiction < 0.1 && best.common >= 3 && (
      (best.support >= 0.97 && best.secondSupport >= 0.9 && best.similarity >= 0.4) ||
      (best.support >= 0.85 && best.secondSupport >= 0.6 && best.similarity >= 0.68) ||
      (best.support >= 0.75 && best.secondSupport >= 0.5 &&
        best.similarity >= 0.8 && best.common >= 5)
    );
  const countMatch = namedQuantity(claim, best);
  if (countMatch) return countMatch;
  if (best.paired && !competingEvidence(claim, best))
    return { level: "match", reason: "The model found likely support when reading passages 1 and " +
      best.paired + " together. Check that both discuss the same result." };
  if ((strongEvidence(best) || corroborated) && !competingEvidence(claim, best))
    return {
      level: "match",
      reason:
        "Local AI found likely support in the first passage. Verify before citing.",
    };
  const percentage = claim.clean.match(/\b\d+(?:\.\d+)?%/g);
  if (percentage?.length === 1) {
    const agreeing = claim.hits.filter(h => h.source === best.source &&
      h.page === best.page && h.text.match(/\b\d+(?:\.\d+)?%/g)?.includes(percentage[0]));
    if (agreeing.length > 1)
      return unsure("Two passages on this page mention " + percentage[0] +
        ". Check what was measured and how the sample was selected.");
  }
  if (best.support != null && best.support >= 0.7 && competingEvidence(claim, best))
    return unsure("The model reads the passages differently. Check whether they describe the same conditions.");
  if (best.support != null && best.similarity >= 0.6)
    return unsure("The passage is related, but the model could not verify the whole sentence. Check each part against the excerpts.");
  return unsure(
    best.support == null
      ? "Related wording found. Compare the source with your claim."
      : "The model and text overlap do not establish clear support.",
  );
}
