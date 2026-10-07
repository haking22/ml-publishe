# 📦 Guía de Distribución - ML Publisher para macOS

Instrucciones para crear y distribuir paquetes de instalación de ML Publisher.

---

## 🎯 Opción 1: Crear DMG (Recomendado para macOS)

El DMG es el formato estándar para apps en macOS. Los usuarios lo abren y copian la carpeta a Applications.

### Crear el DMG

```bash
cd ~/Projects/ml-publisher
bash create-dmg.sh
```

Esto genera: `ML-Publisher-v1.0.0.dmg`

### Qué contiene el DMG

```
ML Publisher Installer/
├── ML Publisher/
│   ├── src/
│   ├── public/
│   ├── package.json
│   ├── install.sh
│   ├── start.command
│   ├── INSTALADOR.md
│   └── [otros archivos]
└── README.md
```

### Distribuir el DMG

```bash
# 1. Sube a GitHub Releases
gh release create v1.0.0 ./ML-Publisher-v1.0.0.dmg --title "ML Publisher v1.0.0"

# 2. O sube a Google Drive
# 3. O sube a un servidor web
```

---

## 🎯 Opción 2: Instalador Shell Script

Para usuarios que prefieren instalación automática por terminal.

### Usar el instalador automático

```bash
# El usuario ejecuta esto en Terminal:
bash ~/Downloads/install.sh
```

El script automáticamente:
- ✅ Verifica Node.js
- ✅ Crea directorio ~/ML-Publisher
- ✅ Descarga archivos del repositorio
- ✅ Instala dependencias
- ✅ Configura variables de entorno

### Distribuir el script

```bash
# Sube install.sh a GitHub
git add install.sh
git commit -m "Add installation script for macOS"
git push

# Los usuarios lo descargan con:
curl -L -o ~/Downloads/install.sh https://raw.githubusercontent.com/tu-repo/ml-publisher/main/install.sh
bash ~/Downloads/install.sh
```

---

## 🎯 Opción 3: ZIP con instrucciones

Empaqueta todo en un ZIP simple.

### Crear ZIP

```bash
cd ~/Projects
zip -r ML-Publisher-v1.0.0.zip \
    ml-publisher/ \
    -x "ml-publisher/node_modules/*" \
    -x "ml-publisher/.git/*" \
    -x "ml-publisher/.vercel/*" \
    -x "ml-publisher/ml-chrome-profile/*" \
    -x "ml-publisher/*.dmg"
```

### Distribuir ZIP

Sube a:
- GitHub Releases
- Google Drive
- Dropbox
- Tu sitio web

---

## 📋 Distribución - Pasos Completos

### 1. Preparar el proyecto

```bash
cd ~/Projects/ml-publisher

# Actualizar versión en package.json
# Crear entrada en CHANGELOG.md si existe
# Revisar que INSTALADOR.md esté actualizado
```

### 2. Crear los paquetes

```bash
# Opción A: DMG (Recomendado)
bash create-dmg.sh

# Opción B: Script instalador (Ya existe)
# Solo necesita estar en el repo

# Opción C: ZIP
cd ~/Projects
zip -r ML-Publisher-v1.0.0.zip ml-publisher/ \
    -x "ml-publisher/node_modules/*" -x "ml-publisher/.git/*"
```

### 3. Subir a GitHub Releases

```bash
# Crear release y subir archivos
gh release create v1.0.0 \
    ./ML-Publisher-v1.0.0.dmg \
    --title "ML Publisher v1.0.0 para macOS" \
    --notes "
    ## 🎉 Nuevas características
    - Diseño mejorado
    - PWA completa
    - Batch publishing
    
    ## 📥 Instalación
    1. Descarga el DMG
    2. Abre y copia la carpeta a Applications
    3. Lee INSTALADOR.md para más detalles
    "
```

### 4. Documentar en GitHub

Actualiza el `README.md` con:

```markdown
## 📥 Descargar

### macOS
- [Descargar DMG v1.0.0](https://github.com/tu-repo/ml-publisher/releases/download/v1.0.0/ML-Publisher-v1.0.0.dmg)
- O instala con script: `bash install.sh`

### Instrucciones
- [Guía completa de instalación](./INSTALADOR.md)
```

---

## 🔄 Actualizar Versión

### Cambiar versión

```bash
# En package.json
{
  "version": "1.1.0"
}

# En create-dmg.sh
DMG_NAME="ML-Publisher-v1.1.0"

# En start.command
# Actualizar info si es necesario
```

### Crear nueva release

```bash
git add -A
git commit -m "Bump version to 1.1.0"
git tag v1.1.0
git push origin main --tags

# Crear release
bash create-dmg.sh
gh release create v1.1.0 ./ML-Publisher-v1.1.0.dmg
```

---

## 📊 Comparativa de Métodos

| Aspecto | DMG | Script | ZIP |
|---------|-----|--------|-----|
| **Facilidad** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐ |
| **Profesional** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐⭐ |
| **Tamaño** | 150-200MB | N/A | 200-300MB |
| **Experiencia** | Nativa Mac | Terminal | Manual |
| **Ideal para** | Usuarios finales | Developers | Técnicos |

**Recomendación:** Usa DMG para máximo profesionalismo y facilidad para usuarios.

---

## 🐛 Troubleshooting - Crear DMG

### "hdiutil no encontrado"
```bash
# hdiutil es nativo de macOS, verifica que usas Mac
uname -s  # Debería devolver "Darwin"
```

### "rsync no encontrado"
```bash
# Instala rsync
brew install rsync
```

### DMG muy grande
```bash
# Asegúrate que estás excluyendo node_modules en create-dmg.sh
# Verifica:
du -sh "$TEMP_DIR/$APP_NAME/node_modules"
```

### Firma digital (Opcional pero recomendado)

```bash
# Para que users no vean advertencia de "app no identificada":
codesign -s - "$DMG_FILE"

# O para distribución profesional, necesitas certificado de Apple Developer
```

---

## 📱 Distribución Alternativa

### Para distribuir actualización automática

Crea un archivo `version.json` en tu servidor:

```json
{
  "version": "1.0.0",
  "downloadUrl": "https://github.com/tu-repo/ml-publisher/releases/download/v1.0.0/ML-Publisher-v1.0.0.dmg",
  "releaseNotes": "Mejoras de diseño y seguridad"
}
```

Luego la app puede checkear automáticamente:

```javascript
fetch('https://tu-servidor/version.json')
  .then(r => r.json())
  .then(data => {
    if (data.version > currentVersion) {
      // Notificar al usuario para actualizar
    }
  })
```

---

## ✅ Checklist de Distribución

Antes de cada release:

- [ ] Actualizar versión en `package.json`
- [ ] Actualizar `INSTALADOR.md` si hay cambios
- [ ] Actualizar `README.md` con nueva versión
- [ ] Crear DMG: `bash create-dmg.sh`
- [ ] Probar DMG en otra Mac si es posible
- [ ] Crear GitHub Release con la versión
- [ ] Subir DMG a Release
- [ ] Escribir release notes
- [ ] Actualizar links en documentación
- [ ] Anunciar en redes si corresponde

---

**Versión:** 1.0.0  
**Última actualización:** Octubre 2024
