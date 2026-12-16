#!/usr/bin/env node
// Leaves weak pages out of the Spanish library (Amiel, 16 December 2026): Wikipedia's non-article pages
// (Categoría:, Wikipedia:, Portal:…), all "Anexo:" lists, and articles under 150 words. Their audio stays on Azure;
// their pages show "not narrated yet".
//
//   node tools/wiki/exclude-es.mjs        after build-article-meta.mjs --lang es
//
// Writes tools/wiki/es-excluded.txt (one title per line; build-es-index.mjs skips them) and removes them from
// static/es/wiki/data/meta. Then run build-es-index.mjs again for the title index and the count.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const META = resolve(here, "../../static/es/wiki/data/meta");
const MIN_WORDS = 150;
const NOT_ARTICLE = /^(Categoría|Wikipedia|Portal|Ayuda|Usuario|Plantilla|Template|Discusión|Wikiproyecto|MediaWiki|Anexo):/i;
export const excluded = (r) => NOT_ARTICLE.test(r.title) || (r.words || 0) < MIN_WORDS;

const out = [], why = { namespace: 0, short: 0 };
let listed = new Set();
try { listed = new Set(readFileSync(resolve(here, "es-excluded.txt"), "utf8").split("\n").filter(Boolean)); } catch {}
let relatedDropped = 0;
for (const f of readdirSync(META).filter((f) => f.endsWith(".json"))) {
  const shard = JSON.parse(readFileSync(join(META, f), "utf8"));
  for (const [lower, byTitle] of Object.entries(shard)) {
    for (const [title, r] of Object.entries(byTitle)) {
      if (!excluded(r)) continue;
      out.push(title);
      why[NOT_ARTICLE.test(title) ? "namespace" : "short"]++;
      delete byTitle[title];
    }
    if (!Object.keys(byTitle).length) delete shard[lower];
  }
  writeFileSync(join(META, f), JSON.stringify(shard));
}
// "More articles read aloud" must not point at left-out titles.
const gone = new Set([...listed, ...out]);
for (const f of readdirSync(META).filter((f) => f.endsWith(".json"))) {
  const shard = JSON.parse(readFileSync(join(META, f), "utf8"));
  for (const byTitle of Object.values(shard)) for (const r of Object.values(byTitle)) {
    const n = (r.related || []).length;
    r.related = (r.related || []).filter((t) => !gone.has(t));
    relatedDropped += n - r.related.length;
  }
  writeFileSync(join(META, f), JSON.stringify(shard));
}
const file = resolve(here, "es-excluded.txt");
let before = [];
try { before = readFileSync(file, "utf8").split("\n").filter(Boolean); } catch {}
writeFileSync(file, [...new Set([...before, ...out])].sort().join("\n") + "\n");
console.log(`Related links dropped: ${relatedDropped}. Removed ${out.length} (${why.namespace} non-article or Anexo, ${why.short} under ${MIN_WORDS} words); es-excluded.txt lists ${new Set([...before, ...out]).size}.`);
