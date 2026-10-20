# Graph Report - ml-publisher  (2026-10-14)

## Corpus Check
- 72 files · ~47,987 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 3, .css 2, .example 1)

## Summary
- 610 nodes · 1068 edges · 26 communities (21 shown, 5 thin omitted)
- Extraction: 88% EXTRACTED · 11% INFERRED · 0% AMBIGUOUS · INFERRED: 122 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `486660e1`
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
- chrome.js
- listings.js
- Lanzador y diálogos de usuario
- auth.js
- Manifiesto de la app
- Migraciones de base de datos
- Registro e inventario
- crear-propiedad.js
- batch-flow.test.js
- subir-portada.js
- subir-fotos.js
- pg.js
- acortar-titulo.js
- registry-sync.test.js
- Skill y reglas de graphify
- Script de arranque
- Service worker
- Script de build de la app Mac
- titulo.test.js

## God Nodes (most connected - your core abstractions)
1. `connect()` - 27 edges
2. `publishProperty()` - 19 edges
3. `main()` - 16 edges
4. `Pantalla Publicar en Mercado Libre (index.html)` - 13 edges
5. `main()` - 11 edges
6. `portFor()` - 11 edges
7. `main()` - 10 edges
8. `readCrmImages()` - 10 edges
9. `confirmTask()` - 10 edges
10. `fillLocation()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `Caddy (HTTPS) en la app online`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `App en Docker con una Chrome por usuario`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html
- `Login con Google (propuesto)` --semantically_similar_to--> `Login con Google (OpenID Connect)`  [INFERRED] [semantically similar]
  docs/flujo-online.html → .claude/agents/backend.md
- `Boton Detener lote` --conceptually_related_to--> `Decision del usuario: reintentar, continuar o detener`  [INFERRED]
  public/index.html → docs/flujo-lote.html
- `Agente seguridad` --conceptually_related_to--> `Cookie de sesion propia (HttpOnly, Secure, 12 h)`  [INFERRED]
  .claude/agents/seguridad.md → docs/flujo-online.html

## Import Cycles
- None detected.

## Communities (26 total, 5 thin omitted)

### Community 0 - "publisher.js"
Cohesion: 0.07
Nodes (57): CATEGORY_FOR_TYPE, chooseCategory(), chooseOption(), clickSuggestion(), compressPhoto(), confirmLockedLocation(), confirmTask(), { connect } (+49 more)

### Community 1 - "ref_node_assert"
Cohesion: 0.06
Nodes (33): sharp, isClosedBrowserError(), mlCodeOf(), plusvalIdFrom(), summaryCounts(), syncInventory(), assert, auth (+25 more)

### Community 2 - "server.js"
Cohesion: 0.06
Nodes (35): cheerio, corsMiddleware(), activeBatches, auth, { checkAlterEstate }, { checkAvailability }, chosenAnswers, chrome (+27 more)

### Community 3 - "publish-list.js"
Cohesion: 0.08
Nodes (37): args, auth, db, dropFromList(), DRY_RUN, fs, main(), path (+29 more)

### Community 4 - "Pantalla Publicar en Mercado Libre (index.html)"
Cohesion: 0.05
Nodes (65): Lista ALLOWED_EMAILS, Agente backend, Login con Google (OpenID Connect), Migraciones en scripts/db/, Aislamiento de /remoto por usuario, Suite de tests (node --test, tests/), Agente programador, Tabla publish_errors (+57 more)

### Community 5 - "phase8.test.js"
Cohesion: 0.17
Nodes (9): assert, crypto, http(), makeUser(), os, path, { spawn }, { startTestPg } (+1 more)

### Community 6 - "package.json"
Cohesion: 0.06
Nodes (30): dependencies, cheerio, dotenv, express, http-proxy, pg, playwright, sharp (+22 more)

### Community 7 - "chrome.js"
Cohesion: 0.06
Nodes (49): actionButton(), args, { connect, portFor }, ids, isPublished(), main(), PORT, PORTALS (+41 more)

### Community 8 - "listings.js"
Cohesion: 0.14
Nodes (22): blockedError(), confirmDialog(), { connect }, deleteListing(), DONE, gotoGuarded(), isBlocked(), openAndSelect() (+14 more)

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

### Community 14 - "crear-propiedad.js"
Cohesion: 0.14
Nodes (21): args, checkSale(), { connect, portFor }, fieldFor(), fillLocation(), fillLongDescription(), fillOwner(), fillText() (+13 more)

### Community 15 - "batch-flow.test.js"
Cohesion: 0.14
Nodes (9): app, assert, fsSync, legalFile, os, path, queue, state (+1 more)

### Community 16 - "subir-portada.js"
Cohesion: 0.14
Nodes (15): nextAnswer(), readline, stopAnswers(), [alterId, plusvalId], args, { connect, portFor }, { downloadPhotos }, fs (+7 more)

### Community 17 - "subir-fotos.js"
Cohesion: 0.15
Nodes (15): startAnswers(), [alterId, plusvalId], args, { connect, portFor }, { downloadPhotos }, fs, main(), markGallery() (+7 more)

### Community 18 - "pg.js"
Cohesion: 0.29
Nodes (4): fs, os, path, { Pool }

### Community 19 - "acortar-titulo.js"
Cohesion: 0.19
Nodes (11): args, { connect, portFor }, editUrl(), ids, main(), PORT, readTitle(), SAVE (+3 more)

### Community 20 - "registry-sync.test.js"
Cohesion: 0.29
Nodes (5): embedded-postgres, startTestPg(), assert, { startTestPg }, { test, describe, before, after }

### Community 25 - "titulo.test.js"
Cohesion: 0.25
Nodes (6): formFrom(), DANGLING, shortenTitle(), assert, { shortenTitle, MAX_TITLE }, { test, describe }

## Ambiguous Edges - Review These
- `Login con Google (propuesto)` → `Pantalla de login con usuario y contrasena`  [AMBIGUOUS]
  docs/flujo-online.html · relation: conceptually_related_to

## Knowledge Gaps
- **14 isolated node(s):** `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)`, `Migraciones en scripts/db/`, `Traza server.log (TRACE=1)` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 313 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Nueve etapas de Mercado Libre` connect `Pantalla Publicar en Mercado Libre (index.html)` to `publisher.js`?**
  _High betweenness centrality (0.084) - this node is a cross-community bridge._
- **What connects `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Reglas de graphify (CLAUDE.md raiz)` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `publisher.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0711864406779661 - nodes in this community are weakly interconnected._
- **Why does `connect()` connect `chrome.js` to `publisher.js`, `listings.js`, `crear-propiedad.js`, `subir-portada.js`, `subir-fotos.js`, `acortar-titulo.js`?**
  _High betweenness centrality (0.055) - this node is a cross-community bridge._
- **Should `ref_node_assert` be split into smaller, more focused modules?**
  _Cohesion score 0.057971014492753624 - nodes in this community are weakly interconnected._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.056025369978858354 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Login con Google (propuesto)` and `Pantalla de login con usuario y contrasena`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._