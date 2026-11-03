#!/usr/bin/env node
// Informe de errores de publicación: escribe en reports/ los errores abiertos y la mejor resolución conocida.
// No corrige nada: la corrección la revisa una persona.

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const db = require('../src/backend/db');

const REPORTS = path.join(__dirname, '../reports');

// Mejor resolución conocida por tipo de error. Se amplía a medida que aparezcan errores nuevos.
const KNOWN = [
  { match: /no dejó elegir el barrio/i, fix: 'Mercado Libre bloqueó el campo Barrio. Esperar más antes de pedirlo al usuario y reintentar el botón Continuar. Si sigue bloqueado, el usuario lo escribe en Chrome.' },
  { match: /no dejó elegir la ciudad/i, fix: 'Mercado Libre bloqueó el campo Ciudad. Mismo tratamiento que Barrio: esperar, reintentar y pedir al usuario si sigue bloqueado.' },
  { match: /no se pudo confirmar "Ubicación"/i, fix: 'Continuar sigue desactivado tras la espera. Revisar qué dato falta en el diálogo "Necesitamos un dato más".' },
  { match: /ninguna coincide/i, fix: 'La dirección sugerida por Mercado Libre no coincide con la de Plusval. Ampliar la búsqueda por partes del sector.' },
  { match: /locator\.click: Timeout/i, fix: 'Un elemento cambió antes del clic. Reintentar con timeout corto y volver a buscar la opción.' },
];

const suggest = message => (KNOWN.find(k => k.match.test(message)) || { fix: 'Sin patrón conocido. Revisar el mensaje y la traza con TRACE=1.' }).fix;

async function main() {
  const { rows } = await db.query(
    `SELECT property_id, batch_id, stage, message, occurred_at
     FROM publish_errors WHERE status = 'abierto' ORDER BY occurred_at`
  );

  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const lines = [`# Errores de publicación, ${day}`, '', `Abiertos: ${rows.length}`, ''];
  if (!rows.length) {
    lines.push('No hay errores abiertos.');
  } else {
    lines.push('| Propiedad | Hora | Mensaje | Mejor resolución |', '| --- | --- | --- | --- |');
    for (const r of rows) {
      const when = new Date(r.occurred_at).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' });
      lines.push(`| ${r.property_id} | ${when} | ${r.message.replace(/\|/g, '/')} | ${suggest(r.message)} |`);
    }
  }

  // How the failures of the last 30 days were solved, so a fix done by hand can become a fix in the publisher.
  const { rows: solved } = await db.query(
    `SELECT DISTINCT ON (property_id) property_id, stage, message, resolution, resolved_from_stage, chosen_address, resolution_note, resolved_at
     FROM publish_errors WHERE status = 'resuelto' AND resolution IS NOT NULL AND resolved_at > NOW() - INTERVAL '30 days'
     ORDER BY property_id, resolved_at DESC, occurred_at DESC`
  );
  lines.push('', `## Cómo se resolvieron (últimos 30 días): ${solved.length}`, '');
  if (solved.length) {
    const cell = text => String(text || '').replace(/\|/g, '/').replace(/\n/g, ' ');
    lines.push('| Propiedad | Falló en | Mensaje | Resolución | Dirección elegida | Nota |', '| --- | --- | --- | --- | --- | --- |');
    for (const r of solved.sort((a, b) => new Date(b.resolved_at) - new Date(a.resolved_at))) {
      const how = r.resolved_from_stage ? `${r.resolution} desde ${r.resolved_from_stage}` : r.resolution;
      lines.push(`| ${r.property_id} | ${cell(r.stage)} | ${cell(r.message)} | ${cell(how)} | ${cell(r.chosen_address)} | ${cell(r.resolution_note)} |`);
    }
  }

  fs.mkdirSync(REPORTS, { recursive: true });
  const file = path.join(REPORTS, `errores-${day}.md`);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  console.log(`Informe: ${file} (${rows.length} abiertos)`);
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => process.exit(process.exitCode || 0));
