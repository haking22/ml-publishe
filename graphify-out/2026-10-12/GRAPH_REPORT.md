# Graph Report - ml-publisher  (2026-10-12)

## Corpus Check
- Corpus is ~40,858 words - fits in a single context window. You may not need a graph.

## Summary
- 489 nodes · 815 edges · 25 communities (19 shown, 6 thin omitted)
- Extraction: 87% EXTRACTED · 13% INFERRED · 0% AMBIGUOUS · INFERRED: 106 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Frontend de publicación
- Tests y procesado de imágenes
- Servidor Express y CORS
- Lista de publicación (CLI)
- Informes y errores de publicación
- Acceso y login con Google
- Dependencias del proyecto
- Navegador y sesión de Mercado Libre
- Eliminación de anuncios
- Lanzador y diálogos de usuario
- Tokens de autenticación
- Manifiesto de la app
- Migraciones de base de datos
- Registro e inventario
- Tests de flujo por lotes
- Tests de integración
- Gestión de usuarios (CLI)
- Sincronización de inventario
- Base de datos embebida
- Copia de tablas (CLI)
- Conexión a PostgreSQL
- Skill y reglas de graphify
- Script de arranque
- Service worker
- Script de build de la app Mac

## God Nodes (most connected - your core abstractions)
1. `publishProperty()` - 19 edges
2. `connect()` - 14 edges
3. `Pantalla Publicar en Mercado Libre (index.html)` - 13 edges
4. `main()` - 11 edges
5. `confirmTask()` - 10 edges
6. `scripts` - 9 edges
7. `scrapeProperty()` - 9 edges
8. `runAction()` - 9 edges
9. `Terminos y condiciones de uso` - 9 edges
10. `syncInventory()` - 8 edges

## Surprising Connections (you probably didn't know these)
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `Caddy (HTTPS) en la app online`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html
- `Agente virtualizacion (DevOps en GCE)` --semantically_similar_to--> `App en Docker con una Chrome por usuario`  [INFERRED] [semantically similar]
  .claude/agents/virtualizacion.md → docs/flujo-online.html
- `Login con Google (propuesto)` --semantically_similar_to--> `Login con Google (OpenID Connect)`  [INFERRED] [semantically similar]
  docs/flujo-online.html → .claude/agents/backend.md
- `Agente seguridad` --conceptually_related_to--> `Cookie de sesion propia (HttpOnly, Secure, 12 h)`  [INFERRED]
  .claude/agents/seguridad.md → docs/flujo-online.html
- `F2: bordes de campos bajo 3:1` --conceptually_related_to--> `Pantalla de login con usuario y contrasena`  [INFERRED]
  anti-slop/audit-001-2026-10-10.md → public/login.html

## Import Cycles
- None detected.

## Communities (25 total, 6 thin omitted)

### Community 0 - "Frontend de publicación"
Cohesion: 0.07
Nodes (54): CATEGORY_FOR_TYPE, chooseCategory(), chooseOption(), compressPhoto(), confirmLockedLocation(), confirmTask(), { connect }, continueBlocked() (+46 more)

### Community 1 - "Tests y procesado de imágenes"
Cohesion: 0.06
Nodes (30): sharp, assert, auth, { publishProperty }, { test, describe }, assert, { parseAvailability }, { test, describe } (+22 more)

### Community 2 - "Servidor Express y CORS"
Cohesion: 0.06
Nodes (33): cheerio, corsMiddleware(), activeBatches, auth, { checkAvailability }, chrome, { corsMiddleware }, crypto (+25 more)

### Community 3 - "Lista de publicación (CLI)"
Cohesion: 0.09
Nodes (33): args, auth, db, dropFromList(), DRY_RUN, fs, main(), path (+25 more)

### Community 4 - "Informes y errores de publicación"
Cohesion: 0.10
Nodes (35): Agente programador, Tabla publish_errors, Traza server.log (TRACE=1), Informe antislop 2026-10-10, Token --control para bordes de campos, F1: etiquetas de pestanas parten palabras a 320 px, F2: bordes de campos bajo 3:1, F3: campos blancos en modo oscuro (+27 more)

### Community 5 - "Acceso y login con Google"
Cohesion: 0.09
Nodes (30): Lista ALLOWED_EMAILS, Agente backend, Login con Google (OpenID Connect), Migraciones en scripts/db/, Aislamiento de /remoto por usuario, Suite de tests (node --test, tests/), Agente QA, Puertos CDP 9333 y 9400+ (+22 more)

### Community 6 - "Dependencias del proyecto"
Cohesion: 0.06
Nodes (30): dependencies, cheerio, dotenv, express, http-proxy, pg, playwright, sharp (+22 more)

### Community 7 - "Navegador y sesión de Mercado Libre"
Cohesion: 0.15
Nodes (21): resolveBatch(), listPropertyIds(), { chromium }, clearMercadoLibreCookies(), connect(), EXTRA_FLAGS, isLoggedIn(), isRunning() (+13 more)

### Community 8 - "Eliminación de anuncios"
Cohesion: 0.14
Nodes (22): blockedError(), confirmDialog(), { connect }, deleteListing(), DONE, gotoGuarded(), isBlocked(), openAndSelect() (+14 more)

### Community 9 - "Lanzador y diálogos de usuario"
Cohesion: 0.13
Nodes (17): APP, askUser(), CONFIG_FILE, crypto, fs, linkIfMissing(), loadConfig(), log() (+9 more)

### Community 10 - "Tokens de autenticación"
Cohesion: 0.18
Nodes (15): createToken(), crypto, currentUser(), db, fails, getCookie(), isHttps(), login() (+7 more)

### Community 11 - "Manifiesto de la app"
Cohesion: 0.13
Nodes (14): background_color, categories, description, display, icons, name, orientation, prefer_related_applications (+6 more)

### Community 12 - "Migraciones de base de datos"
Cohesion: 0.15
Nodes (10): fs, path, { Pool }, db, fs, KNOWN, main(), path (+2 more)

### Community 14 - "Tests de flujo por lotes"
Cohesion: 0.14
Nodes (9): app, assert, fsSync, legalFile, os, path, queue, state (+1 more)

### Community 15 - "Tests de integración"
Cohesion: 0.17
Nodes (9): assert, crypto, http(), makeUser(), os, path, { spawn }, { startTestPg } (+1 more)

### Community 16 - "Gestión de usuarios (CLI)"
Cohesion: 0.20
Nodes (6): path, readline, path, readline, createUser(), hashPassword()

### Community 17 - "Sincronización de inventario"
Cohesion: 0.29
Nodes (9): isClosedBrowserError(), mlCodeOf(), plusvalIdFrom(), summaryCounts(), syncInventory(), assert, setup(), { syncInventory, plusvalIdFrom, mlCodeOf } (+1 more)

### Community 18 - "Base de datos embebida"
Cohesion: 0.22
Nodes (6): embedded-postgres, fs, os, path, { Pool }, startTestPg()

### Community 19 - "Copia de tablas (CLI)"
Cohesion: 0.25
Nodes (6): from, INV_COLS, path, { Pool }, to, USER_COLS

## Ambiguous Edges - Review These
- `Login con Google (propuesto)` → `Pantalla de login con usuario y contrasena`  [AMBIGUOUS]
  docs/flujo-online.html · relation: conceptually_related_to

## Knowledge Gaps
- **14 isolated node(s):** `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Migraciones en scripts/db/`, `Traza server.log (TRACE=1)`, `Agente QA` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 249 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Nueve etapas de Mercado Libre` connect `Informes y errores de publicación` to `Frontend de publicación`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `Pantalla Publicar en Mercado Libre (index.html)` (e.g. with `Decision del usuario: reintentar, continuar o detener` and `Flujo de sincronizar inventario con Mercado Libre`) actually correct?**
  _`Pantalla Publicar en Mercado Libre (index.html)` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `dotenv`, `Skill graphify (.claude/skills/graphify)`, `Migraciones en scripts/db/` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Frontend de publicación` be split into smaller, more focused modules?**
  _Cohesion score 0.07456140350877193 - nodes in this community are weakly interconnected._
- **Why does `Flujo de la accion Lote de propiedades` connect `Informes y errores de publicación` to `Acceso y login con Google`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **Should `Tests y procesado de imágenes` be split into smaller, more focused modules?**
  _Cohesion score 0.05537098560354374 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Login con Google (propuesto)` and `Pantalla de login con usuario y contrasena`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._