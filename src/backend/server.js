require('dotenv').config({ quiet: true, path: require('node:path').join(__dirname, '..', '..', '.env') });

const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const express = require('express');
const chrome = require('../browser/chrome');
const { publishProperty, prewarmListing, downloadPhotos } = require('../browser/publisher');
const { scrapeProperty, extractPropertyId, listPropertyIds } = require('./services/scraper');
const { checkAvailability } = require('./services/availability');
const { pauseListing, deleteListing, reactivateListing, mlCodeFromUrl, readActiveListings, readPausedListings, readListingDescription, openListingSession, checkListingPresence } = require('../browser/listings');
const { syncInventory, findGoneFromMercadoLibre } = require('./services/ml-sync');
const { isCrmListUrl, listCrmPropertyIds } = require('../browser/crm');
const registry = require('./registry');
const { recordError, resolveErrors } = require('./publish-errors');
const { recordTimings } = require('./publish-timings');

const auth = require('./auth');
const { normalizeVideoUrl } = require('./video-url');

const { corsMiddleware } = require('./cors');
const { securityHeaders, csrfGuard, rateLimit, forceHttps, securityLog } = require('./security');
const { errorHandler } = require('./error-handler');
const { installProcessGuards } = require('./process-guards');
const { notify } = require('./notify');
const { askByEmail, repliesEnabled } = require('./email-decision');

const app = express();
// Railway and most hosts terminate TLS in a proxy; trust it so secure cookies and req.ip work.
app.set('trust proxy', 1);
app.use(forceHttps());
app.use(securityHeaders());
app.use(corsMiddleware());
app.use(csrfGuard());
// A brake for floods only: the page asks for a few things per second at most.
app.use('/api', rateLimit({ windowMs: 10 * 60 * 1000, max: 6000, event: 'api_flood' }));
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

app.get('/healthz', (req, res) => res.json({ ok: true }));

const PUBLIC_PATHS = ['/login.html', '/tokens.css', '/styles-improved.css', '/api/login', '/api/register', '/api/logout', '/healthz'];
app.use((req, res, next) => {
  if (PUBLIC_PATHS.includes(req.path) || req.path.startsWith('/legal/') || auth.currentUser(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  res.redirect('/login.html');
});

// A person mistyping a password sends a few requests; a script guessing passwords sends hundreds.
const loginLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, event: 'login_flood', message: 'Demasiados intentos de entrar desde esta red. Espera unos minutos.' });
const registerLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, event: 'register_flood', message: 'Demasiadas cuentas nuevas desde esta red. Intenta más tarde.' });
// REGISTRATION_OPEN=false closes sign-up: accounts are then created with `npm run add-user`.
const REGISTRATION_OPEN = !/^(0|false|no)$/i.test(process.env.REGISTRATION_OPEN || '');

app.post('/api/login', loginLimit, async (req, res) => {
  const result = await auth.login(req, String(req.body?.user || ''), String(req.body?.password || ''));
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.setHeader('Set-Cookie', result.cookie);
  res.json({ ok: true });
});

// Anyone can create an account. Each account has its own Chrome profile and Mercado Libre login.
app.post('/api/register', registerLimit, async (req, res) => {
  if (!REGISTRATION_OPEN) {
    securityLog('register_closed', req);
    return res.status(403).json({ error: 'El registro de cuentas nuevas está cerrado. Pide acceso a quien administra la app.' });
  }
  const user = String(req.body?.user || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!/^[a-z0-9_.-]{3,30}$/.test(user)) return res.status(400).json({ error: 'Usuario: de 3 a 30 caracteres, solo letras, números, _ . -' });
  if (password.length < 10) return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres' });

  const created = await auth.createUser(user, password);
  if (!created.ok) return res.status(409).json({ error: created.error });

  const result = await auth.login(req, user, password);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.setHeader('Set-Cookie', result.cookie);
  res.json({ ok: true });
});

app.post('/api/logout', async (req, res) => {
  res.setHeader('Set-Cookie', auth.logoutCookie(req));
  // Only a signed-in user may clear the shared Mercado Libre session; anonymous calls must not.
  if (auth.currentUser(req)) chrome.clearMercadoLibreCookies(chrome.portFor(auth.currentUser(req))).catch(() => {});
  res.json({ ok: true });
});

app.get('/api/session', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Tu sesión venció. Entra de nuevo.' });
  const profile = await auth.getUserProfile(user);
  res.json({
    user: profile?.username || String(user),
    userId: user,
    phone: profile?.phone || '',
    whatsapp: profile?.whatsapp || '',
    video: profile?.video_url || ''
  });
});

app.get('/api/profile', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Tu sesión venció. Entra de nuevo.' });
  const profile = await auth.getUserProfile(user);
  res.json({ phone: profile?.phone || '', whatsapp: profile?.whatsapp || '', video: profile?.video_url || '' });
});

const PHONE_FORMAT = /^[0-9+()\-.\s]{0,30}$/;

app.post('/api/profile', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Tu sesión venció. Entra de nuevo.' });
  const phone = String(req.body?.phone || '').trim();
  const whatsapp = String(req.body?.whatsapp || '').trim();
  if (!PHONE_FORMAT.test(phone) || !PHONE_FORMAT.test(whatsapp)) return res.status(400).json({ error: 'Teléfono y WhatsApp: solo números, espacios y + - ( ) . (máximo 30 caracteres)' });
  const video = normalizeVideoUrl(req.body?.video);
  if (video === null) return res.status(400).json({ error: 'Pega un enlace de YouTube o Matterport que empiece con https:// y tenga máximo 120 caracteres' });
  if (await auth.saveUserProfile(user, phone, whatsapp, video)) {
    res.json({ ok: true });
  } else {
    res.status(500).json({ error: 'No pudimos guardar tu perfil. Intenta de nuevo.' });
  }
});

app.use(express.static(path.join(__dirname, '..', '..', 'public')));

// Bump when the legal documents change so every user has to accept the new version.
const LEGAL_VERSION = '1.0';
const ACCEPTANCE_FILE = process.env.LEGAL_ACCEPTANCE_FILE || path.join(__dirname, '..', '..', 'data', 'legal-acceptance.json');

async function readAcceptanceFile() {
  try {
    const data = JSON.parse(await fs.readFile(ACCEPTANCE_FILE, 'utf8'));
    // The first version kept one acceptance for everyone; it belonged to the original user (id 1).
    return data && data.version ? { users: { 1: data } } : { users: data?.users || {} };
  } catch {
    return { users: {} };
  }
}

// Each user accepts the legal documents for themselves.
async function readAcceptance(user) {
  return user ? (await readAcceptanceFile()).users[user] || null : null;
}

app.get('/api/legal', async (req, res) => {
  const record = await readAcceptance(auth.currentUser(req));
  res.json({ version: LEGAL_VERSION, accepted: record?.version === LEGAL_VERSION, acceptedAt: record?.acceptedAt || null });
});

app.post('/api/legal/accept', async (req, res) => {
  if (req.body?.version !== LEGAL_VERSION || req.body?.accepted !== true) {
    return res.status(400).json({ error: 'Debes aceptar la versión vigente de los documentos legales' });
  }
  const record = {
    version: LEGAL_VERSION,
    acceptedAt: new Date().toISOString(),
    documents: ['/legal/terminos.html', '/legal/privacidad.html', '/legal/aviso.html'],
    userAgent: req.get('user-agent') || null
  };
  const file = await readAcceptanceFile();
  file.users[auth.currentUser(req)] = record;
  await fs.mkdir(path.dirname(ACCEPTANCE_FILE), { recursive: true });
  await fs.writeFile(ACCEPTANCE_FILE, JSON.stringify(file, null, 2));
  res.json({ accepted: true, acceptedAt: record.acceptedAt });
});

app.use(['/api/preview', '/api/chrome/open', '/api/ml', '/api/listings'], async (req, res, next) => {
  const record = await readAcceptance(auth.currentUser(req));
  if (record?.version !== LEGAL_VERSION) {
    return res.status(403).json({ error: 'Acepta los Términos y condiciones y la Política de privacidad para usar la aplicación' });
  }
  next();
});

app.post('/api/preview', async (req, res) => {
  res.json({ property: await scrapeProperty(String(req.body?.url || '')) });
});

app.post('/api/chrome/open', async (req, res) => {
  res.json(await chrome.openChrome(auth.currentUser(req)));
});

app.get('/api/chrome/status', async (req, res) => {
  const port = chrome.portFor(auth.currentUser(req));
  const open = await chrome.isRunning(port);
  res.json({ open, loggedIn: open ? await chrome.isLoggedIn(port) : false });
});

function startStream(res) {
  // One JSON object per line so the page can update progress as each step starts.
  res.setHeader('Content-Type', 'application/x-ndjson');
  return obj => res.write(`${JSON.stringify(obj)}\n`);
}

async function requireSession(user) {
  if (!(await chrome.isLoggedIn(chrome.portFor(user)))) {
    throw new Error('Mercado Libre no tiene sesión iniciada en el Chrome de la app. Abre Chrome, inicia sesión en Mercado Libre y vuelve a intentar.');
  }
}

app.post('/api/ml/publish', async (req, res) => {
  const user = auth.currentUser(req);
  const property = await scrapeProperty(String(req.body?.url || ''));
  await requireSession(user);
  const userProfile = await auth.getUserProfile(user);

  await registry.exclusive(async () => {
    const send = startStream(res);
    try {
      if (await registry.isPublishedByUser(property.id, user)) throw new Error('Ya publicaste esta propiedad');
      const result = await publishProperty(property, progress => send({ type: 'progress', ...progress }), userProfile, chrome.portFor(user));
      if (result.published) {
        try {
          await registry.markPublished(user, property.id, property.title, property.sourceUrl, result.url);
        } catch (err) {
          console.error(err);
          // The listing exists on Mercado Libre; say so instead of letting it look unpublished.
          throw new Error(`Se publicó en Mercado Libre (${result.url}) pero no se pudo registrar. Revisa el inventario antes de reintentar.`);
        }
      }
      send({ type: 'result', ...result });
    } catch (err) {
      console.error(err);
      send({ type: 'error', error: err.message });
    }
    res.end();
  });
});

// A batch has no size limit: without an explicit count it takes every new property the source lists.
const batchCount = value => {
  const n = Math.floor(Number(value));
  return n >= 1 ? n : Infinity;
};
const PAUSE_BETWEEN_MS = 300;
// Breathing room before the automatic retry of a stalled publication.
const AUTO_RETRY_PAUSE_MS = Number(process.env.AUTO_RETRY_PAUSE_MS) || 2000;

// Accepts either a list of property links (one per line) or a single plusval.com.do search URL.
async function resolveBatch(user, source, count, published) {
  const lines = String(source || '').split(/\s+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Pega uno o más links de propiedades, un link de búsqueda de Plusval, o el listado del CRM');

  if (lines.length === 1 && isCrmListUrl(lines[0])) {
    // Reading the CRM drives the same Chrome as publishing, so it waits its turn in the queue.
    const found = await registry.exclusive(() => listCrmPropertyIds(user, lines[0], count, published));
    if (!found.length) throw new Error('No encontré propiedades nuevas en el CRM');
    return { ids: found, invalid: [], skipped: [], fromSearch: true };
  }

  const ids = [], invalid = [], skipped = [];
  for (const line of lines) {
    try {
      const id = extractPropertyId(line);
      if (!ids.includes(id) && !skipped.includes(id)) (published.has(id) ? skipped : ids).push(id);
    } catch {
      invalid.push(line);
    }
  }
  if (!ids.length && !skipped.length && lines.length === 1) {
    const found = await listPropertyIds(lines[0], count, published);
    if (!found.length) throw new Error('No encontré propiedades nuevas en esa búsqueda');
    return { ids: found, invalid: [], skipped: [], fromSearch: true };
  }
  return { ids: ids.slice(0, count), invalid, skipped, fromSearch: false };
}

app.post('/api/ml/batch/count', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const published = new Set((await registry.getUserInventory(user)).map(row => String(row.property_id)));
  try {
    const plan = await resolveBatch(user, req.body?.source, Infinity, published);
    res.json({ count: plan.ids.length, skipped: plan.skipped.length, ids: plan.ids });
  } catch (err) {
    res.json({ count: 0, error: err.message });
  }
});

const DECISION_TIMEOUT_MS = 30 * 60 * 1000;
const pendingDecisions = new Map();
// The suggestion the user picked for a retry, keyed by batch: handed to the publisher so it selects exactly that one.
const chosenAnswers = new Map();
// Running batches by id, so Detener can stop one explicitly instead of relying on the connection closing.
const activeBatches = new Map();

app.post('/api/ml/batch/stop', (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const batch = activeBatches.get(String(req.body?.batchId || ''));
  if (!batch || batch.owner !== user) return res.status(404).json({ error: 'No hay un lote activo con ese id' });
  batch.stop();
  res.json({ ok: true });
});

const normalizeAnswer = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function waitForDecision(batchId, owner, choice) {
  return new Promise(resolve => {
    const finish = action => {
      clearTimeout(timer);
      pendingDecisions.delete(batchId);
      resolve(action);
    };
    const timer = setTimeout(() => finish('stop'), DECISION_TIMEOUT_MS);
    pendingDecisions.set(batchId, { owner, choice, finish });
  });
}

app.post('/api/ml/batch/decision', (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const pending = pendingDecisions.get(String(req.body?.batchId || ''));
  if (!pending || pending.owner !== user) return res.status(404).json({ error: 'No hay una decisión pendiente' });
  const action = ['continue', 'retry'].includes(req.body?.action) ? req.body.action : 'stop';
  if (process.env.TRACE) console.log('[trace:server]', JSON.stringify({ type: 'decision-received', action, hasAnswer: !!req.body?.answer, wantsChoice: !!pending.choice }));
  if (action === 'retry' && pending.choice) {
    const answer = normalizeAnswer(req.body?.answer);
    // Either the user already typed it in Chrome (the wanted text), or picked one of Mercado Libre's suggestions here.
    const picked = (pending.choice.options || []).find(o => normalizeAnswer(o) === answer);
    if (!picked && answer !== normalizeAnswer(pending.choice.wanted)) {
      return res.status(400).json({ error: `Elige una de las opciones de Mercado Libre o escribe exactamente "${pending.choice.wanted}" para reintentar` });
    }
    if (picked) chosenAnswers.set(String(req.body.batchId), picked);
  }
  pending.finish(action);
  res.json({ ok: true, action });
});

app.post('/api/ml/batch', async (req, res) => {
  // Listens from the start: a Detener pressed before the plan event closes the connection during the awaits below.
  let closedEarly = false;
  res.on('close', () => { closedEarly = !res.writableFinished; });
  const user = auth.currentUser(req);
  const count = batchCount(req.body?.count);
  await requireSession(user);
  const published = new Set((await registry.getUserInventory(user)).map(row => String(row.property_id)));
  const plan = await resolveBatch(user, req.body?.source, count, published);
  if (!plan.ids.length) throw new Error('Todas esas propiedades ya están publicadas o no existen');

  const userProfile = await auth.getUserProfile(user);

  // The batch itself does not hold the queue: each publication takes it, so a pending decision never blocks other actions.
  await (async () => {
    const rawSend = startStream(res);
    const send = evt => {
      if (process.env.TRACE) console.log('[trace:server]', JSON.stringify(evt));
      rawSend(evt);
    };
    const batchId = crypto.randomUUID();
    let cancelled = closedEarly, stopped = false;
    activeBatches.set(batchId, {
      owner: user,
      stop: () => { stopped = true; pendingDecisions.get(batchId)?.finish('stop'); }
    });
    res.on('close', () => {
      cancelled = !res.writableFinished;
      activeBatches.delete(batchId);
      chosenAnswers.delete(batchId);
      pendingDecisions.get(batchId)?.finish('stop');
    });
    send({ type: 'plan', batchId, ids: plan.ids, skipped: plan.skipped, invalid: plan.invalid, requested: Number.isFinite(count) ? count : null });

    const summary = { published: 0, failed: 0 };
    let chromeDown = null;
    const propertyUrl = id => `https://plusval.com.do/propiedad/${id}`;
    // Reads Plusval and downloads the photos of a property ahead of its turn, while the one before it publishes,
    // so its own turn starts straight in Mercado Libre (1.3–3.7 s saved per property).
    const prepare = id => {
      const ready = scrapeProperty(propertyUrl(id)).then(property => ({
        property,
        photos: property.images?.length ? downloadPhotos(property.images).catch(() => []) : null
      }));
      ready.catch(() => {});
      return ready;
    };
    // Removes photos downloaded ahead of time; the ones that were uploaded are already gone.
    const discard = async ready => {
      const files = await ready?.then(r => r.photos).catch(() => null);
      if (files?.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true }).catch(() => {});
    };
    // `ready` is the prepared property (first try only); `marks` collects when each stage started.
    const attempt = async (index, id, resume, ready, marks) => {
      try {
        if (await registry.isPublishedByUser(id, user)) return { skipped: true };
        const { property, photos } = await (ready || scrapeProperty(propertyUrl(id)).then(p => ({ property: p, photos: null })));
        send({ type: 'item-info', index, id, title: property.title });
        marks.push(['En cola', Date.now()]);
        // Check again once the queue is ours: a stop pressed while waiting (scrape, another user's run) must not publish.
        const result = await registry.exclusive(() => {
          if (stopped || cancelled) return { published: false, haltedBeforePublish: true };
          // Once this form has its own address (Ubicación), open the next property's form in a spare tab.
          let warming = index >= plan.ids.length - 1;
          return publishProperty({ ...property, prefetchedPhotos: photos }, progress => {
            marks.push([progress.stage, Date.now()]);
            send({ type: 'progress', index, stage: progress.stage, stageIndex: progress.index, stages: progress.total });
            if (!warming && progress.stage === 'Ubicación') { warming = true; prewarmListing(chrome.portFor(user)); }
          }, userProfile, chrome.portFor(user), { resume });
        });
        if (result.haltedBeforePublish) return { haltedBeforePublish: true };
        if (!result.published) return { ok: false, message: result.message, choice: result.choice, resume: result.resume };
        try {
          await registry.markPublished(user, property.id, property.title, property.sourceUrl, result.url);
        } catch (err) {
          console.error(err);
          return { recordError: true, url: result.url };
        }
        return { ok: true, url: result.url };
      } catch (err) {
        console.error(err);
        if (err.chromeUnresponsive) return { ok: false, chromeDown: true, message: err.message };
        // publishProperty throws with `resume` when Chrome or Mercado Libre stalled (a timeout), as opposed to
        // stopping with a message the user has to act on. A stall is worth one more try; Publicar itself never is.
        const transient = Boolean(err.resume) && err.resume.stage !== 'Publicando';
        return { ok: false, message: err.message, resume: err.resume, transient };
      }
    };

    let upcoming = null;
    for (const [index, id] of plan.ids.entries()) {
      if (cancelled || stopped) break;
      send({ type: 'item-start', index, id });
      let ready = upcoming?.id === id ? upcoming.ready : prepare(id);
      upcoming = index + 1 < plan.ids.length ? { id: plan.ids[index + 1], ready: prepare(plan.ids[index + 1]) } : null;
      let resume = null, autoRetried = false;
      while (true) {
        // Re-check before every attempt, including retries, so a stop never starts one more publication.
        if (cancelled || stopped) break;
        const marks = [['Preparar', Date.now()]];
        const outcome = await attempt(index, id, resume, ready, marks);
        // The photos prepared ahead serve the first try only; a retry downloads what it still needs.
        // Neither the clean-up nor the timing line holds the batch back.
        if (ready) { discard(ready); ready = null; }
        if (!outcome.skipped && !outcome.haltedBeforePublish) {
          const result = outcome.ok ? 'publicada' : outcome.recordError ? 'publicada sin registrar' : 'falló';
          recordTimings({ userId: user, batchId, propertyId: id, marks, result }).catch(console.error);
        }
        if (outcome.haltedBeforePublish) {
          send({ type: 'item-done', index, id, status: 'skipped', message: 'Detenido antes de publicar' });
          stopped = true;
          break;
        }
        if (outcome.chromeDown) {
          // Every later property would fail the same way, 10 s each: stop here. The property is not at fault,
          // so no error is kept for it; it will simply be offered again.
          send({ type: 'item-done', index, id, status: 'skipped', message: 'No se publicó: Chrome no responde' });
          chromeDown = outcome.message;
          stopped = true;
          break;
        }
        if (outcome.recordError) {
          // Stop the batch: continuing could publish again something whose record is unknown.
          send({ type: 'item-done', index, id, status: 'failed', message: `Se publicó en Mercado Libre (${outcome.url}) pero no se pudo registrar. Lote detenido.` });
          send({ type: 'batch-done', ...summary, failed: summary.failed + 1, cancelled: false, stoppedByRecordError: true });
          notify(`publicación sin registrar (usuario ${user})`, `La propiedad ${id} se publicó (${outcome.url}) pero no se pudo registrar. Lote detenido.`);
          await discard(upcoming?.ready);
          res.end();
          return;
        }
        if (outcome.skipped) {
          // Published by someone else between the plan and this attempt: nothing to fix, nothing to decide.
          send({ type: 'item-done', index, id, status: 'skipped', message: 'Ya estaba publicada' });
          break;
        }
        if (outcome.ok) {
          summary.published++;
          send({ type: 'item-done', index, id, status: 'published', url: outcome.url });
          await resolveErrors(user, id).catch(console.error);
          break;
        }
        // A stall usually clears on its own (the 49872 photos hung for 3 min and went through on the next try),
        // so try once more from where it stopped before bothering the user. A second failure asks as usual.
        if (outcome.transient && !autoRetried) {
          autoRetried = true;
          resume = { ...outcome.resume };
          send({ type: 'retrying', index, id, auto: true });
          await new Promise(r => setTimeout(r, AUTO_RETRY_PAUSE_MS));
          continue;
        }
        send({ type: 'item-done', index, id, status: 'failed', message: outcome.message, choice: outcome.choice });
        await recordError(user, batchId, id, outcome.resume?.stage ?? null, outcome.message).catch(console.error);
        // If the browser left while this item was failing, nobody can answer: stop instead of waiting for the 30-minute timeout.
        if (cancelled) { summary.failed++; stopped = true; break; }
        send({ type: 'awaiting-decision', batchId, index, id, message: outcome.message, choice: outcome.choice });
        const waiting = waitForDecision(batchId, user, outcome.choice);
        // The same decision can arrive from the screen or by replying to the error email; the first one wins.
        const abortEmail = new AbortController();
        if (repliesEnabled()) {
          askByEmail({ propertyId: id, userId: user, stage: outcome.resume?.stage, message: outcome.message, choice: outcome.choice },
            { signal: abortEmail.signal, timeoutMs: DECISION_TIMEOUT_MS })
            .then(reply => {
              const pending = pendingDecisions.get(batchId);
              if (!reply || abortEmail.signal.aborted || !pending) return;
              if (reply.answer) chosenAnswers.set(batchId, reply.answer);
              pending.finish(reply.action);
            })
            .catch(console.error);
        } else {
          notify(`publicación esperando tu respuesta (usuario ${user})`, `Propiedad ${id}: ${outcome.message}`);
        }
        const decision = await waiting;
        abortEmail.abort();
        if (decision === 'retry') {
          resume = outcome.resume ? { ...outcome.resume } : null;
          const chosen = chosenAnswers.get(batchId);
          chosenAnswers.delete(batchId);
          if (chosen && resume) resume.chosenAddress = chosen;
          send({ type: 'retrying', index, id });
          continue;
        }
        summary.failed++;
        if (decision === 'stop') stopped = true;
        break;
      }
      if (stopped) break;
      // A pause between listings looks less like a bot and gives Mercado Libre time to settle.
      if (index < plan.ids.length - 1 && !cancelled) await new Promise(r => setTimeout(r, PAUSE_BETWEEN_MS));
    }
    await discard(upcoming?.ready);
    send({ type: 'batch-done', ...summary, cancelled: cancelled || stopped, ...(chromeDown ? { message: chromeDown } : {}) });
    if (chromeDown) notify(`lote de publicación detenido (usuario ${user})`, `${chromeDown} Publicadas ${summary.published}.`);
    res.end();
  })();
});

const statusOf = check => (check.available === true ? 'available' : check.available === false ? 'unavailable' : 'unknown');

// Plusval answers in about a second per property, so a few checks run at once instead of one after another.
// Kept modest so Plusval is not hammered; VALIDATE_CONCURRENCY changes it.
const VALIDATE_CONCURRENCY = Math.max(1, Number(process.env.VALIDATE_CONCURRENCY) || 16);

// Checks every published property still exists on Plusval, a few at a time, and streams each result as it lands.
app.post('/api/inventory/validate', async (req, res) => {
  const user = auth.currentUser(req);
  const inventory = await registry.getUserInventory(user);
  const send = startStream(res);
  let cancelled = false;
  res.on('close', () => { cancelled = !res.writableFinished; });
  send({ type: 'start', total: inventory.length });
  let unavailable = 0, unknown = 0, checked = 0, next = 0;
  // Each worker takes the next property until none are left; results arrive out of order, so progress is a count.
  const worker = async () => {
    while (!cancelled && next < inventory.length) {
      const row = inventory[next++];
      const check = await checkAvailability(row.property_id);
      await registry.markValidation(user, row.property_id, statusOf(check));
      if (check.available === false) unavailable++;
      if (check.available === null) unknown++;
      checked++;
      send({ type: 'item', checked, id: String(row.property_id), title: row.title, mlUrl: row.ml_url, ...check });
    }
  };
  await Promise.all(Array.from({ length: Math.min(VALIDATE_CONCURRENCY, inventory.length) }, worker));
  send({ type: 'done', total: inventory.length, unavailable, unknown, cancelled });
  res.end();
});

// Reads the user's active Mercado Libre listings and compares them with the inventory (read-only on Mercado Libre).
// With apply false it only reports what is missing. It also removes from the inventory the rows whose listing
// Mercado Libre no longer shows (not active and not paused): a soft delete, the same as deleting it from the panel.
// Adding rows still goes through /api/inventory/sync/add.
app.post('/api/inventory/sync', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  await requireSession(user);
  const send = startStream(res);
  const syncId = crypto.randomUUID();
  let stopped = false;
  activeBatches.set(syncId, { owner: user, stop: () => { stopped = true; } });
  res.on('close', () => {
    if (!res.writableFinished) stopped = true;
    activeBatches.delete(syncId);
  });
  send({ type: 'start', batchId: syncId });
  try {
    // Shares the Chrome queue, so it never overlaps a publication.
    await registry.exclusive(async () => {
      const session = await openListingSession(chrome.portFor(user));
      try {
        const shouldStop = () => stopped;
        const onCaptcha = e => {
          send({ type: 'captcha', ...e });
          if (e.state === 'pending') notify(`captcha en Mercado Libre (usuario ${user})`, e.message);
        };
        send({ type: 'phase', phase: 'leyendo' });
        const { listings, total, complete } = await readActiveListings(session, { onPage: e => send({ type: 'page', ...e }), onCaptcha, shouldStop });
        if (stopped) { send({ type: 'done', result: { detenido: true, leidos: listings.length } }); return; }
        const inventoryRows = await registry.getInventoryForSync(user);
        // Plusval ids read on earlier syncs: those listings are not opened again (fewer page loads, fewer captchas).
        const cachedIds = await registry.getListingIds(user).catch(() => new Map());
        send({ type: 'phase', phase: 'comparando', total: listings.length });
        const result = await syncInventory({
          listings, inventoryRows, apply: false, shouldStop, cachedIds,
          rememberId: (code, id) => registry.rememberListingId(user, code, id),
          fetchDescription: l => readListingDescription(session, l, { onCaptcha, shouldStop }),
          checkAvailability,
          insertIfMissing: async () => false,
          onProgress: e => send({ type: 'progress', ...e })
        });
        if (!complete) result.incompleto = { leidos: listings.length, total };
        if (!stopped) {
          // The paused list is read once, so only rows neither active nor paused are searched one by one. If it cannot
          // be read, every row missing from the active list is still searched: slower, never wrong.
          send({ type: 'phase', phase: 'pausadas' });
          let pausedCodes = [];
          try {
            pausedCodes = (await readPausedListings(session, { onCaptcha, shouldStop })).listings.map(l => l.code);
          } catch (err) {
            if (err.blocked || err.stopped) throw err;
            console.warn('Sincronizar: no se pudo leer la lista de pausadas:', err.message);
          }
          result.pausadas_leidas = pausedCodes.length;
          // Rows missing from both lists are searched on Mercado Libre one by one before they go.
          const activeCodes = new Set([...listings.map(l => l.code), ...pausedCodes]);
          send({ type: 'phase', phase: 'quitando', total: inventoryRows.length });
          const gone = await findGoneFromMercadoLibre({
            inventoryRows, activeCodes, shouldStop,
            checkPresence: code => checkListingPresence(session.page, code)
          });
          for (const row of gone.quitar) await registry.markClosed(user, row.property_id);
          result.quitadas = gone.quitar.map(row => row.property_id);
          result.sin_comprobar_ml = gone.sin_comprobar;
          if (gone.detenido) result.detenido = true;
        }
        send({ type: 'done', result });
      } finally {
        await session.close();
      }
    });
  } catch (err) {
    console.error(err);
    send(err.stopped ? { type: 'done', result: { detenido: true } } : { type: 'error', message: err.message });
    if (!err.stopped) notify(`la sincronización falló (usuario ${user})`, err.message.split('\n')[0]);
  }
  res.end();
});

// Step before "Reactivar": reads every PAUSED listing on Mercado Libre, records which inventory rows are paused there,
// and checks each of those properties on Plusval. The ones Plusval lists again are the ones the table offers to reactivate.
// Read-only on Mercado Libre; it only updates the inventory's own paused and Plusval status.
app.post('/api/inventory/sync-paused', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  await requireSession(user);
  const send = startStream(res);
  const syncId = crypto.randomUUID();
  let stopped = false;
  activeBatches.set(syncId, { owner: user, stop: () => { stopped = true; } });
  res.on('close', () => {
    if (!res.writableFinished) stopped = true;
    activeBatches.delete(syncId);
  });
  send({ type: 'start', batchId: syncId });
  try {
    await registry.exclusive(async () => {
      const session = await openListingSession(chrome.portFor(user));
      let listings;
      try {
        send({ type: 'phase', phase: 'leyendo' });
        ({ listings } = await readPausedListings(session, {
          onPage: e => send({ type: 'page', ...e }), onCaptcha: e => send({ type: 'captcha', ...e }), shouldStop: () => stopped
        }));
      } finally {
        await session.close();
      }
      if (stopped) { send({ type: 'done', result: { detenido: true, leidas: listings.length } }); return; }
      const inventory = await registry.getUserInventory(user);
      const byCode = new Map(inventory.map(row => [mlCodeFromUrl(row.ml_url) || String(row.ml_item_id || '').replace(/\D/g, ''), row]));
      const matched = listings.map(l => byCode.get(l.code)).filter(Boolean);
      const result = { leidas: listings.length, en_inventario: matched.length, fuera_del_inventario: listings.length - matched.length, reactivables: [], siguen_sin_plusval: 0, sin_comprobar: [], marcadas: 0 };
      send({ type: 'phase', phase: 'comparando', total: matched.length });
      let next = 0, checked = 0;
      const worker = async () => {
        while (!stopped && next < matched.length) {
          const row = matched[next++];
          // Paused on Mercado Libre is the truth: the table is brought in line with it.
          if (!row.paused_at) { await registry.markPaused(user, row.property_id); result.marcadas++; }
          const check = await checkAvailability(row.property_id);
          await registry.markValidation(user, row.property_id, statusOf(check));
          if (check.available === true) result.reactivables.push({ id: String(row.property_id), title: row.title });
          else if (check.available === false) result.siguen_sin_plusval++;
          else result.sin_comprobar.push({ id: String(row.property_id), title: row.title });
          send({ type: 'progress', done: ++checked, total: matched.length, reactivables: result.reactivables.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(VALIDATE_CONCURRENCY, matched.length) }, worker));
      if (stopped) result.detenido = true;
      send({ type: 'done', result });
    });
  } catch (err) {
    console.error(err);
    send(err.stopped ? { type: 'done', result: { detenido: true } } : { type: 'error', message: err.message });
  }
  res.end();
});

// Pauses a Mercado Libre listing whose property Plusval no longer lists. Plusval is checked again right now,
// and only a confirmed "not available" is paused: an unknown result never touches the listing.
app.post('/api/inventory/sync/pause', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const id = String(req.body?.id || '');
  const code = String(req.body?.code || '');
  if (!/^\d{3,}$/.test(id) || !/^\d{6,}$/.test(code)) return res.status(400).json({ error: 'Datos inválidos' });
  const check = await checkAvailability(id);
  if (check.available !== false) {
    return res.status(409).json({ error: check.available === true ? 'La propiedad sigue disponible en Plusval: no se toca el anuncio' : 'No se pudo comprobar en Plusval: no se toca el anuncio' });
  }
  await requireSession(user);
  const result = await registry.exclusive(() => pauseListing(code, { port: chrome.portFor(user) }));
  // "error" is the field the page shows for any failed request.
  res.status(result.ok ? 200 : 502).json({ ok: result.ok, message: result.message, error: result.ok ? undefined : result.message });
});

// Adds the properties the sync found. Insert-only and always for the session's own user.
app.post('/api/inventory/sync/add', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
  const added = [], skipped = [], invalid = [];
  for (const r of rows) {
    const id = String(r?.id || '');
    const code = mlCodeFromUrl(r?.url);
    if (!/^\d{3,}$/.test(id) || !code || !/^https:\/\/[\w.-]*mercadolibre\.com\.do\//.test(String(r.url))) { invalid.push(id || '?'); continue; }
    const inserted = await registry.insertIfMissing(user, {
      property_id: id, title: String(r.title || '').slice(0, 250), source_url: `https://plusval.com.do/propiedad/${id}`,
      ml_url: String(r.url), ml_item_id: code
    });
    (inserted ? added : skipped).push(id);
  }
  res.json({ added, skipped, invalid });
});

// Pause and delete only act on a property Plusval no longer lists, checked again right now. Reactivate is the
// opposite: only a paused listing whose property Plusval lists again right now; an unknown result never touches it.
async function guardListingAction(user, propertyId, { needPaused, needOnPlusval = false }) {
  const item = await registry.getItem(user, propertyId);
  if (!item) return { status: 404, error: 'Esa propiedad no está en tu inventario' };
  const code = mlCodeFromUrl(item.ml_url);
  if (!code) return { status: 422, error: 'No tengo el código del anuncio en Mercado Libre' };
  const check = await checkAvailability(item.property_id);
  await registry.markValidation(user, item.property_id, statusOf(check));
  if (needOnPlusval) {
    if (check.available !== true) {
      return { status: 409, error: check.available === false ? 'La propiedad ya no está disponible en Plusval: no se reactiva el anuncio' : 'No se pudo comprobar en Plusval: no se toca el anuncio' };
    }
    if (!item.paused_at) return { status: 409, error: 'El anuncio no está pausado' };
    return { item, code };
  }
  if (check.available !== false) {
    return { status: 409, error: check.available === true ? 'La propiedad sigue disponible en Plusval: no se toca el anuncio' : 'No se pudo comprobar en Plusval: no se toca el anuncio' };
  }
  if (needPaused && !item.paused_at) return { status: 409, error: 'Primero hay que pausar el anuncio' };
  if (!needPaused && item.paused_at) return { status: 409, error: 'El anuncio ya está pausado' };
  return { item, code };
}

app.post('/api/listings/pause', async (req, res) => {
  const user = auth.currentUser(req);
  const guard = await guardListingAction(user, String(req.body?.propertyId || ''), { needPaused: false });
  if (guard.error) return res.status(guard.status).json({ error: guard.error });
  await requireSession(user);
  const result = await registry.exclusive(() => pauseListing(guard.code, { port: chrome.portFor(user) }));
  if (result.ok) await registry.markPaused(user, guard.item.property_id);
  res.status(result.ok ? 200 : 502).json({ ok: result.ok, message: result.message });
});

app.post('/api/listings/delete', async (req, res) => {
  const user = auth.currentUser(req);
  const guard = await guardListingAction(user, String(req.body?.propertyId || ''), { needPaused: true });
  if (guard.error) return res.status(guard.status).json({ error: guard.error });
  await requireSession(user);
  const result = await registry.exclusive(() => deleteListing(guard.code, { port: chrome.portFor(user) }));
  if (result.ok) await registry.markClosed(user, guard.item.property_id);
  res.status(result.ok ? 200 : 502).json({ ok: result.ok, message: result.message });
});

app.post('/api/listings/reactivate', async (req, res) => {
  const user = auth.currentUser(req);
  const guard = await guardListingAction(user, String(req.body?.propertyId || ''), { needPaused: true, needOnPlusval: true });
  if (guard.error) return res.status(guard.status).json({ error: guard.error });
  await requireSession(user);
  const result = await registry.exclusive(() => reactivateListing(guard.code, { port: chrome.portFor(user) }));
  if (result.ok) await registry.markReactivated(user, guard.item.property_id);
  res.status(result.ok ? 200 : 502).json({ ok: result.ok, message: result.message });
});

// "Pausar todas" and "Eliminar todas" act on every listing Plusval no longer lists: pause the active ones, delete the
// paused ones. Each listing takes a while on Mercado Libre, so they run as background jobs: the page only starts one
// and reads its progress, and can be closed meanwhile. Each listing goes through the same checks as the single
// button (Plusval re-checked now), and only one job of each kind runs per user.
const BULK_ACTIONS = {
  pause: {
    eligible: row => row.plusval_status === 'unavailable' && !row.paused_at && !row.ml_closed_at,
    none: 'No hay anuncios activos que ya no estén en Plusval',
    busy: 'Ya se están pausando anuncios',
    needPaused: false,
    run: (code, port) => pauseListing(code, { port }),
    record: (user, id) => registry.markPaused(user, id),
    done: 'pausado'
  },
  delete: {
    eligible: row => row.plusval_status === 'unavailable' && row.paused_at && !row.ml_closed_at,
    none: 'No hay anuncios pausados que ya no estén en Plusval',
    busy: 'Ya se están eliminando anuncios',
    needPaused: true,
    run: (code, port) => deleteListing(code, { port }),
    record: (user, id) => registry.markClosed(user, id),
    done: 'eliminado'
  },
  // "Reactivar todas": the paused listings whose property is back on Plusval.
  reactivate: {
    eligible: row => row.plusval_status === 'available' && row.paused_at && !row.ml_closed_at,
    none: 'No hay anuncios pausados que vuelvan a estar en Plusval',
    busy: 'Ya se están reactivando anuncios',
    needPaused: true,
    needOnPlusval: true,
    run: (code, port) => reactivateListing(code, { port }),
    record: (user, id) => registry.markReactivated(user, id),
    done: 'reactivado'
  }
};
const bulkJobs = new Map();
const bulkKey = (action, user) => `${action}:${user}`;
const BULK_MAX_FAILS_IN_A_ROW = 5;
// One line per step of a job, so a run that stops can be explained after a restart wipes the job from memory.
const BULK_LOG = process.env.BULK_LOG_FILE || path.join(__dirname, '..', '..', 'data', 'acciones-en-lote.jsonl');
async function logBulk(user, action, entry) {
  const line = { at: new Date().toISOString(), user, action, ...entry };
  console.log('[en-lote]', JSON.stringify(line));
  try {
    await fs.mkdir(path.dirname(BULK_LOG), { recursive: true });
    await fs.appendFile(BULK_LOG, `${JSON.stringify(line)}\n`);
  } catch (err) {
    // Losing a log line must never stop the job.
    console.error('No se pudo guardar el registro de la acción en lote:', err.message);
  }
}

async function runBulk(user, action, ids, job) {
  const spec = BULK_ACTIONS[action];
  let failsInARow = 0;
  try {
    for (const id of ids) {
      if (job.stopped) break;
      job.current = id;
      const startedAt = Date.now();
      let outcome = spec.done, error = null;
      try {
        const guard = await guardListingAction(user, id, { needPaused: spec.needPaused, needOnPlusval: spec.needOnPlusval });
        if (guard.error) {
          job.failed.push({ id, error: guard.error });
          outcome = 'omitido'; error = guard.error;
        } else {
          const result = await registry.exclusive(() => spec.run(guard.code, chrome.portFor(user)));
          if (result.ok) {
            await spec.record(user, guard.item.property_id);
            job.succeeded++;
            failsInARow = 0;
            // Mercado Libre no longer lists it: counted as done, and the log says it was already gone.
            if (result.alreadyGone) outcome = 'ya cerrado';
            // Done as far as the click goes; Mercado Libre's panel had not caught up yet.
            if (result.unconfirmed) { outcome = `${spec.done} sin confirmar`; error = result.message; }
          } else if (result.notFound) {
            // The panel answered "0 publicaciones" on a clean load: the listing is gone, so the row leaves the inventory.
            await registry.markClosed(user, guard.item.property_id);
            job.succeeded++;
            failsInARow = 0;
            outcome = 'ya cerrado'; error = result.message;
          } else {
            job.failed.push({ id, error: result.message });
            failsInARow++;
            outcome = 'fallo'; error = result.message;
          }
        }
      } catch (err) {
        job.failed.push({ id, error: err.message });
        failsInARow++;
        outcome = 'excepcion'; error = err.message;
      }
      job.done++;
      await logBulk(user, action, { event: 'item', id, outcome, error, ms: Date.now() - startedAt, done: job.done, total: job.total });
      if (failsInARow >= BULK_MAX_FAILS_IN_A_ROW) {
        job.halted = `Se detuvo tras ${BULK_MAX_FAILS_IN_A_ROW} fallos seguidos en Mercado Libre. Revisa que la sesión siga abierta en Chrome.`;
        break;
      }
    }
  } finally {
    job.running = false;
    job.current = null;
    job.finishedAt = new Date().toISOString();
    await logBulk(user, action, { event: 'fin', succeeded: job.succeeded, failed: job.failed.length, done: job.done, total: job.total, stopped: job.stopped, halted: job.halted });
    if (job.halted) notify(`lote detenido (${action}, usuario ${user})`, `${job.halted} Hechos ${job.done} de ${job.total}, fallos ${job.failed.length}.`);
  }
}

for (const [action, route] of [['pause', 'pause-all'], ['delete', 'delete-all'], ['reactivate', 'reactivate-all']]) {
  const spec = BULK_ACTIONS[action];

  app.get(`/api/listings/${route}`, (req, res) => {
    const user = auth.currentUser(req);
    if (!user) return res.status(401).json({ error: 'No estás loggeado' });
    res.json({ job: bulkJobs.get(bulkKey(action, user)) || null });
  });

  app.post(`/api/listings/${route}`, async (req, res) => {
    const user = auth.currentUser(req);
    if (!user) return res.status(401).json({ error: 'No estás loggeado' });
    const running = bulkJobs.get(bulkKey(action, user));
    if (running?.running) return res.status(409).json({ error: spec.busy, job: running });
    const ids = (await registry.getUserInventory(user)).filter(spec.eligible).map(row => String(row.property_id));
    if (!ids.length) return res.status(400).json({ error: spec.none });
    await requireSession(user);
    const job = { action, running: true, stopped: false, total: ids.length, done: 0, succeeded: 0, failed: [], current: null, halted: null, startedAt: new Date().toISOString(), finishedAt: null };
    bulkJobs.set(bulkKey(action, user), job);
    await logBulk(user, action, { event: 'inicio', total: ids.length });
    runBulk(user, action, ids, job).catch(err => {
      job.halted = `Se detuvo por un error: ${err.message}`;
      notify(`lote detenido (${action}, usuario ${user})`, job.halted);
    });
    res.status(202).json({ job });
  });

  // Stops after the listing in progress; that one finishes so it is never left half done.
  app.post(`/api/listings/${route}/stop`, (req, res) => {
    const user = auth.currentUser(req);
    if (!user) return res.status(401).json({ error: 'No estás loggeado' });
    const job = bulkJobs.get(bulkKey(action, user));
    if (job?.running) job.stopped = true;
    res.json({ job: job || null });
  });
}

app.get('/api/inventory', async (req, res) => {
  const user = auth.currentUser(req);
  const inventory = await registry.getUserInventory(user);
  const items = inventory.map(row => ({
    id: row.property_id,
    title: row.title,
    mlItemId: row.ml_item_id,
    publishedAt: row.published_at,
    mlUrl: row.ml_url,
    plusvalStatus: row.plusval_status,
    lastValidatedAt: row.last_validated_at,
    pausedAt: row.paused_at
  }));
  res.json({ user, items, count: items.length });
});

app.use(errorHandler);

// Re-checks each published property on Plusval 30 days after publication (and every 30 days after that).
// It only records the result; pausing or deleting always needs a click.
const VALIDATE_EVERY_DAYS = Number(process.env.VALIDATE_EVERY_DAYS || 30);
async function runScheduledValidation() {
  try {
    const due = await registry.getDueForValidation(VALIDATE_EVERY_DAYS);
    for (const row of due) {
      const check = await checkAvailability(row.property_id);
      await registry.markValidation(row.user_id, row.property_id, statusOf(check));
      await new Promise(r => setTimeout(r, 300));
    }
    if (due.length) console.log(`Validación programada: ${due.length} propiedades revisadas`);
  } catch (err) {
    console.error('Validación programada falló:', err.message);
  }
}

function startValidationScheduler() {
  setTimeout(runScheduledValidation, 2 * 60 * 1000).unref();
  setInterval(runScheduledValidation, 6 * 60 * 60 * 1000).unref();
}

const PORT = Number(process.env.PORT) || 3000;
// 0.0.0.0 so the container/host (Railway) can route traffic in; override with HOST=127.0.0.1 for local-only.
const HOST = process.env.HOST || '0.0.0.0';

function start() {
  const server = app.listen(PORT, HOST, () => {
    console.log(`ML Publisher escuchando en ${HOST}:${PORT}`);
  });
  // The app serves no WebSocket: drop every upgrade request.
  server.on('upgrade', (req, socket) => socket.destroy());
  return server;
}

if (require.main === module) {
  installProcessGuards();
  start();
  startValidationScheduler();
}

module.exports = { app, start };
