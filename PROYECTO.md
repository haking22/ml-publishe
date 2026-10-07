# 📱 ML Publisher - Proyecto Completo

## Descripción General
Aplicación web automatizada para publicar propiedades en Mercado Libre desde Plusval.com.do. Automatiza el proceso de llenar formularios y publica lotes de propiedades con manejo inteligente de errores y reintentos.

---

## ✨ Características Principales

### 1. **Publicación de Propiedades**
- ✅ Publicación de una propiedad individual
- ✅ Publicación en lote (hasta 50 propiedades)
- ✅ Scraping automático desde Plusval
- ✅ Búsqueda por URL o término

### 2. **Manejo Inteligente de Errores**

#### Errores de Datos Faltantes (Missing-Data)
- ⏸ Se pausa la ejecución del lote
- 📢 Muestra notificación elegante con:
  - Descripción del error
  - Opciones de Mercado Libre disponibles
  - **Input de confirmación** (nuevo)
- 👤 Usuario arregla datos en Chrome
- 🔄 **Reintenta AUTOMÁTICAMENTE la misma propiedad**
- ✅ Si tiene éxito → "✓ Publicada"
- ❌ Si falla → "❌ Error (reintento falló)"

#### Otros Errores
- ⏸ Se pausa la ejecución
- 📢 Muestra notificación con detalles
- 👤 Usuario hace click "✓ Continuar"
- 🔄 **Reintenta AUTOMÁTICAMENTE la misma propiedad**
- ✅/❌ Continúa con la siguiente

### 3. **Interfaz de Usuario**

#### Modal de Notificación
```
⚠️ La aplicación se detuvo
─────────────────────────────
Propiedad XXX: [Error message]

Opciones de Mercado Libre:
• Opción 1
• Opción 2
• Opción 3

[Input: Confirma: ya escribiste en Chrome]

✓ Continuar
```

#### Resumen Final
```
❌ 2 propiedades no publicadas:
• Propiedad 19410: La propiedad 19410 no existe...
• Búsqueda de inmuebles: Mercado Libre no sugirió...
```

### 4. **Captura de Errores**
- 📋 Todas las propiedades con error se guardan
- 📝 Mensaje de error específico para cada una
- 📊 Resumen visual al final del lote
- 🎯 Fácil identificación de qué falló y por qué

---

## 🏗️ Arquitectura Técnica

### Backend (Node.js/Express)
```
src/
├── backend/
│   ├── server.js          # Express API principal
│   ├── auth.js            # Autenticación con sesiones HMAC
│   ├── registry.js        # Registro de propiedades publicadas
│   ├── browser/
│   │   ├── chrome.js      # Manejo de Chrome/Playwright
│   │   └── publisher.js   # Automatización de formularios
│   └── services/
│       └── scraper.js     # Scraping de Plusval
```

### Frontend (Vanilla JS)
```
public/
├── index.html             # UI principal con CSS-in-JS
├── login.html             # Página de login
└── legal/                 # Documentos legales
```

### Flujo de Datos
```
URL de Plusval
        ↓
  Scraping (Puppeteer)
        ↓
  Validación de datos
        ↓
  Automatización (Playwright)
        ↓
  Formulario Mercado Libre
        ↓
  [Error?] → Pausa → Reintento
        ↓
  ✓ Publicada / ❌ Error
        ↓
  Registro en BD
```

---

## 🔧 Cambios Implementados

### 1. Sistema de Reintentos
**Archivo**: `public/index.html` (líneas 570-632)
- Captura errores de propiedad específica
- Reintenta la **misma propiedad**, no la siguiente
- Maneja respuesta del usuario antes de reintentar

### 2. Input de Confirmación
**Archivo**: `public/index.html` (línea 493-497)
- Placeholder claro: "Confirma: ya escribiste en Chrome"
- Validación visual que el usuario completó el arreglo
- Captura respuesta con `showAlert()`

### 3. Resumen de Errores
**Archivo**: `public/index.html` (línea 484 + evento batch-done)
- Array `errors[]` guarda propiedades fallidas
- Resumen visual con fondo rojo al final
- Lista clara de qué falló y por qué

### 4. Manejo de Missing-Data vs Otros Errores
**Archivo**: `public/index.html` (línea 560-631)
- Detección con regex: `/falta|vacío|required|completa|requiere|no se pudo confirmar/i`
- Missing-data: Muestra input de confirmación
- Otros: Solo muestra error, sin input
- Ambos reintentan la propiedad después

---

## 📊 Estados de Propiedades

```
En espera           → Aún no procesada
Leyendo ficha…      → Scrapeando datos
[Etapa]…            → En alguna etapa del formulario
Reintentando…       → Intentando de nuevo
✓ Publicada         → Link clickeable a Mercado Libre
❌ Error            → Error inicial
❌ Error (reintento falló) → Reintento también falló
⏹ No se publicó     → Fue pausada la ejecución
⏸ Pausado           → Esperando acción del usuario
```

---

## 🔐 Seguridad

### Autenticación
- Scrypt password hashing (crypto.scrypt)
- HMAC-SHA256 para session tokens
- timingSafeEqual para comparación de tokens

### Sesiones
- Session tokens en cookies
- Validación en cada request
- Registro de acceso

### Validación
- Validación de URLs en server-side
- Sanitización de entrada
- CORS y headers de seguridad

---

## 📈 Flujo de Publicación en Lote

```
1. Usuario ingresa URL de búsqueda
2. Backend extrae propiedades (max 50)
3. Frontend muestra lista con estados
4. Para cada propiedad:
   ├─ Scraping → Validación → Automatización
   ├─ ¿Error? → Pausa → Notificación
   ├─ ¿Usuario continúa? → Reintento
   └─ ¿Exitoso? → Registra & continúa
5. Al completar → Muestra resumen
6. Si hay errores → Lista visual de qué falló
```

---

## 🎨 Diseño Visual

### Color Scheme
```
--coralina: #E8EBE4        (Fondo claro)
--papel: #FBFCF9           (Tarjetas)
--caoba: #2E1D15           (Texto principal)
--caoba-suave: #6E5A4E     (Texto secundario)
--mar: #0B6B6A             (Botones primarios)
--error: #A3261C           (Errores)
--error-fondo: #F7E6E3     (Fondo de errores)
```

### Responsive
- ✅ Testado 320-1440px
- ✅ Modo claro y oscuro
- ✅ Touch-friendly (min 52px buttons)

---

## 📋 Checklist de Características

### Core
- [x] Publicación individual
- [x] Publicación en lote
- [x] Scraping automático
- [x] Automatización de formularios
- [x] Registro de publicaciones

### Errores & Reintentos
- [x] Pausa en errores
- [x] Notificación elegante
- [x] Reintento de misma propiedad
- [x] Captura de respuesta del usuario
- [x] Input de confirmación
- [x] Diferenciación missing-data vs otros

### UI & UX
- [x] Modal de notificación
- [x] Estados visuales claros
- [x] Progreso en tiempo real
- [x] Resumen de errores
- [x] Responsive design
- [x] Dark mode support

### Seguridad
- [x] Autenticación
- [x] Session tokens
- [x] Password hashing
- [x] Validación server-side

---

## 🚀 Cómo Usar

### Inicio
```bash
npm install
node src/backend/server.js
# Navega a http://localhost:3000
```

### Publicar Una Propiedad
1. Pestaña "Una propiedad"
2. Pega link de Plusval
3. Click "Ver ficha"
4. Verifica datos
5. Click "Publicar"

### Publicar Lote
1. Pestaña "Varias propiedades"
2. Pega URL de búsqueda de Plusval
3. Ajusta cantidad (máx 50)
4. Click "Publicar X propiedades"
5. Maneja errores cuando aparezcan
6. Revisa resumen final

### Manejar Errores
1. Lee la notificación
2. Lee las opciones de Mercado Libre
3. Arregla en Chrome (la otra ventana)
4. Confirma en el input (si existe)
5. Click "✓ Continuar"
6. El sistema reintenta automáticamente

---

## 📊 Estadísticas

- **Usuarios**: 1 (luis22)
- **Sesiones**: Token-based (HMAC)
- **Propiedades/lote**: Hasta 50
- **Tiempo entre propiedades**: 10 segundos
- **Timeout scraping**: 15 segundos

---

## 🔮 Posibles Mejoras Futuras

- [ ] Exportar resumen de errores a CSV
- [ ] Reintentos automáticos (sin intervención)
- [ ] Historial de publicaciones
- [ ] Estadísticas por usuario
- [ ] Webhooks para notificaciones
- [ ] API webhook para integraciones
- [ ] Dashboard con métricas
- [ ] Multi-idioma

---

## 📅 Historial de Cambios

### v1.0 (Actual)
- ✨ Sistema completo de publicación en lote
- ✨ Manejo inteligente de errores
- ✨ Reintento automático de propiedades
- ✨ Input de confirmación para missing-data
- ✨ Resumen visual de errores
- ✨ UI responsiva con dark mode

---

## 👤 Autor
luis22 (Luis Manuel Rodríguez)

## 📝 Licencia
Privado - Uso interno solo

---

**Última actualización**: 2026-10-06
