# Graph Report - ml-publisher  (2026-10-20)

## Corpus Check
- 76 files · ~60,333 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .css 2, .example 1)

## Summary
- 644 nodes · 1093 edges · 37 communities (29 shown, 8 thin omitted)
- Extraction: 87% EXTRACTED · 13% INFERRED · 0% AMBIGUOUS · INFERRED: 137 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `3c1a59f9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- publisher.js
- ref_node_assert
- server.js
- publish-list.js
- Pantalla Publicar en Mercado Libre (index.html)
- add-plusval-id.js
- package.json
- chrome.js
- Puente de datos Plusval → Mercado Libre
- Lanzador y diálogos de usuario
- auth.js
- Manifiesto de la app
- nightly-errors.js
- retitulo-2026-10-17.md
- retitle.js
- batch-flow.test.js
- listings.js
- Findings
- antislop-code Audit Report 003 (code comments)
- location-dialog.test.js
- phase8.test.js
- Skill y reglas de graphify
- Script de arranque
- Service worker
- Script de build de la app Mac
- publishProperty
- pg.js
- mlCodeFromUrl
- video-url.test.js
- fillLocation
- confirmTask
- ref_node_fs
- solar.test.js
- contador-publicacion.sh
- audit-fixes.test.js
- cors.js
- readAcceptance

## God Nodes (most connected - your core abstractions)
1. `publishProperty()` - 21 edges
2. `connect()` - 17 edges
3. `scrapeProperty()` - 15 edges
4. `main()` - 13 edges
5. `Pantalla Publicar en Mercado Libre (index.html)` - 13 edges
6. `listCrmPropertyIds()` - 12 edges
7. `confirmTask()` - 12 edges
8. `scripts` - 11 edges
9. `main()` - 11 edges
10. `Puente de datos Plusval → Mercado Libre` - 11 edges

## Surprising Connections (you probably didn't know these)
- `Formato de una regla` --references--> `match()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → scripts/add-plusval-id.js
- `Integración` --references--> `scrapeProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/backend/services/scraper.js
- `Formato de una regla` --references--> `normalizeText()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/browser/publisher.js
- `Integración` --references--> `publishProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/browser/publisher.js
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `Caddy (HTTPS) en la app online`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html

## Import Cycles
- None detected.

## Communities (37 total, 8 thin omitted)

### Community 0 - "publisher.js"
Cohesion: 0.11
Nodes (20): AMENITY_SWITCHES, { buildTitle }, CATEGORY_FOR_TYPE, compressPhoto(), { connect }, DESCRIPTION_SWITCHES, downloadPhotos(), fetchPhoto() (+12 more)

### Community 1 - "ref_node_assert"
Cohesion: 0.22
Nodes (6): assert, { parseAvailability }, { test, describe }, assert, { suggestionMatches }, { test, describe }

### Community 2 - "server.js"
Cohesion: 0.06
Nodes (25): activeBatches, auth, { checkAvailability }, chosenAnswers, chrome, { corsMiddleware }, crypto, express (+17 more)

### Community 3 - "publish-list.js"
Cohesion: 0.07
Nodes (39): Estructura, Formato de una regla, Reglas numéricas (`fields.json`), args, auth, db, dropFromList(), DRY_RUN (+31 more)

### Community 4 - "Pantalla Publicar en Mercado Libre (index.html)"
Cohesion: 0.05
Nodes (65): Lista ALLOWED_EMAILS, Agente backend, Login con Google (OpenID Connect), Migraciones en scripts/db/, Aislamiento de /remoto por usuario, Suite de tests (node --test, tests/), Agente programador, Tabla publish_errors (+57 more)

### Community 5 - "add-plusval-id.js"
Cohesion: 0.08
Nodes (32): appendIdOnMl(), APPLY, args, chrome, csv(), db, fs, LIMIT (+24 more)

### Community 6 - "package.json"
Cohesion: 0.05
Nodes (38): dependencies, cheerio, dotenv, express, http-proxy, pg, playwright, sharp (+30 more)

### Community 7 - "chrome.js"
Cohesion: 0.08
Nodes (36): resolveBatch(), listPropertyIds(), { chromium }, clearMercadoLibreCookies(), connect(), ensureOpenTab(), EXTRA_FLAGS, isLoggedIn() (+28 more)

### Community 8 - "Puente de datos Plusval → Mercado Libre"
Cohesion: 0.12
Nodes (19): Decisiones acordadas, Fuera de alcance, Integración, Migración, Objetivo, Pruebas, Puente de datos Plusval → Mercado Libre, Puntos abiertos (+11 more)

### Community 9 - "Lanzador y diálogos de usuario"
Cohesion: 0.13
Nodes (17): APP, askUser(), CONFIG_FILE, crypto, fs, linkIfMissing(), loadConfig(), log() (+9 more)

### Community 10 - "auth.js"
Cohesion: 0.06
Nodes (24): path, readline, path, readline, createToken(), createUser(), crypto, currentUser() (+16 more)

### Community 11 - "Manifiesto de la app"
Cohesion: 0.13
Nodes (14): background_color, categories, description, display, icons, name, orientation, prefer_related_applications (+6 more)

### Community 12 - "nightly-errors.js"
Cohesion: 0.09
Nodes (17): pg, from, INV_COLS, path, { Pool }, to, USER_COLS, fs (+9 more)

### Community 14 - "retitle.js"
Cohesion: 0.08
Nodes (31): ALL, APPLY, args, { buildTitle }, chrome, csv(), db, fs (+23 more)

### Community 15 - "batch-flow.test.js"
Cohesion: 0.14
Nodes (9): assert, fsSync, legalFile, os, path, queue, state, { test, describe, before, after, beforeEach } (+1 more)

### Community 16 - "listings.js"
Cohesion: 0.14
Nodes (22): blockedError(), confirmDialog(), { connect }, deleteListing(), DONE, gotoGuarded(), isBlocked(), openAndSelect() (+14 more)

### Community 17 - "Findings"
Cohesion: 0.14
Nodes (13): antislop Audit Report 002, Checked and passing, F1 (HIGH): Em dash used as UI text, F2 (HIGH): "Varias propiedades" fields ignore the theme, F3 (HIGH): Placeholder color fails in dark mode, F4 (HIGH): Privacy page states the wrong storage place, F5 (MEDIUM): `login.html` has its own color tokens, F6 (LOW): Inline style in the new video field (+5 more)

### Community 18 - "antislop-code Audit Report 003 (code comments)"
Cohesion: 0.18
Nodes (10): antislop-code Audit Report 003 (code comments), C1 (LOW): `====` banners above test groups, C2 (LOW): `---- … ----` labels, C3 (LOW): Stale and long header in `retitle.js`, C4 (LOW): Three-line header in `title.js`, Findings, Fix log (approved: C1 to C4), Kept on purpose (+2 more)

### Community 19 - "location-dialog.test.js"
Cohesion: 0.18
Nodes (10): chooseOption(), continueBlocked(), fillMissingLocation(), pickLoose(), readDialogOptions(), StopError, assert, { chooseOption } (+2 more)

### Community 20 - "phase8.test.js"
Cohesion: 0.17
Nodes (10): app, assert, crypto, http(), makeUser(), os, path, { spawn } (+2 more)

### Community 25 - "publishProperty"
Cohesion: 0.18
Nodes (15): chooseCategory(), confirmLockedLocation(), findFormPage(), formIdOf(), pendingTasks(), prewarmListing(), publishProperty(), startNewListing() (+7 more)

### Community 26 - "pg.js"
Cohesion: 0.17
Nodes (9): embedded-postgres, fs, os, path, { Pool }, startTestPg(), assert, { startTestPg } (+1 more)

### Community 27 - "mlCodeFromUrl"
Cohesion: 0.24
Nodes (9): cheerio, guardListingAction(), runScheduledValidation(), startValidationScheduler(), statusOf(), checkAvailability(), cheerio, parseAvailability() (+1 more)

### Community 28 - "video-url.test.js"
Cohesion: 0.33
Nodes (5): normalizeVideoUrl(), VIDEO_HOSTS, assert, { normalizeVideoUrl }, { test, describe }

### Community 29 - "fillLocation"
Cohesion: 0.32
Nodes (8): clickSuggestion(), fillLocation(), keyTokens(), normalizeText(), pickFromDialog(), settled(), showExactAddress(), suggestionMatches()

### Community 30 - "confirmTask"
Cohesion: 0.50
Nodes (8): confirmTask(), fillContact(), fillDescription(), fillPriceAndContact(), fillText(), fillVideo(), goToPricing(), resumeStage()

### Community 31 - "ref_node_fs"
Cohesion: 0.40
Nodes (4): fs, path, recordTimings(), stageDurations()

### Community 32 - "solar.test.js"
Cohesion: 0.40
Nodes (4): deriveLandAccess(), assert, { deriveOptionalSpecs, deriveLandAccess }, { test, describe }

### Community 34 - "audit-fixes.test.js"
Cohesion: 0.40
Nodes (4): assert, auth, { publishProperty }, { test, describe }

## Ambiguous Edges - Review These
- `Login con Google (propuesto)` → `Pantalla de login con usuario y contrasena`  [AMBIGUOUS]
  docs/flujo-online.html · relation: conceptually_related_to

## Knowledge Gaps
- **14 isolated node(s):** `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)`, `Migraciones en scripts/db/`, `Traza server.log (TRACE=1)` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 346 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Nueve etapas de Mercado Libre` connect `Pantalla Publicar en Mercado Libre (index.html)` to `publisher.js`?**
  _High betweenness centrality (0.073) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `publishProperty()` (e.g. with `Integración` and `publisher.js`) actually correct?**
  _`publishProperty()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `publisher.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11428571428571428 - nodes in this community are weakly interconnected._
- **Why does `Login con Google (OpenID Connect)` connect `Pantalla Publicar en Mercado Libre (index.html)` to `auth.js`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `scrapeProperty()` (e.g. with `Estructura` and `Integración`) actually correct?**
  _`scrapeProperty()` has 3 INFERRED edges - model-reasoned connections that need verification._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Login con Google (propuesto)` and `Pantalla de login con usuario y contrasena`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._