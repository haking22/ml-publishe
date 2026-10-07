#!/bin/bash

# ML Publisher - Instalador para macOS
# Este script instala ML Publisher en tu Mac

set -e

echo "🚀 ML Publisher - Instalador para macOS"
echo "========================================"
echo ""

# Verificar si Node.js está instalado
if ! command -v node &> /dev/null; then
    echo "❌ Node.js no está instalado"
    echo "Descarga Node.js desde: https://nodejs.org/"
    exit 1
fi

NODE_VERSION=$(node -v)
echo "✅ Node.js $NODE_VERSION detectado"

# Crear directorio si es necesario
INSTALL_DIR="${HOME}/ML-Publisher"

if [ -d "$INSTALL_DIR" ]; then
    echo "⚠️  El directorio $INSTALL_DIR ya existe"
    read -p "¿Deseas reemplazarlo? (s/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Ss]$ ]]; then
        rm -rf "$INSTALL_DIR"
    else
        echo "Instalación cancelada"
        exit 1
    fi
fi

echo ""
echo "📁 Creando directorio de instalación: $INSTALL_DIR"
mkdir -p "$INSTALL_DIR"

echo "📥 Descargando ML Publisher..."
cd "$INSTALL_DIR"

# Clonar desde el repositorio o copiar archivos
if command -v git &> /dev/null; then
    git clone https://github.com/tu-repo/ml-publisher.git . 2>/dev/null || {
        echo "⚠️  No se pudo clonar el repositorio"
        echo "Por favor, copia los archivos manualmente a $INSTALL_DIR"
        exit 1
    }
else
    echo "⚠️  Git no está instalado"
    echo "Por favor, descarga los archivos desde: https://github.com/tu-repo/ml-publisher"
    exit 1
fi

echo "📦 Instalando dependencias..."
npm install

echo ""
echo "🔐 Configurando variables de entorno..."

# Crear .env si no existe
if [ ! -f "$INSTALL_DIR/.env" ]; then
    cat > "$INSTALL_DIR/.env" << EOF
ML_PASSWORD=tu_contraseña_aqui
ML_USERNAME=tu_usuario_aqui
CHROME_PATH=$(which chromium-browser || which google-chrome || echo "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
PORT=3000
EOF
    echo "⚠️  Archivo .env creado"
    echo "📝 Por favor, edita: $INSTALL_DIR/.env"
    echo "   Con tu usuario y contraseña de Mercado Libre"
else
    echo "✅ Archivo .env ya existe"
fi

echo ""
echo "✅ ¡Instalación completada!"
echo ""
echo "Para iniciar la aplicación:"
echo "  1. Abre Terminal"
echo "  2. Escribe: cd $INSTALL_DIR"
echo "  3. Ejecuta: npm start"
echo ""
echo "La aplicación se abrirá en: http://localhost:3000"
echo ""
echo "📖 Documentación: $INSTALL_DIR/README.md"
