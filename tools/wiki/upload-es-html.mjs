// Uploads the Spanish article HTML to Azure Blob Storage, where the wikiPage function reads it (for Ronen to run).
//
// The Spanish narrations' audio and timings are on Azure already; the article text exists only in the local scrape
// (SpanishWikiScraper). build-article-meta.mjs --lang es --html-dir <scrape> found each article's local HTML and set
// the address the page reads it from: tts-outputs/<htmlFolder>/<id>/<htmlFolder>.html (lib/text.js in the functions
// repo). This script copies each local file to exactly that address.
//
//   node tools/wiki/upload-es-html.mjs --html-dir <SpanishWikiScraper>            dry run: counts, writes nothing
//   AZURE_TTS_OUTPUTS_SAS=<container SAS, write permission> \
//   node tools/wiki/upload-es-html.mjs --html-dir <SpanishWikiScraper> --upload   upload what is missing
//
// Existing blobs are left alone (checked first), so the script can be stopped and run again. --limit N uploads at most
// N files (try a few first, then open https://ttsreader.com/es/wiki/text/<Title>/article.json to check one).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const HTML_DIR = arg("--html-dir");
const UPLOAD = process.argv.includes("--upload");
const LIMIT = Number(arg("--limit")) || Infinity;
const META = arg("--meta") || "static/es/wiki/data/meta";
const CONTAINER = "https://ttsreaderstorage.blob.core.windows.net/tts-outputs/";
const SAS = (process.env.AZURE_TTS_OUTPUTS_SAS || "").replace(/^\?/, "");
if (!HTML_DIR || !existsSync(HTML_DIR)) { console.error("Usage: node tools/wiki/upload-es-html.mjs --html-dir <SpanishWikiScraper> [--upload] [--limit N]"); process.exit(1); }
if (UPLOAD && !SAS) { console.error("Set AZURE_TTS_OUTPUTS_SAS to a SAS token for the tts-outputs container (write permission)."); process.exit(1); }

// The scrape: one folder per article, "<title with :*?\"<>|\\/ as _>_<yyyymmdd>/articles/<same>_articlecontent.html".
const dirs = new Map();
for (const d of readdirSync(HTML_DIR)) { const m = /^(.+)_\d{8}$/.exec(d); if (m && !dirs.has(m[1])) dirs.set(m[1], d); }
const localFile = (title) => {
  const name = String(title).trim().replace(/\s+/g, "_").replace(/[:*?"<>|\\/]/g, "_");
  const dir = dirs.get(name);
  const file = dir && join(HTML_DIR, dir, "articles", `${name}_articlecontent.html`);
  return file && existsSync(file) ? file : null;
};

// The scrape kept the English credit paragraph ("Sourced from Wikipedia. May, 2025. Produced by T.T.S.Reader dot com.")
// though the narration speaks it in Spanish; the page shows its own credit line, so the paragraph is dropped.
export const withoutCredit = (html) => html.replace(/<p>\s*Sourced from Wikipedia\.[^<]*?Produced by T\.T\.S\.Reader dot com\.\s*<\/p>\s*/, "");

// Every record with an htmlFolder: that is where the page will read its text.
const jobs = [];
let noLocal = 0;
for (const f of readdirSync(META).filter((f) => f.endsWith(".json"))) {
  for (const byTitle of Object.values(JSON.parse(readFileSync(join(META, f), "utf8")))) {
    for (const [title, rec] of Object.entries(byTitle)) {
      const v = Object.values(rec.voices || {}).find((x) => x.htmlFolder && x.id);
      if (!v) continue;
      const file = localFile(title);
      if (!file) { noLocal++; continue; }
      jobs.push({ title, file, path: `${v.htmlFolder}/${v.id}/${v.htmlFolder}.html` }); // already URL-encoded, as read
    }
  }
}
console.log(`${jobs.length} articles to place, ${noLocal} without a local file.`);
console.log(`Example: ${jobs[0]?.title} -> tts-outputs/${decodeURIComponent(jobs[0]?.path || "")}`);
if (!UPLOAD) {
  // A sample, not every file: the scrape folder is slow to read.
  const sample = jobs.filter((_, k) => k % 100 === 0);
  let bytes = 0, withCredit = 0;
  for (const j of sample) { const html = readFileSync(j.file, "utf8"); bytes += Buffer.byteLength(html); if (withoutCredit(html) !== html) withCredit++; }
  console.log(`Sample of ${sample.length}: about ${((bytes / sample.length) * jobs.length / 1e6).toFixed(0)} MB in all; ${withCredit} of ${sample.length} have the English credit paragraph (dropped on upload).`);
  console.log("Dry run: nothing written. Add --upload (with AZURE_TTS_OUTPUTS_SAS set) to upload.");
  process.exit(0);
}

let done = 0, skipped = 0, failed = 0, i = 0;
async function worker() {
  while (i < jobs.length && done < LIMIT) {
    const j = jobs[i++];
    const url = `${CONTAINER}${j.path}`;
    try {
      if ((await fetch(url, { method: "HEAD" })).ok) { skipped++; continue; }
      const res = await fetch(`${url}?${SAS}`, {
        method: "PUT",
        headers: { "x-ms-blob-type": "BlockBlob", "x-ms-blob-content-type": "text/html; charset=utf-8", "Content-Type": "text/html; charset=utf-8" },
        body: withoutCredit(readFileSync(j.file, "utf8")),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      done++;
    } catch (e) {
      failed++;
      console.error(`failed: ${j.title} (${e.message})`); // never the URL: it carries the token
    }
    if ((done + skipped + failed) % 500 === 0) console.log(`${done} uploaded, ${skipped} already there, ${failed} failed`);
  }
}
await Promise.all(Array.from({ length: 16 }, worker));
console.log(`Done: ${done} uploaded, ${skipped} already there, ${failed} failed.`);
