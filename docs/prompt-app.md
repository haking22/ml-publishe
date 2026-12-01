# Prompt: ML Publisher

Construye **ML Publisher**, una aplicación web local (Node.js ≥ 22.13, Express 5, PostgreSQL, Playwright, cheerio, sharp) que publica propiedades de la inmobiliaria Plusval en Mercado Libre República Dominicana, automatizando el formulario de Mercado Libre con un Google Chrome real.

## Qué hace

1. **Obtener datos de una propiedad.** El usuario pega un link de Plusval, público (`plusval.com.do/propiedad/...`) o del CRM (`crmv3.plusval.com.do/propiedades/...`). La app extrae: título, precio, tipo, operación (venta/alquiler), características, descripción, fotos (en el orden del CRM, en tamaño completo), coordenadas, ID de Plusval y URL de video.
2. **Publicar en Mercado Libre.** Con la sesión de Mercado Libre ya abierta en Chrome, el robot llena el formulario por etapas: abrir formulario → categoría (Inmuebles, venta/alquiler) → ubicación (ciudad, Continuar) → fotos (subir y esperar) → características → título y descripción → precio y contacto (teléfono del usuario) → publicar y registrar en la base.
3. **Publicación en lote.** Acepta una lista del CRM o varios links y publica propiedad por propiedad. Antes de empezar muestra el conteo (`/api/ml/batch/count`). Si una etapa falla (sobre todo Ubicación), el lote se **pausa** y espera la decisión del usuario: reintentar, continuar con la siguiente o detener. Reintenta automáticamente solo los fallos por atasco, precarga la siguiente propiedad mientras publica la actual, mide el tiempo de cada etapa y se detiene si Chrome se cuelga. Hay botón "Detener lote".
4. **Inventario.** Valida el CRM contra lo publicado, sincroniza el inventario con Mercado Libre (cursor de sincronización, agregar, pausar), y permite pausar o eliminar publicaciones. Cada publicación guarda su ciclo de vida (activa, pausada, eliminada).
5. **Registro de errores.** Guarda los errores de publicación por etapa, con un reporte nocturno (`scripts/nightly-errors.js`).

## Reglas de negocio

- En todas las propiedades, "Red Inmobiliaria" va en **Sí** con **50%** de comisión a compartir.
- Los títulos se generan con un servicio propio (`services/title.js`) y llevan el ID de Plusval.
- Las publicaciones se crean con la cuenta de Mercado Libre del propio usuario y bajo su responsabilidad; hay que aceptar términos y condiciones antes de usar la app (gate de aceptación, con política de privacidad y descargo de responsabilidad en `public/legal/`).

## Arquitectura

- `src/backend/`: `server.js` (Express, API y archivos estáticos), `auth.js` (login con usuario y contraseña, registro, sesión, perfil con teléfono), `db.js`, `registry.js`, `publish-errors.js`, `publish-timings.js`, `video-url.js`, `cors.js`, `services/` (`scraper.js`, `title.js`, `availability.js`, `ml-sync.js`).
- `src/browser/`: `chrome.js` (abre y conecta a Google Chrome por CDP con un perfil propio del proyecto, un puerto por usuario), `crm.js` (lee IDs, fotos y datos del CRM), `publisher.js` (`publishProperty()`, las etapas del formulario), `listings.js` (pausar, eliminar, sincronizar).
- Cada usuario tiene su propio Chrome y su propio perfil.
- Base de datos con migraciones numeradas en `scripts/db/` (`npm run migrate`), más scripts para añadir usuarios y poner contraseñas.
- Pruebas con `node --test` en `tests/`.

## Endpoints principales

`GET /healthz` · `POST /api/login`, `/api/register`, `/api/logout` · `GET /api/session` · `GET|POST /api/profile` · `GET /api/legal`, `POST /api/legal/accept` · `POST /api/preview` · `POST /api/chrome/open`, `GET /api/chrome/status` · `POST /api/ml/publish` · `POST /api/ml/batch`, `/batch/count`, `/batch/stop`, `/batch/decision` · `POST /api/inventory/validate`, `/sync`, `/sync/pause`, `/sync/add` · `POST /api/listings/pause`, `/delete` · `GET /api/inventory`.
Todo lo que toca Mercado Libre exige sesión y términos aceptados.

## Interfaz (`public/`)

Una sola página en español, tema oscuro con campos oscuros, que funciona desde 320 px de ancho. Arriba: usuario y teléfono, estado de Chrome ("Chrome cerrado/abierto"), botones **Abrir Chrome** y **Salir**. Título "Publicar en Mercado Libre". Tres pestañas: **Una propiedad** (campo de link y botón "Ver ficha"), **Validar el CRM** e **Inventario**. Al pie: términos, privacidad y descargo. Valida las URLs con mensajes propios. Es instalable como app (`manifest.json`, `sw.js`).

## Cómo se ejecuta

```bash
npm install
npm run migrate
npm run dev      # http://localhost:3000
npm test
```

Pasos de uso: abrir Chrome desde la app, iniciar sesión en Mercado Libre a mano (queda guardada en el perfil), pegar el link y publicar.
