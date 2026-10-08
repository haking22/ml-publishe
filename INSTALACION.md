# 🚀 GUÍA DE INSTALACIÓN - ML Publisher

**Última actualización**: 2026-10-07  
**Versión**: 1.0.0

---

## ⚡ INSTALACIÓN RÁPIDA (5 minutos)

### En macOS/Linux:
```bash
# 1. Descargar y descomprimir
unzip ml-publisher-complete.zip
cd ml-publisher

# 2. Ejecutar instalación automática
bash scripts/install.sh

# 3. Iniciar servidor
npm run dev

# 4. Abrir en navegador
open http://localhost:3000
```

### En Windows (PowerShell):
```powershell
# 1. Descomprimir
Expand-Archive ml-publisher-complete.zip
cd ml-publisher

# 2. Ejecutar instalación
npm install
# Luego seguir pasos manuales (ver abajo)

# 3. Iniciar servidor
npm run dev
```

---

## 📋 REQUISITOS PREVIOS

- **Node.js 22.13+** - Descarga desde https://nodejs.org/
- **npm 10+** - Incluido con Node.js
- **Chrome** - Para Mercado Libre (opcional, Playwright también descargará Chromium)
- **Internet** - Para OAuth de Mercado Libre

### Verificar requisitos:
```bash
node --version    # v22.13.0 o superior
npm --version     # 10.x.x o superior
```

---

## 🔧 INSTALACIÓN PASO A PASO

### Opción A: Automática (recomendado)

```bash
bash scripts/install.sh
```

El script hará:
- ✅ Verificar Node.js y npm
- ✅ Instalar dependencias
- ✅ Crear `.env` con variables
- ✅ Generar `SESSION_SECRET` seguro
- ✅ Verificar que el servidor inicia
- ✅ Mostrar instrucciones finales

### Opción B: Manual

#### 1. Instalar dependencias
```bash
npm install
```

#### 2. Crear archivo `.env`
```bash
cp .env.example .env
```

#### 3. Editar `.env` con tu editor favorito
```bash
# Abre .env y configura:

PORT=3000
SELLER_PHONE=tu_numero_aqui         # Ej: 8498637953

# Genera SESSION_SECRET con:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
SESSION_SECRET=tu_secret_aqui

# OAuth Mercado Libre (opcional ahora, requerido para publicar)
ML_CLIENT_ID=
ML_CLIENT_SECRET=
ML_REDIRECT_URI=http://localhost:3000/api/auth/callback
```

#### 4. Verificar instalación
```bash
npm run start
# Debería ver: "Server running on port 3000"
# Presiona Ctrl+C para detener
```

---

## 👤 CREAR USUARIO

Después de la instalación, crea tu primer usuario:

```bash
node scripts/set-password.js tu_usuario
```

Ej:
```bash
node scripts/set-password.js luis22
# Pide contraseña (sin mostrar)
# Pide confirmación
# ✅ Usuario creado
```

### Credenciales de prueba (si viniste con data/users.json):
- Usuario: `luis22`
- Usuario: `samantha23`
- Usuario: `carlos_dev`

---

## 🚀 INICIAR LA APLICACIÓN

### Desarrollo (con hot-reload):
```bash
npm run dev
```
- Detecta cambios en `src/` y reinicia automáticamente
- Abre http://localhost:3000

### Producción:
```bash
npm start
```
- Inicia sin hot-reload
- Más rápido y estable

---

## 🔐 CONFIGURAR MERCADO LIBRE OAUTH

Este paso es OPCIONAL para desarrollo local, pero REQUERIDO para publicar en Mercado Libre.

### Paso 1: Crear aplicación en ML
1. Ve a https://developers.mercadolibre.com.do/
2. Inicia sesión o crea cuenta
3. Ve a **My Applications** → **Create Application**
4. Rellena:
   - **Name**: `ML Publisher`
   - **Redirect URI**: `http://localhost:3000/api/auth/callback`
5. Click **Create**

### Paso 2: Copiar credenciales
Verás:
- `Client ID: XXXXXXXXXXXXXXXXXXX`
- `Client Secret: XXXXXXXXXXXXXXXXXXXXX`

### Paso 3: Actualizar .env
```bash
nano .env
# O abre en tu editor favorito

# Busca estas líneas y pega tus credenciales:
ML_CLIENT_ID=tu_client_id_aqui
ML_CLIENT_SECRET=tu_client_secret_aqui
```

### Paso 4: Reiniciar servidor
```bash
npm run dev
# Presiona Ctrl+C y vuelve a ejecutar
```

---

## 🧪 VERIFICAR QUE TODO FUNCIONA

```bash
# 1. Terminal 1: iniciar servidor
npm run dev

# 2. Terminal 2: verificar salud
curl http://localhost:3000
# Debería redirigir: "Found. Redirecting to /login.html"

# 3. Navegador: abrir http://localhost:3000
# Debería ver: pantalla de login

# 4. Iniciar sesión
# Usuario: el que creaste con set-password.js
# Contraseña: la que configuraste

# 5. Ver dashboard
# Debería ver: "Una propiedad | Varias propiedades | Inventario"
```

---

## 🆘 TROUBLESHOOTING

### "Puerto 3000 ya está en uso"
```bash
# Opción 1: Cambiar puerto en .env
PORT=3001
npm run dev

# Opción 2: Matar proceso anterior
lsof -ti:3000 | xargs kill -9
npm run dev
```

### "SELLER_PHONE no configurado"
```bash
# Editar .env
SELLER_PHONE=tu_numero

# Reiniciar servidor
npm run dev
```

### "No puedo iniciar sesión"
```bash
# Verificar que el usuario existe
cat data/users.json

# Si no existe, crearlo
node scripts/set-password.js tu_usuario
```

### "ML_CLIENT_ID no configurado"
```bash
# Si solo quieres usar la app sin publicar a ML:
# Deja en blanco (no pasa nada)

# Si quieres publicar:
# 1. Crear app en developers.mercadolibre.com.do
# 2. Copiar credenciales a .env
# 3. Reiniciar servidor
```

### "Chrome no encuentra Mercado Libre"
```bash
# Playwright descargará Chromium automáticamente
# Si falla:
npx playwright install

# Luego reiniciar servidor
npm run dev
```

### "Error: EACCES: permission denied"
```bash
# Problema de permisos en data/
chmod -R 755 data/

# O reinstalar todo
rm -rf node_modules data/
npm install
npm run dev
```

---

## 📁 ESTRUCTURA DE ARCHIVOS

```
ml-publisher/
├── src/
│   └── backend/
│       ├── server.js              # Servidor Express
│       ├── auth.js                # Autenticación
│       ├── registry.js            # Registro de datos
│       ├── services/
│       │   ├── scraper.js        # Scraping de Plusval
│       │   └── mercado-libre.js  # API de Mercado Libre
│       └── browser/               # Automatización con Playwright
│
├── public/
│   ├── index.html                 # Interface principal
│   ├── login.html                 # Página de login
│   ├── ml-oauth.js                # Flujo OAuth
│   └── ...assets                  # Estilos y scripts
│
├── data/
│   ├── users.json                 # Base de datos de usuarios
│   ├── published.json             # Historial de publicaciones
│   ├── inventory.json             # Inventario local
│   └── legal-acceptance.json      # Aceptaciones legales
│
├── scripts/
│   ├── install.sh                 # Script de instalación
│   └── set-password.js            # Crear/editar usuario
│
├── .env.example                   # Plantilla de variables
├── .env                           # Variables configuradas (no commitear)
├── package.json                   # Dependencias
└── ...docs                        # Documentación
```

---

## 📚 DOCUMENTACIÓN ADICIONAL

- **README.md** - Descripción general
- **OAUTH_SETUP.md** - Detalles de Mercado Libre OAuth
- **VALIDACION_TRANSFERENCIA.md** - Transferir a otra Mac
- **ACCESIBILIDAD.md** - Auditoría de UX
- **AUDIT_UI.md** - Validación de interfaz

---

## 🔄 COMANDOS ÚTILES

```bash
# Desarrollo con hot-reload
npm run dev

# Producción
npm start

# Crear usuario
node scripts/set-password.js nombre_usuario

# Ver logs (en otra terminal)
tail -f /tmp/ml-publisher.log

# Instalar dependencias nuevamente
npm install

# Limpiar cache
npm cache clean --force

# Verificar salud
curl -s http://localhost:3000 && echo "✓ OK" || echo "✗ Error"
```

---

## 🎯 PRÓXIMOS PASOS

1. ✅ Instalar aplicación (hiciste esto)
2. 👤 Crear usuario
3. 🌐 Abrir http://localhost:3000
4. 🔗 Conectar Mercado Libre (opcional)
5. 📄 Pegar link de Plusval y publicar

---

## 💬 SOPORTE

Si encuentras problemas:

1. **Revisar logs**: `npm run dev` muestra errores en tiempo real
2. **Verificar .env**: asegurar que todas las variables están configuradas
3. **Reinstalar**: 
   ```bash
   rm -rf node_modules
   npm install
   npm run dev
   ```
4. **Consultar documentación**: Leer los .md en la raíz del proyecto

---

## 📝 NOTAS

- **NUNCA** commitees el archivo `.env` a git (contiene secrets)
- **Mantén actualizado** Node.js (22.13+)
- **Respaldos**: Guarda `data/published.json` regularmente
- **Sesión ML**: Se guarda en `ml-chrome-profile/` (local a cada máquina)

---

**¡Listo para empezar!** 🚀

Cualquier pregunta, revisa la documentación en la carpeta raíz.
