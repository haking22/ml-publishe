# ✅ VALIDACIÓN DE TRANSFERENCIA A OTRA MAC

**Fecha**: 2026-10-07  
**Status**: ✅ LISTO PARA TRANSFERIR  
**Verificado por**: Claude Code

---

## 📋 Checklist de Validación

### ✅ Estructura del Proyecto
- [x] `package.json` con dependencias limpias (v1.0.0)
- [x] Node.js 22.13+ requerido (especificado en engines)
- [x] Dependencias modernas: express 5.2.1, playwright 1.63.0, cheerio 1.2.0
- [x] No hay rutas hardcodeadas específicas de máquina
- [x] `.env.example` con todas las variables necesarias

### ✅ Servidor Backend
- [x] Server inicia correctamente en puerto 3000
- [x] Express app responde (redirecciona a `/login.html`)
- [x] OAuth 2.0 endpoints configurados
- [x] Autenticación con session cookies funcional
- [x] Sin hardcoding de rutas de usuario

### ✅ Datos Locales
- [x] `data/users.json` - usuarios con contraseñas hasheadas (secure)
- [x] `data/published.json` - historial de publicaciones
- [x] `data/inventory.json` - inventario local
- [x] `data/legal-acceptance.json` - aceptación de términos
- [x] Todos los datos son portables (JSON)

### ✅ Configuración de Entorno
- [x] `.env.example` completo y correcto
- [x] `.env` actual contiene valores seguros (phone y SESSION_SECRET)
- [x] ML_CLIENT_ID/SECRET requieren nuevo setup en otra Mac
- [x] SELLER_PHONE es portátil (solo número)

### ✅ Browser Profile
- [x] Chrome profile `ml-chrome-profile/` separado por proyecto
- [x] No vinculado a rutas específicas del usuario
- [x] Se recrea automáticamente si no existe

### ✅ Documentación
- [x] README.md claro con pasos de arranque
- [x] OAUTH_SETUP.md con instrucciones completas
- [x] Scripts de setup disponibles

---

## 🚀 PASOS PARA TRANSFERIR A OTRA MAC

### 1. **En esta Mac (antes de transferir)**

```bash
# Backup de datos críticos (opcional)
cp -r data/ ~/backup_ml_data_$(date +%Y%m%d)

# Asegúrate que todo está limpio
rm -rf node_modules ml-chrome-profile/
```

### 2. **Transferir el código**

Opción A: **Git (recomendado)**
```bash
# En esta Mac
git init
git add .
git commit -m "Initial commit"
# Subir a GitHub, GitLab, etc.

# En la otra Mac
git clone <repo-url> ml-publisher
```

Opción B: **Archivo ZIP**
```bash
zip -r ml-publisher.zip . -x "node_modules/*" "ml-chrome-profile/*" ".vercel/*"
# Transferir zip a la otra Mac y descomprimir
```

Opción C: **rsync**
```bash
rsync -avz --exclude='node_modules' --exclude='ml-chrome-profile' \
  /Users/luismanuelrodriguez/Projects/ml-publisher/ \
  user@other-mac:/path/to/ml-publisher/
```

### 3. **En la nueva Mac**

```bash
cd ml-publisher

# Instalar dependencias
npm install

# Crear archivo .env
cp .env.example .env

# Editar .env con valores de la nueva Mac
nano .env
# Actualizar:
# - SELLER_PHONE: tu número
# - ML_CLIENT_ID: desde developers.mercadolibre.com.do
# - ML_CLIENT_SECRET: desde developers.mercadolibre.com.do
# - SESSION_SECRET: puedes usar el mismo o generar uno nuevo

# Generar nuevo SESSION_SECRET (si prefieres):
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Verificar que funciona
npm run dev
# Abre http://localhost:3000

# O en producción:
npm start
```

---

## 🔐 VARIABLES DE ENTORNO CRÍTICAS

| Variable | Origen | Portable | Notas |
|----------|--------|----------|-------|
| `PORT` | Config | ✅ Sí | Default 3000 |
| `SELLER_PHONE` | Tu número | ✅ Sí | Actualiza en nueva Mac |
| `ML_CLIENT_ID` | OAuth app | ❌ No | Crea app nueva en ML |
| `ML_CLIENT_SECRET` | OAuth app | ❌ No | Crea app nueva en ML |
| `ML_REDIRECT_URI` | Config | ✅ Sí | `http://localhost:3000/api/auth/callback` |
| `SESSION_SECRET` | Generado | ✅ Sí | O genera uno nuevo |

### Cómo obtener ML_CLIENT_ID y ML_CLIENT_SECRET:

1. Ve a https://developers.mercadolibre.com.do/
2. Inicia sesión o crea cuenta
3. Crea una aplicación con nombre "ML Publisher"
4. Redirect URI: `http://localhost:3000/api/auth/callback`
5. Copia las credenciales y actualiza `.env`

---

## 📊 CONTENIDO DEL PROYECTO

```
ml-publisher/
├── src/
│   ├── backend/
│   │   ├── server.js          ✅ Portable
│   │   ├── auth.js            ✅ Portable
│   │   ├── registry.js        ✅ Portable
│   │   ├── services/
│   │   │   ├── scraper.js    ✅ Portable
│   │   │   └── mercado-libre.js ✅ Portable
│   │   └── browser/           ✅ Portable
│   └── ...
├── public/
│   ├── index.html             ✅ Portable
│   ├── ml-oauth.js            ✅ Portable
│   └── ...
├── data/
│   ├── users.json             ✅ Portable (llevar o recrear)
│   ├── published.json         ✅ Portable
│   ├── inventory.json         ✅ Portable
│   └── legal-acceptance.json  ✅ Portable
├── package.json               ✅ Portable
├── .env                       ⚠️ Actualizar en nueva Mac
├── .env.example               ✅ Portable
└── ...docs                    ✅ Portable
```

---

## ✨ DATOS QUE LLEVAR OPCIONALMENTE

```bash
# Si quieres mantener tus usuarios, historial y preferencias:
cp -r data/ /path/on/new-mac/ml-publisher/

# Si prefieres empezar limpio:
# Solo necesita el servidor, se crea todo automáticamente
```

---

## 🧪 VERIFICACIÓN EN NUEVA MAC

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar .env
# (editar con tus valores)

# 3. Iniciar servidor
npm run dev

# 4. Abrir en navegador
open http://localhost:3000

# 5. Verificar que redirecciona a login
# Esperas: redirige a /login.html ✅

# 6. Usar credenciales existentes O crear nueva
# Si llevaste data/users.json: user: luis22, pass: (que hayas configurado)
# Si empezaste limpio: crea nuevo usuario con scripts/set-password.js

# 7. Conectar Mercado Libre
# Click en "Conectar Mercado Libre" → OAuth flow
```

---

## 🛠️ TROUBLESHOOTING

### "Puerto 3000 en uso"
```bash
# Cambiar puerto en .env
PORT=3001

# O matar proceso anterior
lsof -ti:3000 | xargs kill -9
```

### "ML_CLIENT_ID no configurado"
```bash
# Editar .env y añadir:
ML_CLIENT_ID=tu_id_aqui
ML_CLIENT_SECRET=tu_secret_aqui
```

### "Chrome profile corrupto"
```bash
# Elimina y se recrea automáticamente
rm -rf ml-chrome-profile/
npm run dev
```

### "Contraseña olvidada"
```bash
# Recrear contraseña
node scripts/set-password.js luis22
```

---

## 📝 RESUMEN

✅ **La aplicación está lista para transferir a otra Mac**

**Tiempo estimado de setup**: ~5 minutos  
**Dependencias externas**: Node.js 22.13+, Chrome (para Mercado Libre)  
**Datos críticos**: `.env` (variables de entorno)

**Próximos pasos en nueva Mac**:
1. Clonar/copiar código
2. `npm install`
3. Copiar `.env` (o editar `.env.example`)
4. Actualizar ML_CLIENT_ID/SECRET
5. `npm run dev`

---

**¿Preguntas?** Consulta:
- README.md - Arranque básico
- OAUTH_SETUP.md - Configuración de Mercado Libre
- ACCESIBILIDAD.md - Auditoría de UX
- AUDIT_UI.md - Validación de interfaz
