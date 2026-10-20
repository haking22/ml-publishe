# Graph Report - ml-publisher  (2026-10-15)

## Corpus Check
- 66 files · ~45,643 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 3, .css 2, .example 1)

## Summary
- 535 nodes · 903 edges · 26 communities (19 shown, 7 thin omitted)
- Extraction: 86% EXTRACTED · 14% INFERRED · 0% AMBIGUOUS · INFERRED: 127 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0b433185`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- publisher.js
- ref_node_assert
- server.js
- publish-list.js
- Pantalla Publicar en Mercado Libre (index.html)
- phase8.test.js
- package.json
- listings.js
- Puente de datos Plusval → Mercado Libre
- Lanzador y diálogos de usuario
- auth.js
- Manifiesto de la app
- Migraciones de base de datos
- Registro e inventario
- Terminos y condiciones de uso
- batch-flow.test.js
- availability.js
- ml-sync.test.js
- pg.js
- video-url.test.js
- cors.js
- Skill y reglas de graphify
- Script de arranque
- Service worker
- Script de build de la app Mac
- readAcceptance

## God Nodes (most connected - your core abstractions)
1. `publishProperty()` - 20 edges
2. `connect()` - 15 edges
3. `Pantalla Publicar en Mercado Libre (index.html)` - 13 edges
4. `main()` - 11 edges
5. `scrapeProperty()` - 11 edges
6. `confirmTask()` - 11 edges
7. `Puente de datos Plusval → Mercado Libre` - 11 edges
8. `fillLocation()` - 10 edges
9. `scripts` - 9 edges
10. `listCrmPropertyIds()` - 9 edges

## Surprising Connections (you probably didn't know these)
- `Formato de una regla` --references--> `normalizeText()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/browser/publisher.js
- `Estructura` --references--> `scrapeProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/backend/services/scraper.js
- `Integración` --references--> `scrapeProperty()`  [INFERRED]
  docs/superpowers/specs/2026-10-15-puente-datos-design.md → src/backend/services/scraper.js
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `Caddy (HTTPS) en la app online`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `App en Docker con una Chrome por usuario`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html

## Import Cycles
- None detected.

## Communities (26 total, 7 thin omitted)

### Community 0 - "publisher.js"
Cohesion: 0.06
Nodes (65): Integración, Migración, Objetivo, AMENITY_SWITCHES, CATEGORY_FOR_TYPE, chooseCategory(), chooseOption(), clickSuggestion() (+57 more)

### Community 1 - "ref_node_assert"
Cohesion: 0.05
Nodes (33): sharp, assert, auth, { publishProperty }, { test, describe }, assert, { parseAvailability }, { test, describe } (+25 more)

### Community 2 - "server.js"
Cohesion: 0.07
Nodes (23): activeBatches, auth, { checkAvailability }, chosenAnswers, chrome, { corsMiddleware }, crypto, express (+15 more)

### Community 3 - "publish-list.js"
Cohesion: 0.08
Nodes (38): args, auth, db, dropFromList(), DRY_RUN, fs, main(), path (+30 more)

### Community 4 - "Pantalla Publicar en Mercado Libre (index.html)"
Cohesion: 0.10
Nodes (35): Agente programador, Tabla publish_errors, Traza server.log (TRACE=1), Informe antislop 2026-10-10, Token --control para bordes de campos, F1: etiquetas de pestanas parten palabras a 320 px, F2: bordes de campos bajo 3:1, F3: campos blancos en modo oscuro (+27 more)

### Community 5 - "phase8.test.js"
Cohesion: 0.17
Nodes (9): assert, crypto, http(), makeUser(), os, path, { spawn }, { startTestPg } (+1 more)

### Community 6 - "package.json"
Cohesion: 0.06
Nodes (30): dependencies, cheerio, dotenv, express, http-proxy, pg, playwright, sharp (+22 more)

### Community 7 - "listings.js"
Cohesion: 0.07
Nodes (47): { chromium }, clearMercadoLibreCookies(), connect(), ensureOpenTab(), EXTRA_FLAGS, isLoggedIn(), isRunning(), openChrome() (+39 more)

### Community 8 - "Puente de datos Plusval → Mercado Libre"
Cohesion: 0.18
Nodes (10): Decisiones acordadas, Estructura, Formato de una regla, Fuera de alcance, Pruebas, Puente de datos Plusval → Mercado Libre, Puntos abiertos, Reglas de homologación acordadas (+2 more)

### Community 9 - "Lanzador y diálogos de usuario"
Cohesion: 0.13
Nodes (17): APP, askUser(), CONFIG_FILE, crypto, fs, linkIfMissing(), loadConfig(), log() (+9 more)

### Community 10 - "auth.js"
Cohesion: 0.07
Nodes (29): pg, path, readline, from, INV_COLS, path, { Pool }, to (+21 more)

### Community 11 - "Manifiesto de la app"
Cohesion: 0.13
Nodes (14): background_color, categories, description, display, icons, name, orientation, prefer_related_applications (+6 more)

### Community 12 - "Migraciones de base de datos"
Cohesion: 0.15
Nodes (10): fs, path, { Pool }, db, fs, KNOWN, main(), path (+2 more)

### Community 14 - "Terminos y condiciones de uso"
Cohesion: 0.09
Nodes (30): Lista ALLOWED_EMAILS, Agente backend, Login con Google (OpenID Connect), Migraciones en scripts/db/, Aislamiento de /remoto por usuario, Suite de tests (node --test, tests/), Agente QA, Puertos CDP 9333 y 9400+ (+22 more)

### Community 15 - "batch-flow.test.js"
Cohesion: 0.14
Nodes (9): app, assert, fsSync, legalFile, os, path, queue, state (+1 more)

### Community 16 - "availability.js"
Cohesion: 0.24
Nodes (9): cheerio, guardListingAction(), runScheduledValidation(), startValidationScheduler(), statusOf(), checkAvailability(), cheerio, parseAvailability() (+1 more)

### Community 17 - "ml-sync.test.js"
Cohesion: 0.29
Nodes (9): isClosedBrowserError(), mlCodeOf(), plusvalIdFrom(), summaryCounts(), syncInventory(), assert, setup(), { syncInventory, plusvalIdFrom, mlCodeOf } (+1 more)

### Community 18 - "pg.js"
Cohesion: 0.22
Nodes (6): embedded-postgres, fs, os, path, { Pool }, startTestPg()

### Community 19 - "video-url.test.js"
Cohesion: 0.33
Nodes (5): normalizeVideoUrl(), VIDEO_HOSTS, assert, { normalizeVideoUrl }, { test, describe }

## Ambiguous Edges - Review These
- `Login con Google (propuesto)` → `Pantalla de login con usuario y contrasena`  [AMBIGUOUS]
  docs/flujo-online.html · relation: conceptually_related_to

## Knowledge Gaps
- **14 isolated node(s):** `dotenv`, `Migraciones en scripts/db/`, `Caddy con HTTPS automático`, `PostgreSQL con volumen en /data`, `Ley 172-13 de proteccion de datos (RD)` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 272 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Nueve etapas de Mercado Libre` connect `Pantalla Publicar en Mercado Libre (index.html)` to `publisher.js`?**
  _High betweenness centrality (0.088) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `publishProperty()` (e.g. with `Integración` and `publisher.js`) actually correct?**
  _`publishProperty()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `dotenv`, `Migraciones en scripts/db/`, `Caddy con HTTPS automático` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `publisher.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06321334503950835 - nodes in this community are weakly interconnected._
- **Why does `Flujo de la accion Lote de propiedades` connect `Pantalla Publicar en Mercado Libre (index.html)` to `Terminos y condiciones de uso`?**
  _High betweenness centrality (0.083) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `Pantalla Publicar en Mercado Libre (index.html)` (e.g. with `Decision del usuario: reintentar, continuar o detener` and `Flujo de sincronizar inventario con Mercado Libre`) actually correct?**
  _`Pantalla Publicar en Mercado Libre (index.html)` has 3 INFERRED edges - model-reasoned connections that need verification._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Login con Google (propuesto)` and `Pantalla de login con usuario y contrasena`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._