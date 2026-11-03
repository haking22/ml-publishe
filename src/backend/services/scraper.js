const cheerio = require('cheerio');

const PROPERTY_TYPES = {
  1: 'Apartamento', 2: 'Casa', 3: 'Local Comercial', 5: 'Edificio', 6: 'Propiedad Turística',
  7: 'Nave', 8: 'Finca', 10: 'Penthouse', 11: 'Solar', 12: 'Villa', 13: 'Hotel', 14: 'Negocio', 15: 'Oficina'
};
const OPERATIONS = { 1: 'Venta', 2: 'Alquiler' };
const CURRENCIES = { 'US$': 'USD', 'RD$': 'DOP' };
// A Plusval page that stops answering must not hold the publishing queue forever.
const PLUSVAL_TIMEOUT_MS = 30000;
const PLUSVAL_ATTEMPTS = 3;
const PLUSVAL_RETRY_PAUSE_MS = Number(process.env.PLUSVAL_RETRY_PAUSE_MS) || 5000;

// Accepts both public (plusval.com.do/propiedad/slug-46295) and CRM (crmv3.plusval.com.do/propiedades/46295) links.
function extractPropertyId(url) {
  if (String(url).length > 2048) throw new Error('El link es demasiado largo');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL inválida');
  }
  if (!/(^|\.)plusval\.com\.do$/.test(parsed.hostname)) {
    throw new Error('Solo se admiten links de plusval.com.do');
  }
  const match = parsed.pathname.match(/\/propiedad(?:es)?\/(?:[^/]*-)?(\d+)\/?$/);
  if (!match) throw new Error('Este link no parece una ficha de Plusval. Pega el link de la propiedad.');
  return match[1];
}

function readJsVar(html, name) {
  const match = html.match(new RegExp(`var ${name} = ("?)([^";\\n]*)\\1;`));
  if (!match) return null;
  // Plusval writes accents as JS escapes ("España"); without decoding them the sector never matches Mercado Libre's suggestions.
  if (match[1]) {
    try { return JSON.parse(`"${match[2]}"`); } catch { /* keep the raw text */ }
  }
  return match[2];
}

function toNumber(text) {
  const match = String(text).replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
}

// Descriptions go to Mercado Libre as plain text: no markup, no emoji, no decorative symbols.
function toPlainText(text) {
  return String(text)
    // Plusval sometimes stores accents as a separate mark (n + ~ instead of ñ): Mercado Libre rejects those as emoji.
    .normalize('NFC')
    .replace(/\p{M}/gu, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u20e3]/gu, '')
    .replace(/[\u2190-\u21ff\u2700-\u27bf\u2b00-\u2bff]/g, '')
    // Plusval stores its emoji as literal question marks; keep real Spanish questions (with ¿).
    .split('\n').map(line => (line.includes('¿') ? line.replace(/\?{2,}/g, '?') : line.replace(/\?+/g, ''))).join('\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanDescription($, el) {
  const fromBlocks = toPlainText($(el)
    .find('p, li')
    .map((_, node) => $(node).text().replace(/\u00a0/g, ' ').trim())
    .get()
    .filter(Boolean)
    .join('\n'));
  // Some listings put the text in headings and divs instead of paragraphs.
  return fromBlocks || toPlainText($(el).text().replace(/\u00a0/g, ' '));
}

// Amenities listed under "Características" on the Plusval page, as plain text.
function readAmenities($) {
  const items = $('ul.feature-list li').map((_, li) => toPlainText($(li).text())).get().filter(Boolean);
  return [...new Set(items)];
}

async function scrapeProperty(url) {
  const id = extractPropertyId(url);
  const publicUrl = `https://plusval.com.do/propiedad/${id}`;

  let res, html;
  // Plusval sometimes stalls for a minute and then answers normally (27 Oct: nine properties in a row):
  // try a few times, waiting a bit longer each time, before failing the property.
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(publicUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(PLUSVAL_TIMEOUT_MS) });
      if (res.ok) html = await res.text();
      break;
    } catch (err) {
      const stalled = err.name === 'TimeoutError' || err.name === 'TypeError';
      if (stalled && attempt < PLUSVAL_ATTEMPTS) {
        await new Promise(r => setTimeout(r, PLUSVAL_RETRY_PAUSE_MS * attempt));
        continue;
      }
      if (err.name === 'TimeoutError') throw new Error(`Plusval no respondió a tiempo con la propiedad ${id} (${attempt} intentos). Vuelve a intentar.`);
      throw err;
    }
  }
  if (!res.ok) throw new Error(`No encontramos la propiedad ${id} en Plusval. Revisa el link.`);
  const $ = cheerio.load(html);

  const title = $('h1').first().text().trim();
  if (!title) throw new Error(`La propiedad ${id} no existe o no está publicada`);

  const features = {};
  $('.feature').each((_, el) => {
    const label = $(el).find('p').eq(1).text().trim().toLowerCase();
    features[label] = $(el).find('p').eq(0).text().trim();
  });
  const featureValue = (...keys) => {
    const key = Object.keys(features).find(k => keys.some(prefix => k.startsWith(prefix)));
    return key ? toNumber(features[key]) : null;
  };

  const images = $('.property-slide-images img')
    .map((_, img) => $(img).attr('data-flickity-lazyload') || $(img).attr('src'))
    .get()
    .filter(src => src && src.startsWith('http'));

  const coinTag = readJsVar(html, 'propertyCoinTag');
  const amenities = readAmenities($);
  const baseDescription = cleanDescription($, $('.property-description').first());

  return {
    id,
    sourceUrl: $('meta[property="og:url"]').attr('content') || publicUrl,
    title,
    price: toNumber(readJsVar(html, 'propertyPrice')),
    currency: CURRENCIES[coinTag] || coinTag,
    operation: OPERATIONS[readJsVar(html, 'propertyAction')] || null,
    propertyType: PROPERTY_TYPES[readJsVar(html, 'propertyType')] || null,
    description: [baseDescription, amenities.length ? `Características: ${amenities.join(', ')}.` : ''].filter(Boolean).join('\n\n'),
    amenities,
    images: [...new Set(images)],
    bedrooms: featureValue('hab'),
    bathrooms: featureValue('baño'),
    parking: featureValue('parqueo'),
    coveredArea: featureValue('construc'),
    totalArea: featureValue('terreno', 'solar'),
    location: {
      sector: readJsVar(html, 'propertySector'),
      city: readJsVar(html, 'propertyCity'),
      latitude: Number(readJsVar(html, 'propertyLatitude')) || null,
      longitude: Number(readJsVar(html, 'propertyLongitude')) || null
    }
  };
}

// Walks ?page=1,2,… of a plusval.com.do listing/search URL collecting property IDs not in `exclude`.
async function listPropertyIds(searchUrl, needed, exclude = new Set()) {
  let base;
  try {
    base = new URL(searchUrl);
  } catch {
    throw new Error('El link de búsqueda no es válido');
  }
  if (!/(^|\.)plusval\.com\.do$/.test(base.hostname)) throw new Error('Solo se admiten búsquedas de plusval.com.do');

  const found = [];
  const seen = new Set();
  // No page limit: the loop ends when Plusval runs out of results (a page with no new IDs, or an error page).
  for (let page = 1; found.length < needed; page++) {
    base.searchParams.set('page', String(page));
    let text;
    try {
      const res = await fetch(base, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(PLUSVAL_TIMEOUT_MS) });
      if (!res.ok) break;
      text = await res.text();
    } catch (err) {
      if (err.name === 'TimeoutError') throw new Error('La búsqueda de Plusval no respondió a tiempo. Vuelve a intentar.');
      throw err;
    }
    const ids = [...text.matchAll(/href="(?:https:\/\/plusval\.com\.do)?\/propiedad\/(?:[a-z0-9-]*-)?(\d+)"/g)].map(m => m[1]);
    const fresh = ids.filter(id => !seen.has(id));
    if (fresh.length === 0) break;
    for (const id of fresh) {
      seen.add(id);
      if (!exclude.has(id) && found.length < needed) found.push(id);
    }
  }
  return found;
}

module.exports = { scrapeProperty, extractPropertyId, listPropertyIds, toPlainText, readJsVar };
