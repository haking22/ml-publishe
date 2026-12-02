// Compares the user's active Mercado Libre listings with the inventory and finds the ones missing from it.
// Mercado Libre is only read. The inventory gets new rows, and rows whose listing Mercado Libre no longer shows are
// removed (see findGoneFromMercadoLibre); the rest are never touched.
// Every outside dependency is injected, so the logic runs against fakes in tests.

const ML_CODE = /MRD-?(\d{6,})/i;

function mlCodeOf(value) {
  const match = String(value || '').match(ML_CODE);
  return match ? match[1] : null;
}

// Each listing description ends with "ID: <Plusval id>".
function plusvalIdFrom(text) {
  const all = [...String(text || '').matchAll(/\bID:\s*(\d{3,})/g)];
  return all.length ? all[all.length - 1][1] : null;
}

// cachedIds: Mercado Libre code -> Plusval id read on an earlier sync; those listings are not opened again.
// rememberId stores each id read now, so the next sync skips it too.
async function syncInventory({
  listings, inventoryRows, fetchDescription, checkAvailability, insertIfMissing,
  cachedIds = new Map(), rememberId = async () => {},
  apply = false, onProgress = () => {}, shouldStop = () => false
}) {
  if (!listings.length) throw new Error('Mercado Libre devolvió 0 anuncios: puede ser un fallo de lectura, no se cambia nada.');

  // Rows removed from the inventory count as existing too, so they are never brought back or overwritten.
  const knownCodes = new Set(inventoryRows.map(r => mlCodeOf(r.ml_url) || mlCodeOf(r.ml_item_id)).filter(Boolean));
  const knownIds = new Set(inventoryRows.map(r => String(r.property_id)));

  const result = {
    leidos: listings.length, ya_en_inventario: 0, por_agregar: [], agregados: [],
    ya_existe_por_id: [], no_disponibles: [], sin_id: [], errores: [], detenido: false
  };
  // Plusval id -> what was decided for it, so a second listing of the same property gets the same answer.
  const decided = new Map();
  let done = 0;
  const progress = () => onProgress({ done, total: listings.length, ...summaryCounts(result) });

  for (const item of listings) {
    if (shouldStop()) { result.detenido = true; break; }
    try {
      if (knownCodes.has(item.code)) {
        result.ya_en_inventario++;
      } else {
        let id = cachedIds.get(item.code) || null;
        if (!id) {
          id = plusvalIdFrom(await fetchDescription(item));
          // Losing the cache only costs a page read next time; it never stops the sync.
          if (id) await Promise.resolve(rememberId(item.code, id)).catch(() => {});
        }
        if (!id) {
          result.sin_id.push(item.code);
        } else if (knownIds.has(id)) {
          result.ya_existe_por_id.push({ id, code: item.code });
        } else if (decided.has(id)) {
          // Same property, second listing: report it with its own code so it can be handled too.
          const first = decided.get(id);
          if (first.kind === 'no_disponible') result.no_disponibles.push({ id, code: item.code, motivo: first.motivo });
          else result.ya_existe_por_id.push({ id, code: item.code });
        } else {
          const check = await checkAvailability(id);
          if (check.available === true) {
            decided.set(id, { kind: 'por_agregar' });
            result.por_agregar.push({ id, code: item.code, title: item.title, url: item.url });
          } else {
            const motivo = check.available === false ? 'Ya no está en Plusval' : 'No se pudo comprobar en Plusval';
            decided.set(id, { kind: 'no_disponible', motivo });
            result.no_disponibles.push({ id, code: item.code, motivo });
          }
        }
      }
    } catch (err) {
      // A verification page or captcha makes every later read fail too: stop instead of reporting them one by one.
      // Chrome or its tab closed: every later read fails the same way, so the run ends here with one clear error.
      if (err.blocked || isClosedBrowserError(err)) throw err;
      result.errores.push({ code: item.code, motivo: err.message });
    }
    done++;
    progress();
  }

  if (apply) {
    for (const row of result.por_agregar) {
      if (shouldStop()) { result.detenido = true; break; }
      const inserted = await insertIfMissing({
        property_id: row.id, title: row.title, source_url: `https://plusval.com.do/propiedad/${row.id}`,
        ml_url: row.url, ml_item_id: row.code
      });
      if (inserted) result.agregados.push(row.id);
    }
  }
  return result;
}

function isClosedBrowserError(err) {
  return /Target .*closed|browser has been closed|has been disconnected|Target page, context or browser/i.test(String(err?.message || ''));
}

function summaryCounts(r) {
  return {
    ya_en_inventario: r.ya_en_inventario, por_agregar: r.por_agregar.length,
    no_disponibles: r.no_disponibles.length, sin_id: r.sin_id.length, errores: r.errores.length,
    duplicados: r.ya_existe_por_id.length
  };
}

// Inventory rows whose listing Mercado Libre no longer shows (neither active nor paused). The active list alone is not
// enough: a paused listing is in the inventory but not in it, so every row missing from the active list is checked
// one by one with checkPresence. Only a confirmed 'absent' goes to quitar; an unknown answer keeps the row.
async function findGoneFromMercadoLibre({ inventoryRows, activeCodes, checkPresence, shouldStop = () => false }) {
  const result = { quitar: [], presentes: 0, sin_comprobar: [], detenido: false };
  const withCode = inventoryRows
    .filter(row => !row.deleted_at)
    .map(row => ({ row, code: mlCodeOf(row.ml_url) || mlCodeOf(row.ml_item_id) }))
    .filter(({ code }) => code);
  for (const { row, code } of withCode) {
    if (shouldStop()) { result.detenido = true; break; }
    if (activeCodes.has(code)) { result.presentes++; continue; }
    try {
      const presence = await checkPresence(code);
      if (presence === 'absent') result.quitar.push({ property_id: row.property_id, code });
      else if (presence === 'present') result.presentes++;
      else result.sin_comprobar.push({ code, motivo: 'No se pudo comprobar en Mercado Libre' });
    } catch (err) {
      if (err.blocked || err.stopped) throw err;
      result.sin_comprobar.push({ code, motivo: err.message });
    }
  }
  return result;
}

module.exports = { syncInventory, findGoneFromMercadoLibre, plusvalIdFrom, mlCodeOf };
