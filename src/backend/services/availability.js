const cheerio = require('cheerio');

// A Plusval listing is available when its public page still has a title.
// Missing pages (404) and pages without a title count as unavailable.
function parseAvailability(html) {
  const $ = cheerio.load(String(html || ''));
  const title = $('h1').first().text().trim();
  return { available: Boolean(title), title: title || null };
}

async function checkAvailability(propertyId) {
  const id = String(propertyId);
  const url = `https://plusval.com.do/propiedad/${id}`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (res.status === 404 || res.status === 410) return { id, available: false, reason: 'La ficha ya no existe en Plusval' };
    if (!res.ok) return { id, available: null, reason: `Plusval respondió ${res.status}; no se pudo comprobar` };
    const { available, title } = parseAvailability(await res.text());
    return available
      ? { id, available: true, title }
      : { id, available: false, reason: 'La ficha no tiene título: probablemente ya no está publicada' };
  } catch (err) {
    return { id, available: null, reason: `No se pudo consultar Plusval: ${err.message}` };
  }
}

module.exports = { checkAvailability, parseAvailability };
