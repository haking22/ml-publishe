#!/bin/bash

# ML Publisher - Instalador para macOS
# Simplemente haz doble-click para instalar

set -e

# Colores
BLUE='\033[0;34m'
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Obtener directorio del script
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

clear

echo -e "${BLUE}"
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║                                                                ║"
echo "║            🏠 ML PUBLISHER - INSTALADOR MACBOOK 🏠             ║"
echo "║                                                                ║"
echo "║         Publica propiedades en Mercado Libre automáticamente   ║"
echo "║                                                                ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo -e "${NC}"

# PASO 1: Verificar Node.js
echo -e "\n${YELLOW}⏳ Verificando Node.js...${NC}"
if ! command -v node &> /dev/null; then
    echo -e "${RED}❌ Node.js no está instalado${NC}"
    echo -e "\n${YELLOW}Abre Safari y ve a: https://nodejs.org/${NC}"
    echo -e "${YELLOW}Descarga la versión LTS (22.13 o superior)${NC}"
    echo -e "${YELLOW}Instala y vuelve aquí cuando termines${NC}"
    echo -e "\n${GREEN}Presiona ENTER cuando hayas instalado Node.js${NC}"
    read -r

    if ! command -v node &> /dev/null; then
        echo -e "${RED}Node.js sigue sin estar instalado. Abortando.${NC}"
        exit 1
    fi
fi

NODE_VERSION=$(node -v)
echo -e "${GREEN}✓ Node.js ${NODE_VERSION} detectado${NC}"

# PASO 2: Instalar dependencias
echo -e "\n${YELLOW}⏳ Instalando dependencias (esto toma 1-2 minutos)...${NC}"
cd "$SCRIPT_DIR"
npm install --silent
echo -e "${GREEN}✓ Dependencias instaladas${NC}"

# PASO 3: Crear archivo .env
echo -e "\n${YELLOW}⏳ Configurando variables...${NC}"

if [ -f .env ]; then
    echo -e "${GREEN}✓ .env ya existe${NC}"
else
    cp .env.example .env

    # Generar SESSION_SECRET seguro
    SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    sed -i '' "s/SESSION_SECRET=.*/SESSION_SECRET=$SESSION_SECRET/" .env

    echo -e "${GREEN}✓ .env creado${NC}"
fi

# PASO 4: Pedir número de teléfono
echo -e "\n${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${YELLOW}📱 Número de WhatsApp/Teléfono${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "\n${YELLOW}¿Cuál es tu número de teléfono para las publicaciones?${NC}"
echo -e "${YELLOW}(Ej: 8498637953 o +1-555-123-4567)${NC}"
read -p "Número: " PHONE

if [ ! -z "$PHONE" ]; then
    sed -i '' "s/SELLER_PHONE=.*/SELLER_PHONE=$PHONE/" .env
    echo -e "${GREEN}✓ Número guardado${NC}"
fi

# PASO 5: Crear usuario
echo -e "\n${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${YELLOW}👤 Crear Usuario${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "\n${YELLOW}¿Cuál será tu nombre de usuario?${NC}"
echo -e "${YELLOW}(Ej: luis22, admin, publisher)${NC}"
read -p "Usuario: " USERNAME

if [ ! -z "$USERNAME" ]; then
    node scripts/set-password.js "$USERNAME"
    echo -e "${GREEN}✓ Usuario creado${NC}"
else
    echo -e "${YELLOW}⚠ Omitido. Puedes crear usuario después con:${NC}"
    echo -e "  ${GREEN}node scripts/set-password.js tu_nombre${NC}"
fi

# PASO 6: Verificar servidor
echo -e "\n${YELLOW}⏳ Verificando que el servidor inicia...${NC}"
npm run start > /tmp/ml-publisher-test.log 2>&1 &
SERVER_PID=$!
sleep 3

if kill -0 $SERVER_PID 2>/dev/null; then
    echo -e "${GREEN}✓ Servidor arranca correctamente${NC}"
    kill $SERVER_PID 2>/dev/null || true
    wait $SERVER_PID 2>/dev/null || true
else
    echo -e "${RED}❌ Error al iniciar servidor${NC}"
    cat /tmp/ml-publisher-test.log
    exit 1
fi

# RESUMEN FINAL
clear

echo -e "${BLUE}"
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║                                                                ║"
echo "║              ✅ INSTALACIÓN COMPLETADA CON ÉXITO ✅            ║"
echo "║                                                                ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo -e "${NC}"

echo -e "\n${YELLOW}📝 PRÓXIMOS PASOS:${NC}"
echo ""
echo -e "  ${GREEN}1. Abre Terminal (Cmd+Space → \"Terminal\")${NC}"
echo ""
echo -e "  ${GREEN}2. Navega a la carpeta:${NC}"
echo -e "     ${BLUE}cd \"$SCRIPT_DIR\"${NC}"
echo ""
echo -e "  ${GREEN}3. Inicia el servidor:${NC}"
echo -e "     ${BLUE}npm run dev${NC}"
echo ""
echo -e "  ${GREEN}4. Abre en navegador:${NC}"
echo -e "     ${BLUE}http://localhost:3000${NC}"
echo ""
echo -e "  ${GREEN}5. Inicia sesión con:${NC}"
echo -e "     Usuario: ${BLUE}$USERNAME${NC}"
echo -e "     Contraseña: ${BLUE}(la que acabas de crear)${NC}"
echo ""

echo -e "${YELLOW}📚 DOCUMENTACIÓN:${NC}"
echo -e "  • QUICKSTART.md - Inicio rápido (5 min)"
echo -e "  • INSTALACION.md - Guía detallada"
echo -e "  • OAUTH_SETUP.md - Conectar Mercado Libre"
echo ""

echo -e "${YELLOW}💡 TIPS:${NC}"
echo -e "  • Puerto en uso? → ${BLUE}PORT=3001 npm run dev${NC}"
echo -e "  • Crear otro usuario? → ${BLUE}node scripts/set-password.js otro_usuario${NC}"
echo -e "  • Cambiar teléfono? → Edita ${BLUE}.env${NC}"
echo ""

echo -e "${GREEN}¡Instalación lista! 🚀${NC}"
echo -e "${YELLOW}Presiona ENTER para cerrar${NC}"
read -r
