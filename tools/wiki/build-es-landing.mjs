// Builds static/es/wiki/index.html from the English page (static/wiki/index.html): same layout, Spanish wording and
// article list. Run from the repo root after changing the English page: node tools/wiki/build-es-landing.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const en = readFileSync("static/wiki/index.html", "utf8");
const thumbs = new Map([...en.matchAll(/data-article="([^"]+)"><img class="thumb" src="([^"]+)"[^>]*data-large="([^"]+)" data-w="(\d+)" data-h="(\d+)"/g)].map((m) => [m[1], m.slice(2)]));
const G = [
  ["scientists", "Científicos e inventores", ["Albert_Einstein", "Isaac_Newton", "Marie_Curie", "Charles_Darwin", "Galileo_Galilei", "Nikola_Tesla", "Alan_Turing", "Ada_Lovelace", "Stephen_Hawking", "Alexander_Fleming", "Thomas_Alva_Edison=Thomas_Edison", "Sigmund_Freud"]],
  ["art", "Arte, música y literatura", ["Leonardo_da_Vinci", "William_Shakespeare", "Wolfgang_Amadeus_Mozart", "Ludwig_van_Beethoven", "Johann_Sebastian_Bach", "Vincent_van_Gogh", "Pablo_Picasso", "Frida_Kahlo", "Miguel_Ángel=Michelangelo", "Jane_Austen", "León_Tolstói=Leo_Tolstoy", "Charles_Dickens"]],
  ["hispanic", "El mundo hispano", ["Miguel_de_Cervantes", "Don_Quijote_de_la_Mancha", "Gabriel_García_Márquez", "Jorge_Luis_Borges", "Pablo_Neruda", "Federico_García_Lorca", "Diego_Velázquez", "Francisco_de_Goya", "Salvador_Dalí", "Simón_Bolívar", "José_de_San_Martín", "Benito_Juárez"]],
  ["leaders", "Líderes que marcaron la historia", ["Alejandro_Magno=Alexander_the_Great", "Julio_César=Julius_Caesar", "Cleopatra_VII=Cleopatra", "Gengis_Kan=Genghis_Khan", "Napoleón_Bonaparte=Napoleon", "Juana_de_Arco=Joan_of_Arc", "Isabel_I_de_Inglaterra=Elizabeth_I", "Abraham_Lincoln", "Winston_Churchill", "Mahatma_Gandhi", "Nelson_Mandela", "Hernán_Cortés"]],
  ["thinkers", "Pensadores y exploradores", ["Sócrates=Socrates", "Platón=Plato", "Aristóteles=Aristotle", "Confucio=Confucius", "Buda_Gautama=Gautama_Buddha", "Homero=Homer", "Dante_Alighieri", "Marco_Polo", "Cristóbal_Colón=Christopher_Columbus", "Fernando_de_Magallanes=Ferdinand_Magellan", "Filosofía=Philosophy", "Democracia"]],
  ["civilizations", "Civilizaciones y épocas", ["Antiguo_Egipto=Ancient_Egypt", "Antigua_Grecia=Ancient_Greece", "Imperio_romano=Roman_Empire", "Cultura_maya=Maya_civilization", "Imperio_incaico=Inca_Empire", "Imperio_azteca", "Vikingo=Vikings", "Ruta_de_la_Seda=Silk_Road", "Edad_Media=Middle_Ages", "Renacimiento=Renaissance", "Ilustración=Age_of_Enlightenment", "Revolución_Industrial=Industrial_Revolution"]],
  ["turning", "Momentos decisivos", ["Peste_negra=Black_Death", "Revolución_científica=Scientific_Revolution", "Revolución_francesa=French_Revolution", "Guerra_de_Independencia_de_los_Estados_Unidos=American_Revolution", "Primera_Guerra_Mundial=World_War_I", "Revolución_mexicana", "Guerra_Fría=Cold_War", "Apolo_11=Apollo_11", "Imprenta=Printing_press", "Internet", "The_Beatles", "Juegos_Olímpicos=Olympic_Games"]],
  ["space", "El espacio y la física", ["Universo=Universe", "Big_Bang", "Sistema_solar=Solar_System", "Sol=Sun", "Luna=Moon", "Tierra=Earth", "Marte_(planeta)=Mars", "Júpiter_(planeta)=Jupiter", "Agujero_negro=Black_hole", "Vía_Láctea=Milky_Way", "Teoría_de_la_relatividad=Theory_of_relativity", "Mecánica_cuántica=Quantum_mechanics"]],
  ["life", "La vida y la naturaleza", ["Evolución_biológica=Evolution", "Fotosíntesis=Photosynthesis", "Homo_sapiens=Human", "Dinosauria=Dinosaur", "Tyrannosaurus_rex=Tyrannosaurus", "Panthera_leo=Lion", "Elephantidae=Elephant", "Selachimorpha=Shark", "Amazonia=Amazon_rainforest", "Bosque_tropical", "Cambio_climático=Climate_change"]],
  ["places", "Lugares y maravillas", ["Monte_Everest=Mount_Everest", "Desierto_del_Sahara=Sahara", "Antártida=Antarctica", "Nilo=Nile", "Gran_Muralla_China=Great_Wall_of_China", "Gran_Pirámide_de_Guiza=Great_Pyramid_of_Giza", "Machu_Picchu", "Taj_Mahal", "Torre_Eiffel=Eiffel_Tower", "París=Paris", "Tokio=Tokyo", "Jerusalén=Jerusalem"]],
  ["technology", "Tecnología", ["Computadora=Computer", "Inteligencia_artificial", "World_Wide_Web", "Máquina_de_vapor=Steam_engine", "Teléfono=Telephone", "Teléfono_móvil=Smartphone", "Energía_nuclear=Nuclear_power", "Electricidad=Electricity", "Bitcoin"]],
];
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const li = (spec) => {
  const [es, enKey = es] = spec.split("=");
  const name = es.replace(/_/g, " ");
  const href = `/es/wiki/${encodeURIComponent(es)}/`;
  const t = thumbs.get(enKey);
  const img = t
    ? `<img class="thumb" src="${t[0]}" width="48" height="48" alt="" loading="lazy" decoding="async" data-large="${t[1]}" data-w="${t[2]}" data-h="${t[3]}">`
    : `<span class="thumb thumb-letter" aria-hidden="true">${esc(name[0])}</span>`;
  return `            <li><a href="${href}" rel="nofollow" data-article="${esc(es)}">${img}${esc(name)}</a></li>`;
};
const grid = G.map(([id, h, items]) => `        <section class="collection" aria-labelledby="c-${id}">
          <h3 id="c-${id}">${h}</h3>
          <ul>
${items.map(li).join("\n")}
          </ul>
        </section>`).join("\n");
let s = en.replace(/(      <div class="collection-grid" id="collections">\n)[\s\S]*?(\n      <\/div>\n    <\/section>\n    <p class="about">)/, `$1${grid}$2`);
const R = [
  ['<html lang="en">', '<html lang="es">'],
  ['<link rel="preconnect" href="https://en.wikipedia.org" crossorigin>', '<link rel="preconnect" href="https://es.wikipedia.org" crossorigin>'],
  ["<title>TTSReader Wiki: Wikipedia articles read aloud by natural AI voices</title>", "<title>TTSReader Wiki: artículos de Wikipedia leídos en voz alta por voces naturales de IA</title>"],
  ['<meta name="description" content="More than 44,000 Wikipedia articles read aloud by natural-sounding AI voices. Follow along as each sentence is highlighted. Free, by TTSReader Text to Speech.">', '<meta name="description" content="Más de 44.000 artículos de Wikipedia en español leídos en voz alta por voces naturales de IA. Sigue cada frase resaltada mientras escuchas. Gratis, de TTSReader.">'],
  ['<link id="canonical-link" rel="canonical" href="https://ttsreader.com/wiki/">', '<link id="canonical-link" rel="canonical" href="https://ttsreader.com/es/wiki/">\n  <link rel="alternate" hreflang="es" href="https://ttsreader.com/es/wiki/">\n  <link rel="alternate" hreflang="en" href="https://ttsreader.com/wiki/">'],
  ['<meta id="og-title" property="og:title" content="TTSReader Wiki: Wikipedia articles read aloud by natural AI voices">', '<meta id="og-title" property="og:title" content="TTSReader Wiki: artículos de Wikipedia leídos en voz alta por voces naturales de IA">'],
  ['<meta id="og-description" property="og:description" content="More than 44,000 Wikipedia articles read aloud by natural-sounding AI voices. Follow along as each sentence is highlighted.">', '<meta id="og-description" property="og:description" content="Más de 44.000 artículos de Wikipedia en español leídos en voz alta por voces naturales de IA. Sigue cada frase resaltada mientras escuchas.">'],
  ['<meta id="og-url" property="og:url" content="https://ttsreader.com/wiki/">', '<meta id="og-url" property="og:url" content="https://ttsreader.com/es/wiki/">\n  <meta property="og:locale" content="es_ES">'],
  ['"name": "TTSReader Wiki",\n    "url": "https://ttsreader.com/wiki/",\n    "description": "Wikipedia articles read aloud by natural-sounding AI voices, with each sentence highlighted as it is read.",\n    "inLanguage": "en",', '"name": "TTSReader Wiki en español",\n    "url": "https://ttsreader.com/es/wiki/",\n    "description": "Artículos de Wikipedia en español leídos en voz alta por voces naturales de IA, con cada frase resaltada mientras se lee.",\n    "inLanguage": "es",'],
  ['<a class="skip-link" href="#main">Skip to content</a>', '<a class="skip-link" href="#main">Ir al contenido</a>'],
  ['<a class="brand" href="/wiki/">', '<a class="brand" href="/es/wiki/">'],
  ['<form class="search" role="search" action="/wiki/" method="get">', '<form class="search" role="search" action="/es/wiki/" method="get">'],
  ['<label for="search" class="visually-hidden">Search articles</label>', '<label for="search" class="visually-hidden">Buscar artículos</label>'],
  ['placeholder="Search articles"', 'placeholder="Buscar artículos"'],
  ['aria-label="Suggestions"', 'aria-label="Sugerencias"'],
  ['<button class="btn" type="submit">Search</button>', '<button class="btn" type="submit">Buscar</button>'],
  ['<a href="https://ttsreader.com/">Text to speech</a>', '<a href="https://ttsreader.com/">Texto a voz</a>'],
  ['<a href="https://ttsreader.com/player/" aria-label="TTSReader text to speech player">Player</a>', '<a href="https://ttsreader.com/player/" aria-label="Reproductor de texto a voz de TTSReader">Reproductor</a>'],
  ['<a href="mailto:contact@ttsreader.com" aria-label="Contact us: contact@ttsreader.com">Contact us</a>', '<a href="/wiki/" hreflang="en" lang="en">English</a>\n    <a href="mailto:contact@ttsreader.com" aria-label="Contacto: contact@ttsreader.com">Contacto</a>'],
  ['<h1>TTSReader <span>Wiki</span></h1>', '<h1>TTSReader <span>Wiki</span> en español</h1>'],
  ['<p class="lead">Have <span data-article-count>more than 44,000</span> Wikipedia articles read aloud by natural-sounding AI voices. Follow along as each sentence is highlighted, and click any sentence to jump to it. Free, no sign-up needed.</p>', '<p class="lead">Escucha <span data-article-count>más de 44.000</span> artículos de Wikipedia en español leídos en voz alta por voces naturales de IA. Sigue cada frase resaltada y haz clic en cualquier frase para saltar a ella. Gratis y sin registrarte.</p>'],
  ['<ol class="steps" aria-label="How it works">', '<ol class="steps" aria-label="Cómo funciona">'],
  ["<li>Search for a topic, or pick one of the articles below.</li>", "<li>Busca un tema o elige uno de los artículos de abajo.</li>"],
  ["<li>Choose a voice and press play.</li>", "<li>Elige una voz y pulsa reproducir.</li>"],
  ["<li>Read along. Click a sentence to jump to it.</li>", "<li>Lee mientras escuchas. Haz clic en una frase para saltar a ella.</li>"],
  ['<noscript><p class="about">TTSReader Wiki needs JavaScript to play articles. You can still browse the list below.</p></noscript>', '<noscript><p class="about">TTSReader Wiki necesita JavaScript para reproducir los artículos. Puedes ver la lista de abajo igualmente.</p></noscript>'],
  ['<h2 id="collections-h">Choose an article to read aloud</h2>', '<h2 id="collections-h">Elige un artículo para escuchar</h2>'],
  ['<p class="preview-hint">Point at a title to preview it. <label class="speak-switch"><input type="checkbox" class="speak-toggle"> Play summaries automatically</label></p>', '<p class="preview-hint">Pasa el ratón por un título para ver un adelanto. <label class="speak-switch"><input type="checkbox" class="speak-toggle"> Reproducir los resúmenes automáticamente</label></p>'],
  ['<p class="about">Text from Wikipedia, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license">CC BY-SA 4.0</a>. Narration by <a href="https://ttsreader.com/">TTSReader Text to Speech</a>. Want any web page read aloud? Try the <a href="/player/">TTSReader player</a>.</p>', '<p class="about">Texto de Wikipedia, con licencia <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" rel="license">CC BY-SA 4.0</a>. Narración de <a href="https://ttsreader.com/">TTSReader Text to Speech</a>. ¿Quieres escuchar cualquier página web? Prueba el <a href="/player/">reproductor de TTSReader</a>.</p>'],
  ['<aside class="panel" aria-label="Read aloud">', '<aside class="panel" aria-label="Escuchar">'],
  ['<h2 id="listen-h">Read aloud</h2>', '<h2 id="listen-h">Escuchar</h2>'],
  ["<legend>Voice</legend>", "<legend>Voz</legend>"],
  ['<span id="play-label">Play</span>', '<span id="play-label">Reproducir</span>'],
  ['aria-label="Player">', 'aria-label="Reproductor">'],
  ['<span class="bar-kicker">Read aloud<span id="bar-voice">', '<span class="bar-kicker">En voz alta<span id="bar-voice">'],
  ['aria-label="Article narration"', 'aria-label="Narración del artículo"'],
  ['aria-label="Back 15 seconds"', 'aria-label="Retroceder 15 segundos"'],
  ['aria-label="Forward 15 seconds"', 'aria-label="Avanzar 15 segundos"'],
  ['<label class="visually-hidden" for="speed">Playback speed</label>', '<label class="visually-hidden" for="speed">Velocidad de reproducción</label>'],
  ['<button class="btn" type="button" id="download-btn">Download MP3</button>', '<button class="btn" type="button" id="download-btn">Descargar MP3</button>'],
  ["Scroll with the narration</label>", "Desplazar con la narración</label>"],
  ['<p>This article hasn\'t been narrated yet, but the <a href="/player/">TTSReader text to speech player</a> can read it aloud right now.</p>', '<p>Este artículo aún no está narrado, pero el <a href="/player/">reproductor de texto a voz de TTSReader</a> puede leerlo en voz alta ahora mismo.</p>'],
  ['<a class="btn btn-primary" id="webplayer-link" href="/player/">Read it aloud with TTSReader</a>', '<a class="btn btn-primary" id="webplayer-link" href="/player/">Escúchalo con TTSReader</a>'],
  ['<aside class="more card stack" aria-label="Share and more">', '<aside class="more card stack" aria-label="Compartir y más">'],
  ['<button class="btn" type="button" id="share-btn">Copy link to share</button>', '<button class="btn" type="button" id="share-btn">Copiar enlace para compartir</button>'],
  ['<a class="btn" id="source-link" href="https://en.wikipedia.org/" target="_blank" rel="noopener">Read on Wikipedia</a>', '<a class="btn" id="source-link" href="https://es.wikipedia.org/" target="_blank" rel="noopener">Leer en Wikipedia</a>'],
  ['<button class="btn" type="button" id="license-btn">License and reuse</button>', '<button class="btn" type="button" id="license-btn">Licencia y reutilización</button>'],
  ['rel="noopener">Send feedback</a>', 'rel="noopener">Enviar comentarios</a>'],
  ['<input type="checkbox" class="speak-toggle"> Play link summaries automatically</label></p><p class="preview-empty" aria-hidden="true">Point at a link in the article to preview it here.</p>', '<input type="checkbox" class="speak-toggle"> Reproducir automáticamente los resúmenes de enlaces</label></p><p class="preview-empty" aria-hidden="true">Pasa el ratón por un enlace del artículo para ver aquí un adelanto.</p>'],
  ['<p class="article-credit" id="article-credit">Text from <a id="credit-link" href="https://en.wikipedia.org/" rel="noopener">Wikipedia</a>, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license">CC BY-SA 4.0</a>. Narration by TTSReader Text to Speech.</p>', '<p class="article-credit" id="article-credit">Texto de <a id="credit-link" href="https://es.wikipedia.org/" rel="noopener">Wikipedia</a>, con licencia <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" rel="license">CC BY-SA 4.0</a>. Narración de TTSReader Text to Speech.</p>'],
  ['<p class="loading" id="article-loading">Loading article…</p>', '<p class="loading" id="article-loading">Cargando el artículo…</p>'],
  ['<nav aria-label="Footer">', '<nav aria-label="Pie de página">'],
  ['<a href="/player/">Player</a>\n    <a href="/blog/ttsreader-wiki/">About TTSReader Wiki</a>\n    <a href="/docs/legal/privacy/">Privacy</a>', '<a href="/player/">Reproductor</a>\n    <a href="/wiki/" hreflang="en" lang="en">TTSReader Wiki in English</a>\n    <a href="/blog/ttsreader-wiki/" hreflang="en">Acerca de TTSReader Wiki</a>\n    <a href="/docs/legal/privacy/">Privacidad</a>'],
  ["<p>Article text from Wikipedia under CC BY-SA 4.0. Not affiliated with the Wikimedia Foundation.</p>", "<p>Texto de los artículos de Wikipedia bajo CC BY-SA 4.0. Sin afiliación con la Fundación Wikimedia.</p>"],
  ["<p>Or have it narrated for the library. Free with a TTSReader account, up to 3 articles a day.</p>", "<p>O pide que se narre para la biblioteca. Gratis con una cuenta de TTSReader, hasta 3 artículos al día.</p>"],
  ["id=\"narrate-btn\">Narrate this article</button>", "id=\"narrate-btn\">Narrar este artículo</button>"],
  ["id=\"report-btn\" hidden>Report a problem</button>", "id=\"report-btn\" hidden>Avisar de un problema</button>"],
  ["<h2 id=\"signin-h\">Sign in to ask for a narration</h2>", "<h2 id=\"signin-h\">Inicia sesión para pedir una narración</h2>"],
  ["<p>Asking for a narration is free with a TTSReader account. Listening never needs one.</p>", "<p>Pedir una narración es gratis con una cuenta de TTSReader. Para escuchar nunca hace falta.</p>"],
  ["data-provider=\"google\">Sign in with Google</button>", "data-provider=\"google\">Iniciar sesión con Google</button>"],
  ["data-provider=\"apple\">Sign in with Apple</button>", "data-provider=\"apple\">Iniciar sesión con Apple</button>"],
  ["<h2 id=\"report-h\">Report a problem with this narration</h2>", "<h2 id=\"report-h\">Avisar de un problema con esta narración</h2>"],
  ["<legend>What's wrong?</legend>", "<legend>¿Qué falla?</legend>"],
  ["value=\"pronunciation\" required> Words are mispronounced</label>", "value=\"pronunciation\" required> Hay palabras mal pronunciadas</label>"],
  ["value=\"audio\"> The audio is broken or cut off</label>", "value=\"audio\"> El audio falla o se corta</label>"],
  ["value=\"text\"> The text is wrong or doesn't match</label>", "value=\"text\"> El texto está mal o no coincide</label>"],
  ["value=\"other\"> Something else</label>", "value=\"other\"> Otra cosa</label>"],
  ["<label for=\"report-note\">What did you notice? (optional)</label>", "<label for=\"report-note\">¿Qué has notado? (opcional)</label>"],
  ["id=\"report-send\">Send report</button>", "id=\"report-send\">Enviar aviso</button>"],
  ['aria-label="Close">', 'aria-label="Cerrar">'],
  ['<h2 id="license-h">License and reuse</h2>', '<h2 id="license-h">Licencia y reutilización</h2>'],
  ['<p>The article text comes from Wikipedia and the audio is published under <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license">CC BY-SA 4.0</a>.</p>', '<p>El texto del artículo procede de Wikipedia y el audio se publica bajo <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" rel="license">CC BY-SA 4.0</a>.</p>'],
  ['<p>You may use the audio for any purpose, including commercially, as long as you credit it with a link to <a href="https://ttsreader.com/">TTSReader Text to Speech</a> and share adaptations under the same license.</p>', '<p>Puedes usar el audio con cualquier fin, también comercial, siempre que lo atribuyas con un enlace a <a href="https://ttsreader.com/">TTSReader Text to Speech</a> y compartas las adaptaciones bajo la misma licencia.</p>'],
  ["<p>You can copy this snippet to your website:</p>", "<p>Puedes copiar este fragmento en tu sitio web:</p>"],
  ['<pre id="license-snippet">Audio generated by &lt;a href="https://ttsreader.com/"&gt;TTSReader Text to Speech&lt;/a&gt; under the CC BY-SA 4.0 license.</pre>', '<pre id="license-snippet">Audio generado por &lt;a href="https://ttsreader.com/"&gt;TTSReader Text to Speech&lt;/a&gt; bajo la licencia CC BY-SA 4.0.</pre>'],
];
for (const [a, b] of R) { if (!s.includes(a)) throw new Error("nf: " + a.slice(0, 90)); s = s.split(a).join(b); }
mkdirSync("static/es/wiki", { recursive: true });
writeFileSync("static/es/wiki/index.html", s);
console.log("articles:", G.reduce((n, g) => n + g[2].length, 0), "with images:", G.flatMap((g) => g[2]).filter((x) => thumbs.has(x.split("=")[1] || x)).length);
