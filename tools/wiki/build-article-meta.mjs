#!/usr/bin/env node
// Builds the article data for the TTSReader Wiki article pages (stage 1): one record per narrated article, in 256
// JSON files that the wikiPage function reads. Browsers never load these files.
//
//   cd tools/wiki && npm install          (once: installs linkedom, the HTML parser)
//   node build-article-meta.mjs [options]
//
// Options:
//   --titles "Isaac_Newton,Marie_Curie"   only these titles (for a dry run)
//   --limit N                             only the first N titles (in shard order)
//   --concurrency N                       parallel Azure downloads (default 12)
//   --out DIR                             where the 256 files go (default ../../static/wiki/data/meta)
//   --cache DIR                           per-article results, so an interrupted run resumes (default ./.cache/meta)
//   --no-write                            build and report, but don't write the 256 files
//   --lang es                             Spanish: static/es/wiki/data, voices Jorge and Dalia (default: en)
//   --html-dir DIR                        Spanish only: read the article HTML from the local scrape folder
//                                         (<Title>_<date>/articles/<Title>_articlecontent.html) instead of Azure,
//                                         until it is uploaded next to the audio (tools/wiki/upload-es-html.mjs)
//
// Reads (nothing is written anywhere but --out and --cache):
//   static/wiki/data/idx/*.json           the narrated titles and their voice IDs (from shard-index.mjs)
//   Azure tts-outputs/<folder>/<id>/      0001.sentence.json per voice, <folder>.html once (public, read only)
//   en.wikipedia.org API                  Wikidata ID, lead image, current title (50 titles per request)
//   www.wikidata.org API                  English one-line description (CC0; 50 items per request)
//
// Output: meta/<xx>.json = { "<lower title>": { "<Title>": record } }, sharded like idx/ (same hash).
// A record:
//   title, name               the title as narrated, and its display form
//   voices                    { <Voice>: { id, folder, duration (s), sentences, aligned (0..1) } }
//   chapters                  [{ id, title, level (2|3), start: { <Voice>: seconds } }] in reading order
//   words                     words in the article text
//   narrated                  "YYYY-MM" from the narration's own spoken date, when present
//   related                   narrated titles the article links to, in order of first appearance
//   wikidata, description     e.g. "Q935", "English polymath (1642–1727)"
//   image                     Commons file name of the lead image, when there is one
//   wikipediaTitle            the article's current title on Wikipedia, when it has moved
//   source                    { type: "wikipedia", lang: "en", url }
//   status                    "ok" | "needs-review" (text found but sentences poorly aligned) | "missing-files"
//
// Which articles search engines may index is NOT in these records: it is the short list in static/wiki/data/indexed.json
// (an array of titles), so an indexing step edits one small file instead of regenerating this data.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";

const here = dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const LANG = args.lang === "es" ? "es" : "en";
const DATA = LANG === "en" ? "../../static/wiki/data" : `../../static/${LANG}/wiki/data`;
const IDX = resolve(here, `${DATA}/idx`);
const OUT = resolve(args.out || resolve(here, `${DATA}/meta`));
const CACHE = resolve(args.cache || resolve(here, LANG === "en" ? ".cache/meta" : `.cache/meta-${LANG}`));
const HTML_DIR = args["html-dir"] ? resolve(args["html-dir"]) : null;
const WIKI = `https://${LANG}.wikipedia.org`;
const CONCURRENCY = Number(args.concurrency) || 12;
const AZURE = "https://ttsreaderstorage.blob.core.windows.net/tts-outputs/";
const UA = "TTSReaderWiki-metadata/1.0 (https://ttsreader.com/wiki/)";
const VOICE_ORDER = LANG === "es" ? ["MaleJorge", "FemaleDalia"] : ["MaleJohn", "FemaleNova"];
const NEEDS_REVIEW_BELOW = 0.9; // share of narrated sentences found in the text

// ---------------------------------------------------------------- hashing and naming (identical to static/wiki/wiki.js)
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const shardOf = (lower) => (fnv1a(lower) & 0xff).toString(16).padStart(2, "0");
const toKey = (title) => String(title || "").trim().replace(/\s+/g, "_");
const toName = (title) => toKey(title).replace(/_/g, " ");
// The narration pipeline named folders inconsistently for titles with special characters (see wiki.js).
const encFull = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
function folderCandidates(title) {
  const k = toKey(title), once = encodeURIComponent(k);
  return [...new Set([once, encodeURIComponent(once), encFull(encFull(k)), encodeURIComponent(once.replace(/%2C/g, ",")), encFull(k),
    encodeURIComponent(once.replace(/'/g, "%27")),
    encodeURIComponent(once.replace(/'/g, "%27").replace(/%2C/g, ","))])]; // apostrophe encoded twice, brackets left as they are (e.g. Cuckoo%2527s_Nest_(film))
}
// Spanish narrations are stored under "es-" + the title with :*?"<>|\/ replaced by "_" (build-es-index.mjs).
const esStoredName = (title) => "es-" + toKey(title).replace(/[:*?"<>|\\/]/g, "_");
const esFolderCandidates = (title) => { const n = esStoredName(title); return [...new Set([encodeURIComponent(n), encodeURIComponent(n).replace(/'/g, "%27"), encodeURI(n)])]; };
const folderCandidatesFor = (title) => (LANG === "es" ? esFolderCandidates(title) : folderCandidates(title));
// The local scrape: one folder per article, "<stored name without es->_<yyyymmdd>".
let htmlDirIndex = null;
function localHtml(title) {
  if (!HTML_DIR) return null;
  if (!htmlDirIndex) {
    htmlDirIndex = new Map();
    for (const d of readdirSync(HTML_DIR)) { const m = /^(.+)_\d{8}$/.exec(d); if (m && !htmlDirIndex.has(m[1])) htmlDirIndex.set(m[1], d); }
  }
  const name = esStoredName(title).slice(3), dir = htmlDirIndex.get(name);
  const file = dir && join(HTML_DIR, dir, "articles", `${name}_articlecontent.html`);
  return file && existsSync(file) ? readFileSync(file, "utf8") : null;
}
const NOT_ARTICLE_NS = /^(File|Special|Help|Category|Template|Wikipedia|Portal|Talk|Archivo|Especial|Ayuda|Categor[ií]a|Plantilla|Discusi[oó]n|Usuario|Imagen):/i;
function linkTitle(href) {
  if (!/^(\.\/|\/wiki\/)/.test(href) || href.startsWith("/wiki/?")) return null;
  const path = href.replace(/^\.\/|^\/wiki\//, "").split("#")[0].split("?")[0];
  if (!path || NOT_ARTICLE_NS.test(path)) return null;
  try { return decodeURIComponent(path); } catch (e) { return path; }
}

// ---------------------------------------------------------------- the narrated titles
const articles = []; // { title, voices: { Voice: id } }
for (const file of readdirSync(IDX).filter((f) => f.endsWith(".json")).sort()) {
  const shard = JSON.parse(readFileSync(join(IDX, file), "utf8"));
  for (const byTitle of Object.values(shard)) for (const [title, voices] of Object.entries(byTitle)) if (title !== "title") articles.push({ title, voices }); // "title" is the old index header line
}
// Voices the narration pipeline filed under the wrong article (checked 15 Dec 2026). "to" moves the narration to the
// article it actually reads, keeping its files where they are; null drops it (a narration of a much older text).
// The wrong voices are also removed from static/wiki/data/idx, so the ids are kept here.
const VOICE_FIXES = LANG !== "en" ? {} : {
  Common_sense: { FemaleNova: { to: "Common_Sense", id: "3d136d13-12b5-4a86-8682-d43eff402673" } },  // reads the pamphlet Common Sense
  Ice_Age: { FemaleNova: { to: "Ice_age", id: "b37403af-19ad-4d16-b326-bb3ad2885ebe" } },
  Foreign_Policy: { FemaleNova: { to: "Foreign_policy", id: "3e481c3f-30cd-4e12-9f86-c8aca596705a" } },
  "Beyoncé": { MaleJohn: null },                         // 23% of its sentences are in today's article
};
for (const [title, fixes] of Object.entries(VOICE_FIXES)) {
  const a = articles.find((x) => x.title === title);
  if (!a) continue;
  for (const [voice, fix] of Object.entries(fixes)) {
    const id = a.voices[voice] || fix?.id;
    delete a.voices[voice];
    if (!id) continue;
    const target = fix && articles.find((x) => x.title === fix.to);
    if (target && !target.voices[voice]) target.voices[voice] = { id, from: title };
  }
}
// Seven pairs of narrated titles differ only in case (Integral / INTEGRAL, Ice_age / Ice_Age …): match a link's exact
// title first, and fall back to a case-insensitive match only when no title is spelled exactly that way.
const narratedExact = new Set(articles.map((a) => a.title));
const narratedLower = new Map();
for (const a of articles) if (!narratedLower.has(a.title.toLowerCase())) narratedLower.set(a.title.toLowerCase(), a.title);
const resolveNarrated = (linked) => {
  const key = toKey(linked);
  if (narratedExact.has(key)) return key;
  if (narratedExact.has(key.charAt(0).toUpperCase() + key.slice(1))) return key.charAt(0).toUpperCase() + key.slice(1); // MediaWiki: first letter
  return narratedLower.get(key.toLowerCase()) || null;
};
let todo = articles;
if (args.titles) {
  const want = new Set(String(args.titles).split(",").map((t) => toKey(t).toLowerCase()));
  todo = articles.filter((a) => want.has(a.title.toLowerCase()));
}
if (args.limit) todo = todo.slice(0, Number(args.limit));
console.log(`${articles.length} narrated titles; building ${todo.length}.`);

// ---------------------------------------------------------------- network
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, type, tries = 4) {
  let limited = 0;
  for (let attempt = 1; ; attempt++) {
    let wait = 1000 * 2 ** attempt;
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA }, signal: AbortSignal.timeout(60000) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status === 503) {
        // Rate limited (Wikipedia/Wikidata): wait as asked (Retry-After), at least a minute, and keep trying a while.
        limited++;
        const after = Number(res.headers.get("retry-after"));
        wait = Math.max(60_000, Number.isFinite(after) ? after * 1000 : 0) * Math.min(limited, 4);
        if (limited > 8) throw new Error(`HTTP ${res.status} (still rate limited)`);
        process.stdout.write(`\n  rate limited (HTTP ${res.status}), waiting ${Math.round(wait / 1000)} s\n`);
        attempt--; // rate limits don't use up the ordinary retries
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return type === "json" ? await res.json() : await res.text();
    } catch (e) {
      if (attempt >= tries || /still rate limited/.test(e.message)) throw new Error(`${url.slice(0, 120)}: ${e.message}`);
      await sleep(wait);
    }
  }
}
const API_PAUSE_MS = 1000; // between Wikipedia/Wikidata batches: one request a second, well inside their limits
let bytesIn = 0;

// The timing files store the spoken text HTML-escaped ("Procter &amp; Gamble"); the page text is plain.
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const decodeEntities = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) =>
  d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ENTITIES[n.toLowerCase()] ?? m);

// Text blocks the narration reads: paragraphs, headings, and Wikipedia's excerpt boxes (text quoted from another
// article, written straight into a div). A block inside another block is read with it, not twice.
const TEXT_BLOCKS = "p, h1, h2, h3, h4, h5, h6, div.excerpt";
const textBlocks = (root) => [...root.querySelectorAll(TEXT_BLOCKS)].filter((el) => !el.parentElement?.closest(TEXT_BLOCKS));
// Tolerant comparison: letters and digits only, lower case, accents dropped, everything else one space. Used when a
// sentence isn't found as spoken (quote styles, dashes, spacing, symbols). map[i] = position in the original text.
const looseChar = (c) => c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function loosen(text, withMap) {
  let out = "", map = withMap ? [] : null, space = true;
  for (let i = 0; i < text.length; i++) {
    for (const ch of looseChar(text[i])) {
      if (/[\p{L}\p{N}]/u.test(ch)) { out += ch; map?.push(i); space = false; }
      else if (!space) { out += " "; map?.push(i); space = true; }
    }
  }
  return { text: out, map };
}
// Finds each narrated sentence in the text, in order: as spoken first, then loosely. Returns [{ index, start, end }].
// The narration's spoken credits ("Sourced from Wikipedia." "May, 2025." "Produced by T.T.S.Reader dot com.", and the
// Spanish "Fuente: Wikipedia." "Junio de 2025." "Producido por …") are not article text. Skipped, so a loose match
// can't land on similar words far down the article (a "Fuente: … Wikipedia" source note) and lose every later sentence.
const SPOKEN_CREDIT = /^(?:sourced from wikipedia|fuente: wikipedia|produced by t\.t\.s\.reader|producido por t\.t\.s\.reader|\p{L}+,? (?:de )?\d{4}\.?$)/iu;
function locateSentences(fullText, timings) {
  const found = [];
  let cursor = 0, loose = null;
  timings.forEach((t, index) => {
    const text = decodeEntities(String(t.Text || "").trim());
    if (!text || SPOKEN_CREDIT.test(text)) return;
    let at = fullText.indexOf(text, cursor), end = at + text.length;
    if (at === -1) {
      loose ||= loosen(fullText, true);
      const want = loosen(text, false).text.trim();
      if (want.length < 12) return; // too short to place safely without its punctuation
      let from = loose.map.findIndex((p) => p >= cursor);
      if (from === -1) return;
      const k = loose.text.indexOf(want, from);
      if (k === -1) return;
      at = loose.map[k];
      end = loose.map[k + want.length - 1] + 1;
    }
    found.push({ index, start: at, end });
    cursor = end;
  });
  return found;
}

// ---------------------------------------------------------------- one article
const cacheFile = (title) => join(CACHE, `${createHash("sha1").update(title).digest("hex")}.json`);

async function buildArticle({ title, voices }) {
  const order = VOICE_ORDER.filter((v) => voices[v]).concat(Object.keys(voices).filter((v) => !VOICE_ORDER.includes(v)));
  const rec = { title, name: toName(title), voices: {}, chapters: [], words: 0, narrated: null, related: [],
    source: { type: "wikipedia", lang: LANG, url: `${WIKI}/wiki/${encodeURIComponent(toKey(title))}` },
    status: "ok" };

  // Timings per voice, finding each voice's real folder (404s cost nothing).
  const timings = {};
  for (const voice of order) {
    const { id, from } = typeof voices[voice] === "string" ? { id: voices[voice] } : voices[voice];
    for (const folder of folderCandidatesFor(from || title)) {
      const t = await get(`${AZURE}${folder}/${id}/0001.sentence.json`, "json");
      if (!t) continue;
      bytesIn += JSON.stringify(t).length;
      timings[voice] = t;
      const last = t[t.length - 1];
      rec.voices[voice] = { id, folder, duration: last ? Math.round((last.AudioOffset + last.Duration) / 100) / 10 : 0, sentences: t.length, aligned: 0 };
      break;
    }
    if (!rec.voices[voice]) rec.voices[voice] = { id, folder: null, duration: 0, sentences: 0, aligned: 0 };
  }

  // The article HTML: copied separately, so it has its own naming variant (same search as wiki.js).
  let html = null;
  if (HTML_DIR) {
    // Local scrape (Spanish, before the upload): the page will read it from the first voice's folder once uploaded.
    html = localHtml(title);
    const first = order.find((v) => rec.voices[v].folder);
    if (html && first) rec.voices[first].htmlFolder = rec.voices[first].folder;
  }
  for (const voice of HTML_DIR ? [] : order) {
    const tried = new Set();
    for (const folder of [rec.voices[voice].folder, ...folderCandidatesFor(title)].filter(Boolean)) {
      if (tried.has(folder)) continue;
      tried.add(folder);
      html = await get(`${AZURE}${folder}/${rec.voices[voice].id}/${folder}.html`, "text");
      if (html) { rec.voices[voice].htmlFolder = folder; break; }
    }
    if (html) break;
  }
  if (!html || !Object.keys(timings).length) { rec.status = "missing-files"; return rec; }
  bytesIn += html.length;

  // Text index exactly as the page builds it (buildTextIndex in wiki.js), with heading positions.
  const { document } = parseHTML(html);
  let fullText = "";
  const headings = [];
  let prevLevel = 1;
  for (const block of textBlocks(document)) {
    const tag = block.tagName.toLowerCase();
    if (/^h[2-6]$/.test(tag)) {
      const level = Math.min(Number(tag[1]), prevLevel + 1); // same level fix as fixHeadings in wiki.js
      prevLevel = level;
      const text = block.textContent.replace(/\s+/g, " ").trim();
      if (level <= 3 && text) headings.push({ id: block.getAttribute("id") || null, title: text, level, at: fullText.length });
    }
    fullText += block.textContent + " ";
  }
  rec.words = (fullText.match(/\S+/g) || []).length;

  // Sentence positions per voice (locateSentences in wiki.js), then each chapter's start time.
  for (const voice of Object.keys(timings)) {
    const found = locateSentences(fullText, timings[voice]);
    const spoken = timings[voice].filter((t) => String(t.Text || "").trim()).length;
    // The spoken credits aren't in the text: "Sourced from Wikipedia.", the date and "Produced by…" (the Spanish
    // narrations say them twice, at the start and the end), plus the spoken title.
    const credits = timings[voice].filter((t) => SPOKEN_CREDIT.test(decodeEntities(String(t.Text || "").trim()))).length;
    rec.voices[voice].aligned = spoken ? Math.round(Math.min(1, found.length / Math.max(1, spoken - credits - 1)) * 1000) / 1000 : 0;
    let f = 0;
    for (const h of headings) {
      while (f < found.length && found[f].start < h.at) f++;
      const t = f < found.length ? timings[voice][found[f].index] : null;
      (h.start ||= {})[voice] = t ? Math.round(t.AudioOffset / 100) / 10 : null;
    }
  }
  rec.chapters = headings.map(({ id, title: t, level, start }) => ({ id, title: t, level, start }));
  if (Math.min(...Object.keys(timings).map((v) => rec.voices[v].aligned)) < NEEDS_REVIEW_BELOW) rec.status = "needs-review";

  // The narration's own spoken date ("May, 2025." / "Junio de 2025."), among the first sentences.
  const months = LANG === "es"
    ? ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
    : ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  for (const t of (timings[order.find((v) => timings[v])] || []).slice(0, 6)) {
    const m = /^(\p{L}+),?\s+(?:de\s+)?(\d{4})\.?$/u.exec(String(t.Text || "").trim());
    if (m && months.includes(m[1].toLowerCase())) { rec.narrated = `${m[2]}-${String(months.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}`; break; }
  }

  // Narrated articles this one links to, in order of first appearance.
  const seen = new Set([title]);
  for (const a of document.querySelectorAll("a[href]")) {
    const linked = linkTitle(a.getAttribute("href") || "");
    const target = linked && resolveNarrated(linked);
    if (!target || seen.has(target)) continue;
    seen.add(target);
    rec.related.push(target);
  }
  return rec;
}

// ---------------------------------------------------------------- run all articles (resumable)
mkdirSync(CACHE, { recursive: true });
const records = new Map();
let done = 0, fromCache = 0, failed = 0;
const started = Date.now();
const queue = [...todo];
async function worker() {
  for (let a; (a = queue.shift()); ) {
    const file = cacheFile(a.title);
    try {
      let rec;
      if (existsSync(file)) { rec = JSON.parse(readFileSync(file, "utf8")); fromCache++; }
      else {
        const json = JSON.stringify(await buildArticle(a));
        writeFileSync(file, json);
        // Keep a fresh copy: strings taken from the parsed page (heading ids, titles) can be slices of the whole
        // article HTML, and holding them kept every article's HTML in memory (out of memory at ~43,500 articles).
        rec = JSON.parse(json);
      }
      records.set(a.title, rec);
    } catch (e) {
      failed++;
      console.error(`\n${a.title}: ${e.message}`);
    }
    if (++done % 100 === 0 || done === todo.length) {
      const rate = (done - fromCache) / ((Date.now() - started) / 1000);
      const left = rate > 0 ? Math.round((todo.length - done) / rate / 60) : "?";
      process.stdout.write(`\r${done}/${todo.length} articles (${fromCache} cached, ${failed} failed), ${(bytesIn / 1e6).toFixed(0)} MB read, ~${left} min left   `);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log();

// ---------------------------------------------------------------- Wikipedia and Wikidata, 50 titles per request
const WD_CACHE = join(CACHE, "_wikidata.json");
const wd = existsSync(WD_CACHE) ? JSON.parse(readFileSync(WD_CACHE, "utf8")) : {};
const needWiki = [...records.keys()].filter((t) => !(t in wd));
for (let i = 0; i < needWiki.length; i += 50) {
  const batch = needWiki.slice(i, i + 50);
  const url = `${WIKI}/w/api.php?action=query` + "&format=json&formatversion=2&redirects=1"
    + "&prop=pageprops|pageimages&ppprop=wikibase_item&piprop=name&maxlag=5&titles=" + encodeURIComponent(batch.map(toName).join("|"));
  const data = await get(url, "json");
  await sleep(API_PAUSE_MS);
  const q = data?.query || {};
  const follow = new Map();
  for (const n of q.normalized || []) follow.set(n.from, n.to);
  for (const r of q.redirects || []) follow.set(r.from, r.to);
  const pages = new Map((q.pages || []).map((p) => [p.title, p]));
  for (const t of batch) {
    let name = toName(t);
    for (let hops = 0; follow.has(name) && hops < 3; hops++) name = follow.get(name);
    const page = pages.get(name);
    wd[t] = page && !page.missing
      ? { wikidata: page.pageprops?.wikibase_item || null, image: page.pageimage || null, wikipediaTitle: name !== toName(t) ? toKey(name) : null }
      : { wikidata: null, image: null, wikipediaTitle: null, missing: true };
  }
  process.stdout.write(`\rWikipedia: ${Math.min(i + 50, needWiki.length)}/${needWiki.length}   `);
  writeFileSync(WD_CACHE, JSON.stringify(wd));
}
if (needWiki.length) console.log();
const needDesc = [...new Set([...records.keys()].map((t) => wd[t]?.wikidata).filter(Boolean))].filter((id) => !(`desc:${id}` in wd));
for (let i = 0; i < needDesc.length; i += 50) {
  const batch = needDesc.slice(i, i + 50);
  const url = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=descriptions&languages=" + LANG + "&maxlag=5&ids=" + batch.join("|");
  const data = await get(url, "json");
  await sleep(API_PAUSE_MS);
  for (const id of batch) wd[`desc:${id}`] = data?.entities?.[id]?.descriptions?.[LANG]?.value || null;
  process.stdout.write(`\rWikidata: ${Math.min(i + 50, needDesc.length)}/${needDesc.length}   `);
  writeFileSync(WD_CACHE, JSON.stringify(wd));
}
if (needDesc.length) console.log();

// ---------------------------------------------------------------- assemble the 256 files
const shards = new Map();
for (const [title, rec] of records) {
  const w = wd[title] || {};
  const { indexed: _unused, ...base } = rec; // older cache entries carried an indexed flag
  const full = { ...base, wikidata: w.wikidata || null, description: (w.wikidata && wd[`desc:${w.wikidata}`]) || null, image: w.image || null, wikipediaTitle: w.wikipediaTitle || null };
  const lower = title.toLowerCase();
  const key = shardOf(lower);
  if (!shards.has(key)) shards.set(key, {});
  (shards.get(key)[lower] ||= {})[title] = full;
}
let total = 0, largest = 0;
const bodies = [];
for (let i = 0; i < 256; i++) {
  const key = i.toString(16).padStart(2, "0");
  const shard = shards.get(key) || {};
  const sorted = Object.fromEntries(Object.keys(shard).sort().map((k) => [k, shard[k]]));
  const body = JSON.stringify(sorted);
  total += Buffer.byteLength(body);
  largest = Math.max(largest, Buffer.byteLength(body));
  bodies.push([key, body]);
}
if (!args["no-write"]) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const [key, body] of bodies) writeFileSync(join(OUT, `${key}.json`), body);
}

// ---------------------------------------------------------------- report
const all = [...records.values()];
const by = (s) => all.filter((r) => r.status === s).length;
const report = {
  generated: new Date().toISOString(),
  articles: all.length, failed,
  status: { ok: by("ok"), "needs-review": by("needs-review"), "missing-files": by("missing-files") },
  withChapters: all.filter((r) => r.chapters.length).length,
  chapters: all.reduce((s, r) => s + r.chapters.length, 0),
  withWikidata: [...records.keys()].filter((t) => wd[t]?.wikidata).length,
  withDescription: [...records.keys()].filter((t) => wd[t]?.wikidata && wd[`desc:${wd[t].wikidata}`]).length,
  withImage: [...records.keys()].filter((t) => wd[t]?.image).length,
  movedOnWikipedia: [...records.keys()].filter((t) => wd[t]?.wikipediaTitle).length,
  missingOnWikipedia: [...records.keys()].filter((t) => wd[t]?.missing).length,
  azureMBRead: Math.round(bytesIn / 1e6),
  outputMB: Math.round(total / 1e5) / 10, largestFileKB: Math.round(largest / 1e3),
  written: !args["no-write"] ? OUT : null,
  needsReview: all.filter((r) => r.status === "needs-review").map((r) => ({ title: r.title, aligned: Object.fromEntries(Object.entries(r.voices).map(([v, x]) => [v, x.aligned])) })),
  missingFiles: all.filter((r) => r.status === "missing-files").map((r) => r.title),
};
writeFileSync(join(CACHE, "_report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, needsReview: report.needsReview.length, missingFiles: report.missingFiles.length }, null, 2));
console.log(`Full report: ${join(CACHE, "_report.json")}`);

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(list[i]);
    if (!m) continue;
    if (m[2] !== undefined) out[m[1]] = m[2];
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[m[1]] = list[++i];
    else out[m[1]] = true;
  }
  return out;
}
