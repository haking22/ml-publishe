const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fsSync = require('node:fs');

// The batch loop lives in server.js, so these tests run it for real and stub only what touches Chrome, Plusval and the database.
const stub = (rel, exports) => {
  const file = require.resolve(path.join('..', 'src', rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const state = {};
let queue = Promise.resolve();
const exclusive = fn => {
  const run = queue.then(() => fn());
  queue = run.catch(() => {});
  return run;
};

let server, base;
const legalFile = path.join(fsSync.mkdtempSync(path.join(os.tmpdir(), 'mlp-legal-')), 'legal.json');
const timingsFile = path.join(fsSync.mkdtempSync(path.join(os.tmpdir(), 'mlp-timings-')), 'tiempos.jsonl');

before(async () => {
  stub('browser/chrome', { portFor: () => 9333, isLoggedIn: async () => state.loggedIn !== false, isRunning: async () => true, openChrome: async () => {}, clearMercadoLibreCookies: async () => {} });
  stub('browser/publisher', {
    publishProperty: (...args) => state.publish(...args),
    downloadPhotos: async images => { state.downloads.push(images); return []; }
  });
  stub('backend/services/scraper', {
    scrapeProperty: async url => {
      const id = url.split('/').pop();
      state.log.push(`scrape ${id}`);
      return { id, title: `Propiedad ${id}`, sourceUrl: url, images: state.images };
    },
    extractPropertyId: line => line.match(/(\d+)\s*$/)[1],
    listPropertyIds: async () => []
  });
  stub('backend/services/availability', { checkAvailability: async () => ({ available: true }) });
  stub('browser/listings', { pauseListing: async () => {}, deleteListing: async () => {}, mlCodeFromUrl: () => null });
  stub('browser/crm', { isCrmListUrl: () => false, listCrmPropertyIds: async () => [] });
  stub('backend/registry', {
    exclusive,
    getUserInventory: async () => [],
    isPublishedByUser: async id => state.alreadyPublished.has(String(id)),
    markPublished: async () => {},
    getDueForValidation: async () => []
  });
  stub('backend/publish-errors', {
    recordError: async (...args) => { state.recorded.push(args); },
    resolveErrors: async () => {}
  });
  stub('backend/auth', { currentUser: req => (req.headers['x-test-user'] === 'nobody' ? null : req.headers['x-test-user'] || '1'), getUserProfile: async () => ({}) });
  // User 1 has accepted the legal documents; user 2 has not.
  fsSync.writeFileSync(legalFile, JSON.stringify({ users: { 1: { version: '1.0', acceptedAt: new Date().toISOString() } } }));
  process.env.LEGAL_ACCEPTANCE_FILE = legalFile;

  process.env.AUTO_RETRY_PAUSE_MS = '1';
  process.env.PUBLISH_TIMINGS_FILE = timingsFile;
  const { app } = require('../src/backend/server');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

beforeEach(() => {
  state.loggedIn = true;
  state.recorded = [];
  state.alreadyPublished = new Set();
  state.publish = async () => ({ published: true, url: 'https://ml.example/1' });
  state.downloads = [];
  state.log = [];
  state.images = undefined;
});

const post = (url, body, signal, user) => fetch(`${base}${url}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
  body: JSON.stringify(body),
  signal
});

// Reads the NDJSON stream, calling onEvent for each line. The handler may return a promise.
async function readBatch(res, onEvent) {
  const events = [];
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const evt = JSON.parse(line);
      events.push(evt);
      await onEvent?.(evt);
    }
  }
  return events;
}

describe('Batch flow', () => {
  test('a failure records the stage it stopped at', async () => {
    state.publish = async () => ({ published: false, stopped: true, message: 'Falta un dato', resume: { stage: 'Ubicación', task: 'location_task', form: 'f1' } });
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/111', count: 1 });
    const events = await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'continue' });
    });
    assert.equal(state.recorded.length, 1);
    assert.equal(state.recorded[0][3], 'Ubicación');
    const done = events.find(e => e.type === 'batch-done');
    assert.equal(done.failed, 1);
    assert.equal(done.published, 0);
  });

  test('a failure with no stage records null instead of breaking', async () => {
    state.publish = async () => ({ published: false, message: 'Algo falló' });
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/112', count: 1 });
    await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'continue' });
    });
    assert.equal(state.recorded[0][3], null);
  });

  test('an item published meanwhile is skipped without asking the user', async () => {
    state.alreadyPublished.add('113');
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/113', count: 1 });
    const events = await readBatch(res);
    const item = events.find(e => e.type === 'item-done');
    assert.equal(item.status, 'skipped');
    assert.equal(events.some(e => e.type === 'awaiting-decision'), false);
    const done = events.find(e => e.type === 'batch-done');
    assert.equal(done.published, 0);
    assert.equal(done.failed, 0);
    assert.equal(state.recorded.length, 0);
  });

  test('retry runs the same item again and publishes it', async () => {
    let calls = 0;
    state.publish = async () => (++calls === 1
      ? { published: false, stopped: true, message: 'Falta un dato', resume: { stage: 'Ubicación', task: 'location_task', form: 'f2' } }
      : { published: true, url: 'https://ml.example/2' });
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/114', count: 1 });
    const events = await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'retry' });
    });
    assert.equal(calls, 2);
    assert.equal(events.find(e => e.type === 'batch-done').published, 1);
  });

  // publishProperty throws (with where it stopped) when Chrome or Mercado Libre stalled on a step.
  const stall = (stage, form = null) => Object.assign(new Error('No se pudo publicar. Causa: Timeout 60000ms exceeded.'), { resume: { stage, task: undefined, form } });

  test('a stall is retried once on its own, from where it stopped, without asking the user', async () => {
    const seen = [];
    state.publish = async (...args) => {
      seen.push(args[4]?.resume || null);
      if (seen.length === 1) throw stall('Fotos', 'f10');
      return { published: true, url: 'https://ml.example/10' };
    };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/130', count: 1 });
    const events = await readBatch(res);
    assert.equal(seen.length, 2);
    assert.deepEqual(seen[1], { stage: 'Fotos', task: undefined, form: 'f10' });
    assert.equal(events.some(e => e.type === 'awaiting-decision'), false);
    assert.ok(events.some(e => e.type === 'retrying' && e.auto === true));
    assert.equal(events.filter(e => e.type === 'item-done' && e.status === 'failed').length, 0);
    assert.equal(events.find(e => e.type === 'batch-done').published, 1);
    assert.equal(state.recorded.length, 0, 'a failure that cleared on the retry leaves no error behind');
  });

  test('a second stall is not retried again: it is recorded and the user decides', async () => {
    let calls = 0;
    state.publish = async () => { calls++; throw stall('Título y descripción'); };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/131', count: 1 });
    const events = await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'continue' });
    });
    assert.equal(calls, 2);
    assert.equal(state.recorded.length, 1);
    assert.equal(state.recorded[0][3], 'Título y descripción');
    assert.equal(events.find(e => e.type === 'batch-done').failed, 1);
  });

  test('a stall while publishing is never retried automatically, so a listing is not published twice', async () => {
    let calls = 0;
    state.publish = async () => { calls++; throw stall('Publicando', 'f11'); };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/132', count: 1 });
    await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'continue' });
    });
    assert.equal(calls, 1);
    assert.equal(state.recorded[0][3], 'Publicando');
  });

  test('an error that did not come from a stalled step (no place to resume) is not retried', async () => {
    let calls = 0;
    state.publish = async () => { calls++; throw new Error('Agrega tu celular en tu perfil antes de publicar.'); };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/133', count: 1 });
    await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'continue' });
    });
    assert.equal(calls, 1);
  });

  const twoProperties = (a, b) => `https://plusval.com.do/propiedad/${a}\nhttps://plusval.com.do/propiedad/${b}`;

  test('when Chrome stops responding the batch stops at once, without errors on the properties or asking', async () => {
    let calls = 0;
    state.publish = async () => {
      calls++;
      throw Object.assign(new Error('Chrome no responde. Ciérralo y vuelve a abrirlo desde la app.'), { chromeUnresponsive: true });
    };
    const res = await post('/api/ml/batch', { source: twoProperties(140, 141), count: 2 });
    const events = await readBatch(res);
    assert.equal(calls, 1, 'the second property is not tried against a hung Chrome');
    assert.equal(events.some(e => e.type === 'awaiting-decision'), false);
    assert.equal(state.recorded.length, 0);
    assert.equal(events.find(e => e.type === 'item-done').status, 'skipped');
    const done = events.find(e => e.type === 'batch-done');
    assert.match(done.message, /Chrome no responde/);
    assert.equal(done.cancelled, true);
  });

  test('the next property is read and its photos downloaded while the current one publishes', async () => {
    state.images = ['https://cdn.example/1-full.jpg'];
    const prefetched = [];
    state.publish = async property => {
      prefetched.push(Boolean(property.prefetchedPhotos));
      state.log.push(`publish start ${property.id}`);
      await new Promise(r => setTimeout(r, 50));
      state.log.push(`publish end ${property.id}`);
      return { published: true, url: `https://ml.example/${property.id}` };
    };
    const res = await post('/api/ml/batch', { source: twoProperties(150, 151), count: 2 });
    await readBatch(res);
    assert.ok(state.log.indexOf('scrape 151') < state.log.indexOf('publish end 150'), state.log.join(' | '));
    assert.equal(state.downloads.length, 2);
    assert.deepEqual(prefetched, [true, true]);
  });

  test('a retry does not reuse the photos prepared for the first try', async () => {
    state.images = ['https://cdn.example/1-full.jpg'];
    const prefetched = [];
    state.publish = async property => {
      prefetched.push(Boolean(property.prefetchedPhotos));
      if (prefetched.length === 1) throw stall('Fotos', 'f12');
      return { published: true, url: 'https://ml.example/12' };
    };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/152', count: 1 });
    await readBatch(res);
    assert.deepEqual(prefetched, [true, false]);
  });

  test('each publication leaves a line with how long every stage took', async () => {
    state.publish = async (property, onProgress) => {
      for (const stage of ['Abriendo formulario', 'Categoría', 'Fotos']) onProgress({ stage, index: 0, total: 8 });
      return { published: true, url: 'https://ml.example/13' };
    };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/153', count: 1 });
    await readBatch(res);
    // The line is written in the background so it never slows the batch: wait for it.
    const read = () => (fsSync.existsSync(timingsFile) ? fsSync.readFileSync(timingsFile, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
    for (let i = 0; i < 50 && !read().some(l => l.propertyId === '153'); i++) await new Promise(r => setTimeout(r, 20));
    const line = read().find(l => l.propertyId === '153');
    assert.equal(line.result, 'publicada');
    assert.deepEqual(line.stages.map(s => s.stage), ['Preparar', 'En cola', 'Abriendo formulario', 'Categoría', 'Fotos']);
    assert.ok(line.stages.every(s => s.ms >= 0));
    assert.equal(line.totalMs, line.stages.reduce((sum, s) => sum + s.ms, 0));
  });

  const failWithOptions = () => ({
    published: false, stopped: true, message: 'ninguna coincide',
    resume: { stage: 'Ubicación', form: 'f3' },
    choice: { field: 'dirección', wanted: 'Av. España, Santo Domingo Este', options: ['Av. España, Punta Cana, República Dominicana', 'Av. España, Santo Domingo Este, República Dominicana'] }
  });

  test('retry with a suggestion the user picked hands exactly that suggestion to the publisher', async () => {
    const seen = [];
    state.publish = async (...args) => {
      seen.push(args[4]?.resume || null);
      return seen.length === 1 ? failWithOptions() : { published: true, url: 'https://ml.example/3' };
    };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/117', count: 1 });
    const events = await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') {
        const ok = await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'retry', answer: 'av. espana, santo domingo este, republica dominicana' });
        assert.equal(ok.status, 200);
      }
    });
    assert.equal(seen.length, 2);
    assert.equal(seen[1].chosenAddress, 'Av. España, Santo Domingo Este, República Dominicana');
    assert.equal(seen[1].stage, 'Ubicación');
    assert.equal(events.find(e => e.type === 'batch-done').published, 1);
  });

  test('retry with the wanted text (already typed in Chrome) does not choose an address', async () => {
    const seen = [];
    state.publish = async (...args) => {
      seen.push(args[4]?.resume || null);
      return seen.length === 1 ? failWithOptions() : { published: true, url: 'https://ml.example/4' };
    };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/118', count: 1 });
    await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'retry', answer: 'Av. España, Santo Domingo Este' });
    });
    assert.equal(seen.length, 2);
    assert.equal(seen[1].chosenAddress, undefined);
  });

  test('retry with an answer that is not an option is refused and the batch keeps waiting', async () => {
    state.publish = async () => failWithOptions();
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/119', count: 1 });
    let refused;
    await readBatch(res, async evt => {
      if (evt.type === 'awaiting-decision') {
        refused = await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'retry', answer: 'otra cosa' });
        await post('/api/ml/batch/decision', { batchId: evt.batchId, action: 'stop' });
      }
    });
    assert.equal(refused.status, 400);
  });

  test('without a Mercado Libre session the batch does not start and publishes nothing', async () => {
    state.loggedIn = false;
    let calls = 0;
    state.publish = async () => { calls++; return { published: true, url: 'https://ml.example/12' }; };
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/130', count: 1 });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /no tiene sesión iniciada/);
    assert.equal(calls, 0);
    assert.deepEqual(state.log, [], 'not even Plusval is read');
  });

  test('Detener while the publication waits for the queue never publishes it', async () => {
    let calls = 0;
    state.publish = async () => { calls++; return { published: true, url: 'https://ml.example/9' }; };
    // Something else (a sync, another user) holds the shared queue.
    let release;
    const held = exclusive(() => new Promise(resolve => { release = resolve; }));
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/116', count: 1 });
    let stopSent = false, batchId;
    const events = await readBatch(res, async evt => {
      if (evt.type === 'item-info' && !stopSent) {
        stopSent = true;
        await post('/api/ml/batch/stop', { batchId });
        release();
      }
      if (evt.type === 'plan') batchId = evt.batchId;
    });
    await held;
    assert.equal(calls, 0);
    assert.equal(events.find(e => e.type === 'item-done').message, 'Detenido antes de publicar');
    assert.equal(events.find(e => e.type === 'batch-done').published, 0);
  });

  test('Detener during a publication lets it finish and starts no other', async () => {
    let release, calls = 0;
    const gate = new Promise(resolve => { release = resolve; });
    state.publish = async () => { calls++; await gate; return { published: true, url: 'https://ml.example/10' }; };
    const source = ['120', '121', '122'].map(id => `https://plusval.com.do/propiedad/${id}`).join('\n');
    const res = await post('/api/ml/batch', { source, count: 3 });
    let batchId, stopStatus;
    const events = await readBatch(res, async evt => {
      if (evt.type === 'plan') batchId = evt.batchId;
      // The first property is halfway through Mercado Libre's form when Detener is pressed.
      if (evt.type === 'item-info' && evt.index === 0) {
        await new Promise(resolve => setTimeout(resolve, 50));
        stopStatus = (await post('/api/ml/batch/stop', { batchId })).status;
        release();
      }
    });
    assert.equal(stopStatus, 200);
    assert.equal(calls, 1);
    assert.deepEqual(events.filter(e => e.type === 'item-start').map(e => e.id), ['120']);
    const done = events.find(e => e.type === 'batch-done');
    assert.equal(done.published, 1);
    assert.equal(done.cancelled, true);
  });

  test('Detener and leaving the page right away, as the button does, still starts no other', async () => {
    let release, calls = 0;
    const gate = new Promise(resolve => { release = resolve; });
    state.publish = async () => { calls++; await gate; return { published: true, url: 'https://ml.example/11' }; };
    const source = ['123', '124'].map(id => `https://plusval.com.do/propiedad/${id}`).join('\n');
    const controller = new AbortController();
    const res = await post('/api/ml/batch', { source, count: 2 }, controller.signal);
    let batchId;
    await readBatch(res, async evt => {
      if (evt.type === 'plan') batchId = evt.batchId;
      if (evt.type === 'item-info') {
        await post('/api/ml/batch/stop', { batchId });
        controller.abort();
      }
    }).catch(() => {});
    release();
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(calls, 1);
  });

  test('closing the page while an item fails does not hold the lock for the decision timeout', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    state.publish = async () => {
      await gate;
      return { published: false, stopped: true, message: 'Falló después de cerrar', resume: { stage: 'Fotos', task: 'picture_uploader_task', form: 'f3' } };
    };
    const controller = new AbortController();
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/115', count: 1 }, controller.signal);
    const reader = readBatch(res).catch(() => {});
    // Wait for the plan event to arrive, then leave while publishProperty is still running.
    await new Promise(resolve => setTimeout(resolve, 300));
    controller.abort();
    await new Promise(resolve => setTimeout(resolve, 300));
    release();
    await reader;

    // A second job on the global queue must not be left waiting behind a 30-minute decision.
    const second = await Promise.race([
      exclusive(async () => 'ran'),
      new Promise(resolve => setTimeout(() => resolve('blocked'), 2000))
    ]);
    assert.equal(second, 'ran');
    assert.equal(state.recorded.length, 1);
    assert.equal(state.recorded[0][3], 'Fotos');
  });
});

describe('Legal acceptance per user', () => {
  test('a user who has not accepted cannot publish, even if another user accepted', async () => {
    const res = await post('/api/ml/batch', { source: 'https://plusval.com.do/propiedad/120', count: 1 }, undefined, '2');
    assert.equal(res.status, 403);
  });

  test('accepting records it only for that user', async () => {
    const res = await post('/api/legal/accept', { version: '1.0', accepted: true }, undefined, '3');
    assert.equal(res.status, 200);
    const saved = JSON.parse(fsSync.readFileSync(legalFile, 'utf8'));
    assert.ok(saved.users[3]);
    assert.ok(saved.users[1]);
    assert.equal(saved.users[2], undefined);
  });
});
