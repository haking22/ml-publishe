require('dotenv').config({ quiet: true, path: require('node:path').join(__dirname, '..', '..', '.env') });

const path = require('node:path');
const fs = require('node:fs/promises');
const express = require('express');
const chrome = require('../browser/chrome');
const { publishProperty } = require('../browser/publisher');
const { scrapeProperty, extractPropertyId, listPropertyIds } = require('./services/scraper');
const registry = require('./registry');

const auth = require('./auth');
const ml = require('./services/mercado-libre');
const { processJobs } = require('./services/job-processor');
const { syncInventory } = require('./services/sync');

const { corsMiddleware } = require('./cors');

const app = express();
// Railway and most hosts terminate TLS in a proxy; trust it so secure cookies and req.ip work.
app.set('trust proxy', 1);
app.use(corsMiddleware());
app.use(express.json({ limit: '1mb' }));

app.get('/healthz', (req, res) => res.json({ ok: true }));

const PUBLIC_PATHS = ['/login.html', '/api/login', '/api/logout', '/healthz'];
app.use((req, res, next) => {
  if (PUBLIC_PATHS.includes(req.path) || req.path.startsWith('/legal/') || auth.currentUser(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  res.redirect('/login.html');
});

app.post('/api/login', async (req, res) => {
  const result = await auth.login(req, String(req.body?.user || ''), String(req.body?.password || ''));
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.setHeader('Set-Cookie', result.cookie);
  res.json({ ok: true });
});

app.post('/api/logout', async (req, res) => {
  res.setHeader('Set-Cookie', auth.logoutCookie(req));
  // Limpiar sesión de Mercado Libre en Chrome para forzar nuevo login
  chrome.clearMercadoLibreCookies().catch(() => {});
  res.json({ ok: true });
});

app.get('/api/session', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const profile = await auth.getUserProfile(user);
  res.json({
    user: profile?.username || String(user),
    userId: user,
    phone: profile?.phone || '',
    whatsapp: profile?.whatsapp || ''
  });
});

app.get('/api/profile', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const profile = await auth.getUserProfile(user);
  res.json({ phone: profile?.phone || '', whatsapp: profile?.whatsapp || '' });
});

app.post('/api/profile', async (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  const phone = String(req.body?.phone || '').trim();
  const whatsapp = String(req.body?.whatsapp || '').trim();
  if (await auth.saveUserProfile(user, phone, whatsapp)) {
    res.json({ ok: true });
  } else {
    res.status(500).json({ error: 'Error guardando perfil' });
  }
});

// Mercado Libre OAuth endpoints
const PUBLIC_ML_PATHS = ['/api/auth/start', '/api/auth/callback'];
const mlAuthRouter = (req, res, next) => {
  if (PUBLIC_ML_PATHS.includes(req.path)) return next();
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  next();
};

app.get('/api/auth/start', (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'No estás loggeado' });
  if (!process.env.ML_CLIENT_ID) {
    return res.status(500).json({ error: 'ML_CLIENT_ID no configurado' });
  }
  const params = new URLSearchParams({
    client_id: process.env.ML_CLIENT_ID,
    response_type: 'code',
    redirect_uri: process.env.ML_REDIRECT_URI,
    state: auth.createToken(user),
  });
  const authUrl = `https://auth.mercadolibre.com.do/authorization?${params}`;
  res.json({ authUrl });
});

app.get('/api/auth/callback', async (req, res) => {
  const { code, error, state } = req.query;
  // state is a signed session token, so a callback cannot be forged for another user.
  const userId = auth.readToken(state);
  const sessionUser = auth.currentUser(req);

  if (error) {
    return res.redirect(`/?error=ml_${error}`);
  }
  if (!code || !userId || (sessionUser && sessionUser !== userId)) {
    return res.redirect('/?error=invalid_callback');
  }

  try {
    const tokenResponse = await ml.exchangeCodeForToken(code);
    const userInfo = await ml.getUserInfo(tokenResponse.access_token);

    await auth.saveMlAccount(
      userId,
      userInfo.id,
      tokenResponse.access_token,
      tokenResponse.refresh_token || '',
      tokenResponse.expires_in
    );

    res.redirect('/?ml_connected=true');
  } catch (err) {
    console.error('OAuth callback error:', err.message);
    res.redirect('/?error=ml_auth_failed');
  }
});

app.get('/api/ml/status', async (req, res) => {
  const userId = auth.currentUser(req);
  if (!userId) return res.status(401).json({ error: 'No estás loggeado' });

  const mlAccount = await auth.getMlAccount(userId);
  res.json({
    connected: !!mlAccount,
    userId: mlAccount?.mlUserId || null,
  });
});

app.post('/api/ml/publish', async (req, res) => {
  const userId = auth.currentUser(req);
  if (!userId) return res.status(401).json({ error: 'No estás loggeado' });

  const mlAccount = await auth.getMlAccount(userId);
  if (!mlAccount) {
    return res.status(401).json({ error: 'No conectado a Mercado Libre' });
  }

  const { propertyUrl } = req.body;
  if (!propertyUrl) {
    return res.status(400).json({ error: 'Falta propertyUrl' });
  }

  try {
    const job = await registry.createPublishingJob(userId, propertyUrl);
    res.json({ ok: job.ok, jobId: job.jobId, error: job.error });
  } catch (err) {
    console.error('Job creation error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/ml/jobs', async (req, res) => {
  const userId = auth.currentUser(req);
  if (!userId) return res.status(401).json({ error: 'No estás loggeado' });
  res.json({ jobs: await registry.listUserJobs(userId) });
});

app.get('/api/ml/jobs/:id', async (req, res) => {
  const userId = auth.currentUser(req);
  if (!userId) return res.status(401).json({ error: 'No estás loggeado' });
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'id inválido' });
  const job = await registry.getUserJob(userId, id);
  if (!job) return res.status(404).json({ error: 'Trabajo no encontrado' });
  res.json({ job });
});

app.use(express.static(path.join(__dirname, '..', '..', 'public')));

// Bump when the legal documents change so every user has to accept the new version.
const LEGAL_VERSION = '1.0';
const ACCEPTANCE_FILE = path.join(__dirname, '..', '..', 'data', 'legal-acceptance.json');

async function readAcceptance() {
  try {
    return JSON.parse(await fs.readFile(ACCEPTANCE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

app.get('/api/legal', async (req, res) => {
  const record = await readAcceptance();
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
  await fs.mkdir(path.dirname(ACCEPTANCE_FILE), { recursive: true });
  await fs.writeFile(ACCEPTANCE_FILE, JSON.stringify(record, null, 2));
  res.json({ accepted: true, acceptedAt: record.acceptedAt });
});

app.use(['/api/preview', '/api/chrome/open', '/api/ml'], async (req, res, next) => {
  const record = await readAcceptance();
  if (record?.version !== LEGAL_VERSION) {
    return res.status(403).json({ error: 'Acepta los Términos y condiciones y la Política de privacidad para usar la aplicación' });
  }
  next();
});

app.post('/api/preview', async (req, res) => {
  res.json({ property: await scrapeProperty(String(req.body?.url || '')) });
});

app.post('/api/chrome/open', async (req, res) => {
  res.json(await chrome.openChrome());
});

app.get('/api/chrome/status', async (req, res) => {
  const open = await chrome.isRunning();
  res.json({ open, loggedIn: open ? await chrome.isLoggedIn() : false });
});

function startStream(res) {
  // One JSON object per line so the page can update progress as each step starts.
  res.setHeader('Content-Type', 'application/x-ndjson');
  return obj => res.write(`${JSON.stringify(obj)}\n`);
}

async function requireSession() {
  if (!(await chrome.isLoggedIn())) throw new Error('Abre Chrome e inicia sesión en Mercado Libre primero');
}

app.post('/api/ml/publish', async (req, res) => {
  const user = auth.currentUser(req);
  const property = await scrapeProperty(String(req.body?.url || ''));
  await requireSession();
  const alreadyPublished = await registry.isPublishedByUser(property.id, user);
  if (alreadyPublished) throw new Error(`Ya publicaste esta propiedad el ${(await registry.getUserInventory(user))[property.id].publishedAt.slice(0, 10)}`);

  const userProfile = auth.getUserProfile(user);

  await registry.exclusive(async () => {
    const send = startStream(res);
    try {
      const result = await publishProperty(property, progress => send({ type: 'progress', ...progress }), userProfile);
      if (result.published) await registry.markPublished(property, result.url, user);
      send({ type: 'result', ...result });
    } catch (err) {
      console.error(err);
      send({ type: 'error', error: err.message });
    }
    res.end();
  });
});

const MAX_BATCH = 50;
const PAUSE_BETWEEN_MS = 10000;

// Accepts either a list of property links (one per line) or a single plusval.com.do search URL.
async function resolveBatch(source, count, published) {
  const lines = String(source || '').split(/\s+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Pega uno o más links de propiedades, o un link de búsqueda de Plusval');

  const ids = [], invalid = [], skipped = [];
  for (const line of lines) {
    try {
      const id = extractPropertyId(line);
      if (!ids.includes(id) && !skipped.includes(id)) (published[id] ? skipped : ids).push(id);
    } catch {
      invalid.push(line);
    }
  }
  if (!ids.length && !skipped.length && lines.length === 1) {
    const found = await listPropertyIds(lines[0], count, new Set(Object.keys(published)));
    if (!found.length) throw new Error('No encontré propiedades nuevas en esa búsqueda');
    return { ids: found, invalid: [], skipped: [], fromSearch: true };
  }
  return { ids: ids.slice(0, count), invalid, skipped, fromSearch: false };
}

app.post('/api/ml/batch', async (req, res) => {
  const user = auth.currentUser(req);
  const count = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(req.body?.count) || MAX_BATCH)));
  await requireSession();
  const userInventory = await registry.getUserInventory(user);
  const plan = await resolveBatch(req.body?.source, count, userInventory);
  if (!plan.ids.length) throw new Error('Todas esas propiedades ya están publicadas o no existen');

  const userProfile = auth.getUserProfile(user);

  await registry.exclusive(async () => {
    const send = startStream(res);
    let cancelled = false;
    res.on('close', () => { cancelled = !res.writableFinished; });
    send({ type: 'plan', ids: plan.ids, skipped: plan.skipped, invalid: plan.invalid, requested: count });

    const summary = { published: 0, failed: 0 };
    for (const [index, id] of plan.ids.entries()) {
      if (cancelled) break;
      send({ type: 'item-start', index, id });
      try {
        const property = await scrapeProperty(`https://plusval.com.do/propiedad/${id}`);
        send({ type: 'item-info', index, id, title: property.title });
        const result = await publishProperty(property, progress => send({ type: 'progress', index, stage: progress.stage, stageIndex: progress.index, stages: progress.total }), userProfile);
        if (result.published) {
          await registry.markPublished(property, result.url, user);
          summary.published++;
          send({ type: 'item-done', index, id, status: 'published', url: result.url });
        } else {
          summary.failed++;
          send({ type: 'item-done', index, id, status: 'failed', message: result.message, choice: result.choice });
        }
      } catch (err) {
        console.error(err);
        summary.failed++;
        send({ type: 'item-done', index, id, status: 'failed', message: err.message });
      }
      // A pause between listings looks less like a bot and gives Mercado Libre time to settle.
      if (index < plan.ids.length - 1 && !cancelled) await new Promise(r => setTimeout(r, PAUSE_BETWEEN_MS));
    }
    send({ type: 'batch-done', ...summary, cancelled });
    res.end();
  });
});

app.get('/api/inventory', async (req, res) => {
  const user = auth.currentUser(req);
  const inventory = await registry.getUserInventory(user);
  const items = inventory.map(row => ({
    id: row.property_id,
    title: row.title,
    publishedAt: row.published_at,
    mlUrl: row.ml_url
  }));
  res.json({ user, items, count: items.length });
});

app.post('/api/sync/inventory', async (req, res) => {
  const userId = auth.currentUser(req);
  if (!userId) return res.status(401).json({ error: 'No estás loggeado' });
  try {
    res.json(await syncInventory(userId, req.body || {}));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Sync error:', err.message);
    res.status(500).json({ error: 'Error sincronizando inventario' });
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message });
});

const PORT = Number(process.env.PORT) || 3000;
// 0.0.0.0 so the container/host (Railway) can route traffic in; override with HOST=127.0.0.1 for local-only.
const HOST = process.env.HOST || '0.0.0.0';

function start() {
  const server = app.listen(PORT, HOST, () => {
    console.log(`ML Publisher escuchando en ${HOST}:${PORT}`);
  });
  // Start job processor in background
  processJobs().catch(err => {
    console.error('Job processor fatal error:', err);
    process.exit(1);
  });
  return server;
}

if (require.main === module) start();

module.exports = { app, start };
