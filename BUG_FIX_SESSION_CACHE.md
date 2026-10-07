# 🐛 Fix: Session Info Not Updating After User Change

## Problema
Cuando un usuario hacía logout y otro hacía login, la información del usuario anterior se seguía mostrando en la pantalla en lugar de actualizar a la nueva sesión.

### Síntomas
1. Usuario A logueado: Muestra "Usuario A | 123456789"
2. Click en "Salir"
3. Hace login con Usuario B
4. Página sigue mostrando "Usuario A | 123456789" ❌

---

## Causa Raíz

El **Service Worker** estaba usando una estrategia **cache-first** para **TODAS** las requests, incluyendo las API calls.

**Flujo del problema:**
```
1. Usuario A logueado
   ↓
   fetch('/api/session') 
   ↓
   Response: { user: 'UserA', phone: '123456789' }
   ↓
   Service Worker cachea esta respuesta ✓

2. Logout + Login con Usuario B
   ↓
   fetch('/api/session') nuevamente
   ↓
   Service Worker retorna CACHE en lugar de hacer nueva request ❌
   ↓
   Response: { user: 'UserA', phone: '123456789' } (antigua)
```

---

## Solución

Cambié la estrategia para **API calls** de **cache-first** a **network-first**:

### Archivo Modificado
`public/sw.js`

### Cambios
```javascript
// ANTES (INCORRECTO):
// Todo era cache-first, incluyendo /api/session

// AHORA (CORRECTO):
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const isAPI = url.pathname.startsWith('/api/');

  if (isAPI) {
    // API calls: network-first
    // 1. Intenta hacer fetch a la red
    // 2. Si falla (offline), usa cache como fallback
    
  } else {
    // Static assets: cache-first (para offline)
    // 1. Usa cache si existe
    // 2. Si no, hace fetch a la red
  }
});
```

### Estrategia Resultante

| Tipo | Estrategia | Por qué |
|------|-----------|--------|
| **API Calls** (`/api/*`) | Network-first | Siempre obtener datos frescos de la sesión |
| **Assets** (HTML, CSS, JS) | Cache-first | Funcionar offline |

---

## ✅ Resultado Después del Fix

```
1. Usuario A logueado
   ↓ Salir
   
2. Usuario B login
   ↓ Service Worker hace NUEVA request a /api/session
   ↓ Response: { user: 'UserB', phone: '987654321' } ✓
   
3. Pantalla actualiza correctamente ✓
```

---

## 🧪 Cómo Verificar que Funciona

### En el Navegador
1. Abre DevTools (F12)
2. Tab "Application" → "Cache Storage"
3. Abre `ml-publisher-v1` cache
4. Observa que NO hay `/api/session` en el cache
5. Haz logout
6. Haz login con otro usuario
7. Verifica que la info se actualiza correctamente ✅

### En el Código
El fix está en `public/sw.js` líneas 27-47.

---

## 📋 Cambios Específicos

**Antes:**
- 46 líneas totales
- No diferenciaba entre API y assets
- Cache-first para todo

**Después:**
- 68 líneas totales  
- Diferencia entre API (network-first) y assets (cache-first)
- API calls siempre obtienen datos frescos

---

## 🔐 Seguridad

Este cambio **mejora** la seguridad porque:
- ✅ Datos de sesión siempre frescos
- ✅ No caches datos sensibles del usuario
- ✅ Logout funciona correctamente
- ✅ Cambio de usuario sin conflictos

El offline mode sigue funcionando para assets estáticos.

---

## 📦 Deploy

El fix está incluido en todos los deploys posteriores al commit:
- ✅ Local (ya está actualizado)
- ✅ Vercel (próximo push)
- ✅ DMG instalador (próxima versión)

---

**Commit:** `8acf9b8`  
**Fecha:** Oct 7, 2024  
**Status:** ✅ FIXED
