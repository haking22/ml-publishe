# 📦 PAQUETE DE INSTALACIÓN - ML Publisher

**Versión**: 1.0.0  
**Fecha**: 2026-10-07  
**Tamaño**: ~223 KB (comprimido)

---

## 📥 QUÉ CONTIENE ESTE PAQUETE

Este ZIP contiene **todo lo necesario** para instalar ML Publisher en cualquier Mac con Node.js.

```
ml-publisher/
├── 📘 QUICKSTART.md              ← LEE ESTO PRIMERO (5 min)
├── 📘 INSTALACION.md             ← Guía completa
├── 📘 README.md                  ← Qué es la app
├── 📘 OAUTH_SETUP.md             ← Mercado Libre en detalle
├── 📘 VALIDACION_TRANSFERENCIA.md ← Transferir a otra Mac
│
├── 🔧 scripts/
│   ├── install.sh               ← Script de instalación automática
│   └── set-password.js          ← Crear/editar usuario
│
├── 📁 src/                       ← Código fuente (backend)
├── 📁 public/                    ← Interfaz web (frontend)
├── 📁 data/                      ← Base de datos local
│
├── .env.example                  ← Plantilla de variables
├── package.json                  ← Dependencias
└── ... más documentación
```

---

## ✨ CARACTERÍSTICAS DEL PAQUETE

✅ **Código 100% portátil**
- Sin rutas hardcodeadas
- Funciona en cualquier Mac
- Fácil de transferir a otro dispositivo

✅ **Instalación automatizada**
- Script `install.sh` configura todo
- Crea `.env` interactivamente
- Genera `SESSION_SECRET` seguro
- Verifica que funciona

✅ **Documentación completa**
- QUICKSTART (5 minutos)
- INSTALACION (guía detallada)
- Troubleshooting integrado
- Ejemplos de cada paso

✅ **Datos incluidos**
- Usuarios de prueba configurados
- Historial de publicaciones (opcional)
- Inventario de ejemplo

---

## 🚀 EMPEZAR AHORA

### Paso 1: Descomprimir
```bash
unzip ml-publisher-complete.zip
cd ml-publisher
```

### Paso 2: Instalar (automático)
```bash
bash scripts/install.sh
```

### Paso 3: Crear usuario
```bash
node scripts/set-password.js tu_nombre
```

### Paso 4: Iniciar
```bash
npm run dev
```

### Paso 5: Abrir navegador
```
http://localhost:3000
```

**Total: ~5 minutos** ⏱️

---

## 📋 REQUISITOS

- **Node.js 22.13+** - https://nodejs.org/
- **npm 10+** (incluido con Node.js)
- **Internet** (para Mercado Libre)
- **Macintosh o Linux** (Windows necesita WSL)

Verificar:
```bash
node --version
npm --version
```

---

## 📁 ARCHIVOS IMPORTANTES

| Archivo | Propósito | Editar? |
|---------|-----------|---------|
| `QUICKSTART.md` | Inicio rápido (5 min) | ✅ Leer |
| `INSTALACION.md` | Guía completa | ✅ Leer |
| `scripts/install.sh` | Instalación automática | ✅ Ejecutar |
| `.env.example` | Plantilla de variables | ✅ Copiar a `.env` |
| `.env` | Variables configuradas | ✅ Editar después |
| `package.json` | Dependencias | ❌ No tocar |
| `data/users.json` | Base de usuarios | ⚠️ Solo después de instalar |

---

## 🔐 NOTAS DE SEGURIDAD

⚠️ **IMPORTANTE**:

1. **El archivo `.env`** contiene variables sensibles
   - **NUNCA** lo subas a GitHub
   - **NUNCA** lo compartas por email
   - Es específico de cada Mac

2. **Las contraseñas** se guardan hasheadas
   - Nadie puede leerlas (incluido tú)
   - Para recuperar: recrear con `set-password.js`

3. **SESSION_SECRET** se genera automáticamente
   - Cada Mac tiene uno diferente
   - Protege las cookies de sesión

4. **ML_CLIENT_ID/SECRET** (opcional)
   - Solo si quieres publicar a Mercado Libre
   - Obtén en https://developers.mercadolibre.com.do/

---

## 🆘 PROBLEMAS COMUNES

### "Command not found: node"
→ Instala Node.js: https://nodejs.org/

### "Puerto 3000 en uso"
→ Usa otro puerto: `PORT=3001 npm run dev`

### "Can't instalar dependencias"
→ Asegúrate de estar en el directorio correcto
```bash
pwd  # Debe terminar en /ml-publisher
ls package.json  # Debe existir
```

### "No puedo iniciar sesión"
→ Crea usuario nuevo:
```bash
node scripts/set-password.js tu_nombre
```

---

## 📚 DOCUMENTACIÓN DENTRO DEL PAQUETE

Después de descomprimir, abre:

1. **QUICKSTART.md** - (5 minutos)
   - Instalación rápida
   - Para impacientes

2. **INSTALACION.md** - (completo)
   - Pasos detallados
   - Troubleshooting
   - Todos los comandos

3. **README.md** - (visión general)
   - Qué es ML Publisher
   - Características
   - Limitaciones

4. **OAUTH_SETUP.md** - (si usas Mercado Libre)
   - Cómo obtener credenciales
   - Configuración paso a paso
   - Troubleshooting OAuth

5. **VALIDACION_TRANSFERENCIA.md** - (para otra Mac)
   - Cómo copiar a otra máquina
   - Qué llevar, qué actualizar
   - Checklist de transferencia

---

## 🎯 PRÓXIMAS ACCIONES

**Después de instalar:**

1. ✅ Descomprimir este ZIP
2. ✅ Ejecutar `bash scripts/install.sh`
3. ✅ Crear usuario con `set-password.js`
4. ✅ Abrir http://localhost:3000
5. 🔗 (Opcional) Conectar Mercado Libre
6. 📄 Pegar link de Plusval
7. 🚀 Publicar propiedad

---

## 💬 SOPORTE

Si encuentras problemas:

1. **Lee QUICKSTART.md** (está en el paquete)
2. **Lee INSTALACION.md** (tiene troubleshooting)
3. **Verifica requisitos**:
   ```bash
   node --version  # 22.13 o superior
   npm --version   # 10 o superior
   ```

---

## 🎁 BONUSES INCLUIDOS

✅ Scripts de instalación y usuarios
✅ 4 usuarios de prueba
✅ Historial de publicaciones
✅ Documentación en español
✅ Código 100% comentado
✅ Soporte para hot-reload (npm run dev)

---

## 📝 CHANGELOG

**v1.0.0** (2026-10-07)
- ✅ Instalación automática con script
- ✅ Documentación completamente revisada
- ✅ Soporte para Node.js 22.13+
- ✅ Variables de entorno limpias
- ✅ Paquete portátil a cualquier Mac

---

## ⚡ QUICK REFERENCE

```bash
# Descomprimir
unzip ml-publisher-complete.zip
cd ml-publisher

# Instalar
bash scripts/install.sh

# Crear usuario
node scripts/set-password.js luis22

# Iniciar
npm run dev

# Abrir
# http://localhost:3000
```

---

**¡Listo!** El paquete está optimizado para máxima facilidad de instalación.

Cualquier pregunta: **lee el archivo QUICKSTART.md primero** (está en el directorio raíz).

