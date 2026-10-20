// Builds the Mercado Libre title from type, operation, rooms, area and place, since Plusval titles are
// short or repeated. Only the project name (before ":" or ".") is kept from the Plusval title.
const MAX_TITLE = 100;

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const number = n => (Number(n) > 0 ? Number(n) : null);

// "QUINTAS DEL VALLE: Proyecto de casas..." -> "Quintas Del Valle"; plain titles have no project name.
function projectName(title) {
  const match = clean(title).match(/^([^:.]{3,40})[:.]\s+\S/);
  if (!match) return null;
  const name = match[1].trim();
  // Only a name written in capitals or title case counts; "Apartamento en venta. Naco" is a sentence.
  if (/\b(en|de|con|para)\b/.test(name) && name !== name.toUpperCase()) return null;
  return name.split(' ').map(w => (w.length > 2 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join(' ');
}

function specs(p) {
  const out = [];
  const beds = number(p.bedrooms), baths = number(p.bathrooms), parking = number(p.parking);
  const area = number(p.coveredArea) || number(p.totalArea);
  if (beds) out.push(`${beds} ${beds === 1 ? 'Habitación' : 'Habitaciones'}`);
  if (baths) out.push(`${baths} ${baths === 1 ? 'Baño' : 'Baños'}`);
  if (parking) out.push(`${parking} ${parking === 1 ? 'Parqueo' : 'Parqueos'}`);
  if (area) out.push(`${Math.round(area)} m²`);
  return out;
}

// Drops trailing pieces until the title fits, so a word is never cut in half.
function fit(parts, max = MAX_TITLE) {
  const list = parts.filter(Boolean);
  while (list.length > 2 && list.join(' - ').length > max) list.pop();
  return list.join(' - ').slice(0, max).trim();
}

function buildTitle(property) {
  const original = clean(property?.title);
  if (!property?.propertyType) return original;
  const operation = property.operation === 'Alquiler' ? 'en Alquiler' : property.operation === 'Venta' ? 'en Venta' : '';
  const place = [clean(property.location?.sector), clean(property.location?.city)].filter(Boolean)
    .filter((v, i, a) => a.findIndex(x => x.toLowerCase() === v.toLowerCase()) === i).join(', ');
  const head = [property.propertyType, operation, place && `en ${place}`].filter(Boolean).join(' ');
  const project = projectName(original);
  const title = fit([project, head, ...specs(property)]);
  // Without a place or any spec the composed title would be just the type: keep the original then.
  return title.length >= 25 ? title : original;
}

module.exports = { buildTitle, projectName, MAX_TITLE };
