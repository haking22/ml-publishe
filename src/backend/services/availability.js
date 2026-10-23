const cheerio = require('cheerio');

// A Plusval listing is available when its public page still has a title.
// Missing pages (404) and pages without a title count as unavailable.
function parseAvailability(html) {
  const $ = cheerio.load(String(html || ''));
  const title = $('h1').first().text().trim();
  return { available: Boolean(title), title: title || null };
}

// Reads the page only up to the end of its title (about a fifth of it): the rest is not needed.
async function readUntilTitle(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (/<\/h1>/i.test(html)) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return html;
}

async function checkAvailability(propertyId) {
  const id = String(propertyId);
  const url = `https://plusval.com.do/propiedad/${id}`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (res.status === 404 || res.status === 410) return { id, available: false, reason: 'La ficha ya no existe en Plusval' };
    if (!res.ok) return { id, available: null, reason: `Plusval respondió ${res.status}; no se pudo comprobar` };
    const { available, title } = parseAvailability(await readUntilTitle(res));
    return available
      ? { id, available: true, title }
      : { id, available: false, reason: 'La ficha no tiene título: probablemente ya no está publicada' };
  } catch (err) {
    return { id, available: null, reason: `No se pudo consultar Plusval: ${err.message}` };
  }
}

module.exports = { checkAvailability, parseAvailability, readUntilTitle };
