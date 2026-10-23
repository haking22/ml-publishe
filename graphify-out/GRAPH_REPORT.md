# Graph Report - ml-publisher  (2026-10-23)

## Corpus Check
- 82 files · ~64,067 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 4, .css 2, .example 1)

## Summary
- 688 nodes · 1166 edges · 36 communities (29 shown, 7 thin omitted)
- Extraction: 87% EXTRACTED · 13% INFERRED · 0% AMBIGUOUS · INFERRED: 147 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ed710c4b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- publisher.js
- Prompt: ML Publisher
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
- Findings
- antislop-code Audit Report 003 (code comments)
- phase8.test.js
- Skill y reglas de graphify
- Script de arranque
- Service worker
- Script de build de la app Mac
- publishProperty
- pg.js
- availability.test.js
- ref_node_assert
- fillLocation
- confirmTask
- ref_node_path
- mlCodeFromUrl
- contador-publicacion.sh
- resume.test.js
- cors.js
- error-handler.test.js
- error-handler.js

## God Nodes (most connected - your core abstractions)
1. `publishProperty()` - 23 edges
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
- `Arquitectura` --references--> `publishProperty()`  [INFERRED]
  docs/prompt-app.md → src/browser/publisher.js
- `Formato de una regla` --references--> `match()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → scripts/add-plusval-id.js
- `Integración` --references--> `scrapeProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/backend/services/scraper.js
- `Formato de una regla` --references--> `normalizeText()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/browser/publisher.js
- `Integración` --references--> `publishProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/browser/publisher.js

## Import Cycles
- None detected.

## Communities (36 total, 7 thin omitted)

### Community 0 - "publisher.js"
Cohesion: 0.11
Nodes (21): AMENITY_SWITCHES, { buildTitle }, CATEGORY_FOR_TYPE, compressPhoto(), { connect }, DESCRIPTION_SWITCHES, downloadPhotos(), fetchPhoto() (+13 more)

### Community 1 - "Prompt: ML Publisher"
Cohesion: 0.25
Nodes (7): Arquitectura, Cómo se ejecuta, Endpoints principales, Interfaz (`public/`), Prompt: ML Publisher, Qué hace, Reglas de negocio

### Community 2 - "server.js"
Cohesion: 0.06
Nodes (29): activeBatches, auth, { checkAvailability }, chosenAnswers, chrome, { corsMiddleware }, crypto, { errorHandler } (+21 more)

### Community 3 - "publish-list.js"
Cohesion: 0.07
Nodes (40): Estructura, Formato de una regla, Reglas numéricas (`fields.json`), args, auth, db, dropFromList(), DRY_RUN (+32 more)

### Community 4 - "Pantalla Publicar en Mercado Libre (index.html)"
Cohesion: 0.05
Nodes (65): Lista ALLOWED_EMAILS, Agente backend, Login con Google (OpenID Connect), Migraciones en scripts/db/, Aislamiento de /remoto por usuario, Suite de tests (node --test, tests/), Agente programador, Tabla publish_errors (+57 more)

### Community 5 - "add-plusval-id.js"
Cohesion: 0.05
Nodes (56): appendIdOnMl(), APPLY, args, chrome, csv(), db, fs, LIMIT (+48 more)

### Community 6 - "package.json"
Cohesion: 0.06
Nodes (31): dependencies, cheerio, dotenv, express, http-proxy, pg, playwright, sharp (+23 more)

### Community 7 - "chrome.js"
Cohesion: 0.08
Nodes (34): resolveBatch(), checkSession(), { chromium }, clearMercadoLibreCookies(), EXTRA_FLAGS, isLoggedIn(), isRunning(), openChrome() (+26 more)

### Community 8 - "Puente de datos Plusval → Mercado Libre"
Cohesion: 0.10
Nodes (23): Decisiones acordadas, Fuera de alcance, Integración, Migración, Objetivo, Pruebas, Puente de datos Plusval → Mercado Libre, Puntos abiertos (+15 more)

### Community 9 - "Lanzador y diálogos de usuario"
Cohesion: 0.13
Nodes (17): APP, askUser(), CONFIG_FILE, crypto, fs, linkIfMissing(), loadConfig(), log() (+9 more)

### Community 10 - "auth.js"
Cohesion: 0.10
Nodes (22): path, readline, path, readline, createToken(), createUser(), crypto, currentUser() (+14 more)

### Community 11 - "Manifiesto de la app"
Cohesion: 0.13
Nodes (14): background_color, categories, description, display, icons, name, orientation, prefer_related_applications (+6 more)

### Community 12 - "nightly-errors.js"
Cohesion: 0.09
Nodes (17): pg, from, INV_COLS, path, { Pool }, to, USER_COLS, fs (+9 more)

### Community 14 - "retitle.js"
Cohesion: 0.05
Nodes (32): ALL, APPLY, args, { buildTitle }, chrome, csv(), db, fs (+24 more)

### Community 15 - "batch-flow.test.js"
Cohesion: 0.14
Nodes (9): assert, fsSync, legalFile, os, path, queue, state, { test, describe, before, after, beforeEach } (+1 more)

### Community 17 - "Findings"
Cohesion: 0.14
Nodes (13): antislop Audit Report 002, Checked and passing, F1 (HIGH): Em dash used as UI text, F2 (HIGH): "Varias propiedades" fields ignore the theme, F3 (HIGH): Placeholder color fails in dark mode, F4 (HIGH): Privacy page states the wrong storage place, F5 (MEDIUM): `login.html` has its own color tokens, F6 (LOW): Inline style in the new video field (+5 more)

### Community 18 - "antislop-code Audit Report 003 (code comments)"
Cohesion: 0.18
Nodes (10): antislop-code Audit Report 003 (code comments), C1 (LOW): `====` banners above test groups, C2 (LOW): `---- … ----` labels, C3 (LOW): Stale and long header in `retitle.js`, C4 (LOW): Three-line header in `title.js`, Findings, Fix log (approved: C1 to C4), Kept on purpose (+2 more)

### Community 20 - "phase8.test.js"
Cohesion: 0.17
Nodes (10): app, assert, crypto, http(), makeUser(), os, path, { spawn } (+2 more)

### Community 25 - "publishProperty"
Cohesion: 0.29
Nodes (12): categoryOf(), chooseCategory(), confirmLockedLocation(), ensureCategoryStep(), prewarmListing(), publishProperty(), startNewListing(), StopError (+4 more)

### Community 26 - "pg.js"
Cohesion: 0.17
Nodes (9): embedded-postgres, fs, os, path, { Pool }, startTestPg(), assert, { startTestPg } (+1 more)

### Community 27 - "availability.test.js"
Cohesion: 0.25
Nodes (8): cheerio, checkAvailability(), cheerio, parseAvailability(), readUntilTitle(), assert, { parseAvailability, readUntilTitle }, { test, describe }

### Community 28 - "ref_node_assert"
Cohesion: 0.05
Nodes (34): sharp, normalizeVideoUrl(), VIDEO_HOSTS, ensureOpenTab(), LOCATION_FOR_CITY, assert, auth, { publishProperty } (+26 more)

### Community 29 - "fillLocation"
Cohesion: 0.24
Nodes (11): chooseOption(), clickSuggestion(), continueBlocked(), fillLocation(), fillMissingLocation(), keyTokens(), normalizeText(), pickLoose() (+3 more)

### Community 30 - "confirmTask"
Cohesion: 0.50
Nodes (8): confirmTask(), fillContact(), fillDescription(), fillPriceAndContact(), fillText(), fillVideo(), goToPricing(), resumeStage()

### Community 31 - "ref_node_path"
Cohesion: 0.33
Nodes (4): fs, path, recordTimings(), stageDurations()

### Community 32 - "mlCodeFromUrl"
Cohesion: 0.40
Nodes (5): guardListingAction(), runScheduledValidation(), startValidationScheduler(), statusOf(), mlCodeFromUrl()

### Community 34 - "resume.test.js"
Cohesion: 0.29
Nodes (6): findFormPage(), formIdOf(), pendingTasks(), assert, { pendingTasks, formIdOf }, { test, describe }

### Community 36 - "error-handler.test.js"
Cohesion: 0.18
Nodes (9): express, createProcessGuards(), installProcessGuards(), assert, { createProcessGuards }, { errorHandler, INTERNAL_MESSAGE }, express, { spawnSync } (+1 more)

### Community 37 - "error-handler.js"
Cohesion: 0.60
Nodes (4): errorHandler(), isInternal(), PARSER_MESSAGES, statusOf()

## Ambiguous Edges - Review These
- `Login con Google (propuesto)` → `Pantalla de login con usuario y contrasena`  [AMBIGUOUS]
  docs/flujo-online.html · relation: conceptually_related_to

## Knowledge Gaps
- **14 isolated node(s):** `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)`, `Migraciones en scripts/db/`, `Traza server.log (TRACE=1)` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 371 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Nueve etapas de Mercado Libre` connect `Pantalla Publicar en Mercado Libre (index.html)` to `publisher.js`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `publishProperty()` (e.g. with `Arquitectura` and `Integración`) actually correct?**
  _`publishProperty()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `publisher.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11255411255411256 - nodes in this community are weakly interconnected._
- **Why does `Login con Google (OpenID Connect)` connect `Pantalla Publicar en Mercado Libre (index.html)` to `auth.js`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `scrapeProperty()` (e.g. with `Estructura` and `Integración`) actually correct?**
  _`scrapeProperty()` has 3 INFERRED edges - model-reasoned connections that need verification._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Login con Google (propuesto)` and `Pantalla de login con usuario y contrasena`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._