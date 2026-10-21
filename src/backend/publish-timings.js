const fs = require('node:fs/promises');
const path = require('node:path');

// One line per publication attempt with how long each stage took, so a slow batch can be explained later.
const FILE = process.env.PUBLISH_TIMINGS_FILE || path.join(__dirname, '..', '..', 'data', 'tiempos-publicacion.jsonl');

// marks: [[stage name, timestamp in ms], ...] in order; each stage lasts until the next mark (the last one, until `end`).
function stageDurations(marks, end) {
  return marks.map(([stage, at], i) => ({ stage, ms: (marks[i + 1]?.[1] ?? end) - at }));
}

async function recordTimings({ userId, batchId, propertyId, marks, result, end = Date.now() }) {
  if (!marks.length) return;
  const stages = stageDurations(marks, end);
  const totalMs = end - marks[0][1];
  const seconds = ms => (ms / 1000).toFixed(1);
  console.log(`[tiempos] ${propertyId} ${result} en ${seconds(totalMs)} s | ${stages.map(s => `${s.stage} ${seconds(s.ms)}`).join(' · ')}`);
  const line = { at: new Date(end).toISOString(), userId, batchId, propertyId: String(propertyId), result, totalMs, stages };
  try {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.appendFile(FILE, `${JSON.stringify(line)}\n`);
  } catch (err) {
    // Losing a timing line must never stop a batch.
    console.error('No se pudo guardar el tiempo de la publicación:', err.message);
  }
}

module.exports = { recordTimings, stageDurations, TIMINGS_FILE: FILE };
