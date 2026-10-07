# 📦 Instalador de ML Publisher para macOS

Guía de instalación de ML Publisher en tu computadora Mac.

## Requisitos Previos

- **macOS 10.15+** (Catalina o superior)
- **Node.js 22.x** o superior
- **Git** (opcional, pero recomendado)
- **Google Chrome** o **Chromium** instalado

### Verificar requisitos

```bash
# Verificar Node.js
node -v

# Verificar Chrome
which "Google Chrome" || which chromium
```

Si no tienes Node.js instalado, descárgalo desde: https://nodejs.org/

## Método 1: Instalador Automático (Recomendado)

### Paso 1: Descargar el instalador

```bash
# Descarga el instalador
curl -L -o ~/Downloads/ml-publisher-installer.zip https://github.com/tu-repo/ml-publisher/releases/download/v1.0.0/ml-publisher-installer.zip

# Descomprime
unzip ~/Downloads/ml-publisher-installer.zip -d ~/Downloads/
```

### Paso 2: Ejecutar instalador

```bash
# Abre Terminal y ejecuta:
bash ~/Downloads/ml-publisher/install.sh
```

El instalador hará:
- ✅ Verificar Node.js
- ✅ Crear directorio en `~/ML-Publisher`
- ✅ Descargar archivos
- ✅ Instalar dependencias
- ✅ Configurar variables de entorno

## Método 2: Instalación Manual

### Paso 1: Clonar el repositorio

```bash
# Abre Terminal y ejecuta:
cd ~
git clone https://github.com/tu-repo/ml-publisher.git
cd ml-publisher
```

### Paso 2: Instalar dependencias

```bash
npm install
```

### Paso 3: Configurar variables de entorno

```bash
# Copiar archivo de configuración
cp .env.example .env

# Editar con tu editor preferido
nano .env
```

**Variables necesarias:**
```
ML_PASSWORD=tu_contraseña_mercado_libre
ML_USERNAME=tu_usuario_mercado_libre
CHROME_PATH=/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome
PORT=3000
```

### Paso 4: Iniciar la aplicación

```bash
npm start
```

Abrirá automáticamente: http://localhost:3000

---

## Primer Uso

### 1️⃣ Login

- Usuario: Tu usuario de Mercado Libre
- Contraseña: Tu contraseña

### 2️⃣ Agregar información de contacto

- Teléfono (opcional)
- WhatsApp (opcional)

### 3️⃣ Usar la aplicación

**Pestaña "Una propiedad":**
1. Pega el link de Plusval.com.do
2. Verifica la ficha automática
3. Click en "Publicar"

**Pestaña "Varias propiedades":**
1. Copia links desde portapapeles
2. O pega manualmente (uno por línea)
3. Click en "Publicar X propiedades"

**Pestaña "Inventario":**
- Ve el historial de todas tus publicaciones

---

## Solución de Problemas

### "Node.js no está instalado"

```bash
# Instala Node.js desde https://nodejs.org/
# O usando Homebrew:
brew install node
```

### "Chrome no encontrado"

```bash
# Verifica rutas válidas:
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome
/Applications/Chromium.app/Contents/MacOS/Chromium
```

### "Puerto 3000 en uso"

```bash
# Encuentra qué está usando el puerto
lsof -i :3000

# Cambia el puerto en .env
PORT=3001
```

### "Error de conexión a Mercado Libre"

1. Verifica tu usuario y contraseña en `.env`
2. Confirma que Chrome está instalado
3. Intenta con Chrome en lugar de Chromium

### "npm install falla"

```bash
# Limpia la caché
npm cache clean --force

# Intenta de nuevo
rm -rf node_modules package-lock.json
npm install
```

---

## Funcionalidades

### ✨ Features Principales

- 🌐 **Interfaz Web Moderna**: Diseño responsive para desktop y móvil
- 📱 **PWA (Progressive Web App)**: Instala en tu pantalla de inicio
- 📋 **Publicación Simple**: Pega el link y publica automáticamente
- 📊 **Batch Publishing**: Publica múltiples propiedades a la vez
- 📤 **Compartir**: Comparte propiedades por WhatsApp, SMS, email
- 📱 **Aplicación Móvil**: Funciona perfectamente en iPhone y Android
- 🔐 **Seguro**: Encriptación de contraseñas con scrypt
- ⚡ **Rápido**: Caché offline con Service Worker

---

## Actualizar ML Publisher

```bash
cd ~/ml-publisher

# Si usaste git:
git pull

# Reinstala dependencias si hay cambios
npm install

# Reinicia
npm start
```

---

## Desinstalar

```bash
# Elimina la carpeta
rm -rf ~/ML-Publisher

# O si clonaste en otro lugar:
rm -rf ~/path/al/directorio
```

---

## Soporte

- 📧 Email: luis.mrodriguez06@gmail.com
- 🐛 Reporta bugs: https://github.com/tu-repo/ml-publisher/issues
- 📚 Documentación: https://github.com/tu-repo/ml-publisher

---

## Licencia

MIT - Usa libremente en tu negocio

**Versión:** 1.0.0  
**Última actualización:** Octubre 2024
