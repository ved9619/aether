import { unzipSync, zipSync, strToU8 } from "./inference/zip.js";
export async function reviewZip(s, report, reviews) {
  const input = s.zip
    ? Uint8Array.from(atob(s.zip), (c) => c.charCodeAt(0))
    : new Uint8Array(await (await fetch("./" + s.id + ".zip")).arrayBuffer());
  const files = unzipSync(input);
  files["report.md"] = strToU8(report);
  files["commentary.json"] = strToU8(JSON.stringify(reviews, null, 2));
  delete files.SHA256SUMS;
  let sums = "";
  for (const [name, bytes] of Object.entries(files)) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    sums +=
      Array.from(digest, (v) => v.toString(16).padStart(2, "0")).join("") +
      "  " +
      name +
      "\n";
  }
  files.SHA256SUMS = strToU8(sums);
  return new Blob([zipSync(files)], { type: "application/zip" });
}
