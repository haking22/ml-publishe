const cheerio = require('cheerio');

const PROPERTY_TYPES = {
  1: 'Apartamento', 2: 'Casa', 3: 'Local Comercial', 5: 'Edificio', 6: 'Propiedad Turística',
  7: 'Nave', 8: 'Finca', 10: 'Penthouse', 11: 'Solar', 12: 'Villa', 13: 'Hotel', 14: 'Negocio', 15: 'Oficina'
};
const OPERATIONS = { 1: 'Venta', 2: 'Alquiler' };
const CURRENCIES = { 'US$': 'USD', 'RD$': 'DOP' };

// Accepts both public (plusval.com.do/propiedad/slug-46295) and CRM (crmv3.plusval.com.do/propiedades/46295) links.
function extractPropertyId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL inválida');
  }
  if (!/(^|\.)plusval\.com\.do$/.test(parsed.hostname)) {
    throw new Error('Solo se admiten links de plusval.com.do');
  }
  const match = parsed.pathname.match(/\/propiedad(?:es)?\/(?:.*-)?(\d+)\/?$/);
  if (!match) throw new Error('No se encontró el ID de la propiedad en el link');
  return match[1];
}

function readJsVar(html, name) {
  const match = html.match(new RegExp(`var ${name} = ("?)([^";\\n]*)\\1;`));
  return match ? match[2] : null;
}

function toNumber(text) {
  const match = String(text).replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function cleanDescription($, el) {
  return $(el)
    .find('p, li')
    .map((_, node) => $(node).text().replace(/ /g, ' ').trim())
    .get()
    .filter(Boolean)
    .join('\n');
}

async function scrapeProperty(url) {
  const id = extractPropertyId(url);
  const publicUrl = `https://plusval.com.do/propiedad/${id}`;

  const res = await fetch(publicUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`Plusval respondió ${res.status} para la propiedad ${id}`);
  const html = await res.text();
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

  return {
    id,
    sourceUrl: $('meta[property="og:url"]').attr('content') || publicUrl,
    title,
    price: toNumber(readJsVar(html, 'propertyPrice')),
    currency: CURRENCIES[coinTag] || coinTag,
    operation: OPERATIONS[readJsVar(html, 'propertyAction')] || null,
    propertyType: PROPERTY_TYPES[readJsVar(html, 'propertyType')] || null,
    description: cleanDescription($, $('.property-description').first()),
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
  for (let page = 1; page <= 25 && found.length < needed; page++) {
    base.searchParams.set('page', String(page));
    const res = await fetch(base, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) break;
    const ids = [...(await res.text()).matchAll(/href="(?:https:\/\/plusval\.com\.do)?\/propiedad\/(?:[a-z0-9-]*-)?(\d+)"/g)].map(m => m[1]);
    const fresh = ids.filter(id => !seen.has(id));
    if (fresh.length === 0) break;
    for (const id of fresh) {
      seen.add(id);
      if (!exclude.has(id) && found.length < needed) found.push(id);
    }
  }
  return found;
}

module.exports = { scrapeProperty, extractPropertyId, listPropertyIds };
