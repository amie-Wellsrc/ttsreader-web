#!/usr/bin/env node
// Builds the Spanish title index (static/es/wiki/data: idx/, titles.bin, meta.json) from the logs of the June 2025
// Spanish narration run. Same format as the English index (see shard-index.mjs).
//
//   node build-es-index.mjs [--logs DIR] [--top FILE] [--out DIR]
//
// Reads (nothing outside --out is written):
//   <logs>/Spanishlogs.json         [{ name: "es-<Title>", synthesisId, date }]  voice Jorge (es-MX-JorgeNeural)
//   <logs>/DaliaSpanishlogs.json    the same for Dalia (es-MX-DaliaNeural), about 11% of the articles
//   <top>                           the 50,000 most-read Spanish articles, with their real titles
//
// The narration run named each job "es-" + the title with :*?"<>|\/ replaced by "_" (a file-name rule), and stored
// its files under tts-outputs/<that name, URL-encoded>/<synthesisId>/. The real title comes from the top list.
// Runs before the "es-" naming (test jobs named "<Title>es-MX-JorgeNeural") are ignored.

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { writeIndex } from "./shard-index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const LOGS = resolve(arg("logs", resolve(here, "../../../wikiTTSReader")));
const TOP = resolve(arg("top", resolve(here, "../../../spanishwikiPages/top50000-spanish-wikipedia.json")));
const OUT = resolve(arg("out", resolve(here, "../../static/es/wiki/data")));

export const VOICES = { MaleJorge: "Spanishlogs.json", FemaleDalia: "DaliaSpanishlogs.json" };
const sanitize = (t) => t.replace(/[:*?"<>|\\/]/g, "_");

const realTitle = new Map();
for (const { title } of JSON.parse(readFileSync(TOP, "utf8"))) {
  const s = sanitize(title);
  if (!realTitle.has(s)) realTitle.set(s, title);
}

// Titles left out of the library (exclude-es.mjs): non-article pages, lists and stubs.
const EXCLUDED = resolve(here, "es-excluded.txt");
const excluded = new Set(existsSync(EXCLUDED) ? readFileSync(EXCLUDED, "utf8").split("\n").filter(Boolean) : []);

const articles = new Map(); // Title -> { Voice: id }
let skipped = 0, unknown = 0, left = 0;
for (const [voice, file] of Object.entries(VOICES)) {
  for (const { name, synthesisId } of JSON.parse(readFileSync(resolve(LOGS, file), "utf8"))) {
    if (!name.startsWith("es-") || !synthesisId) { skipped++; continue; }
    const stored = name.slice(3);
    const title = realTitle.get(stored);
    if (!title) { unknown++; continue; }
    if (excluded.has(title)) { left++; continue; }
    if (!articles.has(title)) articles.set(title, {});
    articles.get(title)[voice] = synthesisId;
  }
}
console.log(`${articles.size} Spanish articles; ${skipped} test jobs skipped; ${unknown} names not in the top list; ${left} narrations of excluded titles left out.`);
writeIndex(articles, OUT, skipped + unknown);
