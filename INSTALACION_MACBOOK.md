# 🍎 Instalar en MacBook (Forma Normal)

**Método más fácil:** doble-click en un archivo.

---

## 3 PASOS SIMPLES

### 1️⃣ Recibe el ZIP vía AirDrop

- La otra Mac envía `ml-publisher-complete.zip`
- Aceptas → se descarga en `~/Downloads`

### 2️⃣ Descomprime

Abre **Finder** → **Downloads** → haz doble-click en `ml-publisher-complete.zip`

Se crea la carpeta `ml-publisher`

### 3️⃣ Ejecuta el instalador

En **Finder**, navega a la carpeta `ml-publisher` y **haz doble-click** en:

```
Install.command
```

Se abre Terminal automáticamente y el instalador hace todo por ti:

✅ Verifica Node.js  
✅ Instala dependencias  
✅ Configura variables  
✅ Te pide tu número  
✅ Crea tu usuario  
✅ Verifica que funcione  

---

## 🎯 Después de instalar

### Opción A: Desde Terminal (recomendado)

```bash
# Abre Terminal
cd ~/Downloads/ml-publisher

# Inicia el servidor
npm run dev
```

Verás: `Server running on port 3000`

Abre navegador: **http://localhost:3000**

### Opción B: Crear acceso directo (más fácil)

Después de instalar, puedes crear un archivo para iniciar fácilmente:

```bash
# En la carpeta ml-publisher, crea Start.command
nano Start.command
```

Pega esto:

```bash
#!/bin/bash
cd "$(dirname "$0")"
npm run dev
```

Guarda (Ctrl+X → Y → Enter)

Hazlo ejecutable:

```bash
chmod +x Start.command
```

Ahora puedes doble-click en `Start.command` para iniciar siempre.

---

## ⚠️ Si Node.js no está instalado

El instalador te lo dirá. Necesitas:

1. Abre **Safari** → https://nodejs.org/
2. Descarga **LTS** (versión recomendada)
3. Abre el archivo `.pkg` descargado
4. Sigue el instalador
5. Vuelve a ejecutar `Install.command`

---

## 📱 Configuración de Mercado Libre (opcional)

El instalador sólo te pide:
- ✅ Número de teléfono
- ✅ Usuario y contraseña

Para **publicar en Mercado Libre**, después necesitas:

1. Ve a: https://developers.mercadolibre.com.do/
2. Crea una app
3. Copia `Client ID` y `Client Secret`
4. En la app, haz click: "🔗 Conectar Mercado Libre"
5. O edita `.env` manualmente (ver `OAUTH_SETUP.md`)

---

## 🔧 Problemas comunes

### "Puerto 3000 en uso"

En Terminal:

```bash
PORT=3001 npm run dev
```

Luego abre: **http://localhost:3001**

### "No puedo iniciar sesión"

Crea el usuario de nuevo:

```bash
cd ~/Downloads/ml-publisher
node scripts/set-password.js tu_usuario
```

### "Command not found: npm"

Node.js no está bien instalado. Reinicia Terminal:

```bash
# Cierra Terminal completamente (Cmd+Q)
# Abrela de nuevo
node --version
```

Si sigue sin funcionar, reinstala desde: https://nodejs.org/

---

## 📚 Ver más

- **QUICKSTART.md** - Inicio rápido (5 minutos)
- **INSTALACION.md** - Guía técnica detallada
- **OAUTH_SETUP.md** - Mercado Libre en detalle
- **README.md** - Qué es la app

---

**¿Necesitas ayuda?** Lee la documentación incluida en la carpeta.
