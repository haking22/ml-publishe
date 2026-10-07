#!/bin/bash

# Script para crear un DMG (instalador Mac) de ML Publisher

set -e

echo "🍎 Creando DMG de ML Publisher..."
echo "=================================="
echo ""

# Variables
APP_NAME="ML Publisher"
DMG_NAME="ML-Publisher-v1.0.0"
VOLUME_NAME="ML Publisher Installer"
DMG_FILE="${DMG_NAME}.dmg"
TEMP_DIR="/tmp/ml-publisher-dmg-temp"
BUILD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Limpiar directorios anteriores
rm -rf "$TEMP_DIR"
mkdir -p "$TEMP_DIR/$APP_NAME"

echo "📁 Copiando archivos..."

# Copiar archivos principales (excluyendo node_modules y .git)
rsync -av \
    --exclude='node_modules' \
    --exclude='.git' \
    --exclude='.vercel' \
    --exclude='ml-chrome-profile' \
    --exclude='*.dmg' \
    --exclude='.DS_Store' \
    "$BUILD_DIR/" "$TEMP_DIR/$APP_NAME/"

echo "📝 Creando archivo README..."

# Crear README para el DMG
cat > "$TEMP_DIR/README.md" << 'EOF'
# 🚀 ML Publisher para macOS

¡Bienvenido a ML Publisher!

## Instalación Rápida

1. **Copia** la carpeta "ML Publisher" a tu carpeta Applications
2. **Abre Terminal** y ejecuta:
   ```
   cd ~/Applications/ML\ Publisher
   npm install
   npm start
   ```

## Requisitos

- macOS 10.15 o superior
- Node.js 22+ (descarga desde https://nodejs.org/)
- Google Chrome o Chromium

## Primeros Pasos

Después de ejecutar `npm start`:

1. Abre http://localhost:3000 en tu navegador
2. Inicia sesión con tu usuario de Mercado Libre
3. ¡Comienza a publicar propiedades!

## Documentación Completa

Lee el archivo `INSTALADOR.md` dentro de la carpeta para:
- Guía de instalación completa
- Solución de problemas
- Todas las funcionalidades

## Soporte

- 📧 Email: luis.mrodriguez06@gmail.com
- 📖 Documentación: Abre INSTALADOR.md

---

**Versión:** 1.0.0
EOF

echo "🎨 Creando alias para aplicación..."

# Crear un script launcher
cat > "$TEMP_DIR/$APP_NAME/start.command" << 'EOF'
#!/bin/bash
cd "$(dirname "$0")"
npm start
EOF

chmod +x "$TEMP_DIR/$APP_NAME/start.command"

echo ""
echo "💿 Creando imagen DMG..."

# Crear DMG vacío
hdiutil create -volname "$VOLUME_NAME" \
               -srcfolder "$TEMP_DIR" \
               -ov -format UDZO \
               -imagekey zlib-level=9 \
               "$BUILD_DIR/$DMG_FILE"

# Limpiar temporales
rm -rf "$TEMP_DIR"

echo ""
echo "✅ ¡DMG creado exitosamente!"
echo ""
echo "📦 Archivo: $BUILD_DIR/$DMG_FILE"
echo "📊 Tamaño: $(ls -lh "$BUILD_DIR/$DMG_FILE" | awk '{print $5}')"
echo ""
echo "📤 Para compartir:"
echo "   1. Sube el archivo a tu servidor o GitHub"
echo "   2. Comparte el link de descarga"
echo "   3. Los usuarios abrirán el DMG y copiarán la carpeta"
echo ""
echo "💡 Próximos pasos:"
echo "   - Copia el DMG a Google Drive o GitHub Releases"
echo "   - Actualiza el link de descarga en INSTALADOR.md"
