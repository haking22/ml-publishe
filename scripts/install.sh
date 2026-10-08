#!/bin/bash

# ML Publisher - Script de instalación automática
# Uso: bash scripts/install.sh

set -e

# Colores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}"
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║           ML Publisher - Instalación Automática               ║"
echo "║                                                                ║"
echo "║  Publica propiedades de Plusval en Mercado Libre RD           ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo -e "${NC}"

# Verificar Node.js
echo -e "\n${BLUE}▶ Verificando Node.js...${NC}"
if ! command -v node &> /dev/null; then
    echo -e "${RED}✗ Node.js no está instalado${NC}"
    echo "Descárgalo desde: https://nodejs.org/ (versión 22.13 o superior)"
    exit 1
fi

NODE_VERSION=$(node -v)
echo -e "${GREEN}✓ Node.js ${NODE_VERSION}${NC}"

# Verificar npm
echo -e "\n${BLUE}▶ Verificando npm...${NC}"
NPM_VERSION=$(npm -v)
echo -e "${GREEN}✓ npm ${NPM_VERSION}${NC}"

# Instalar dependencias
echo -e "\n${BLUE}▶ Instalando dependencias...${NC}"
npm install
echo -e "${GREEN}✓ Dependencias instaladas${NC}"

# Crear .env si no existe
echo -e "\n${BLUE}▶ Configurando variables de entorno...${NC}"

if [ -f .env ]; then
    echo -e "${YELLOW}⚠ .env ya existe${NC}"
    read -p "¿Quieres reconfigurar? (s/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Ss]$ ]]; then
        echo -e "${GREEN}✓ Usando .env existente${NC}"
        SKIP_ENV=1
    fi
fi

if [ "$SKIP_ENV" != "1" ]; then
    # Copiar .env.example
    cp .env.example .env

    echo -e "\n${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo "CONFIGURACIÓN DE VARIABLES DE ENTORNO"
    echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"

    # Número de WhatsApp/teléfono
    echo -e "\n${BLUE}1. Número de teléfono para las publicaciones:${NC}"
    read -p "   Ej. 8498637953: " PHONE
    if [ ! -z "$PHONE" ]; then
        sed -i '' "s/SELLER_PHONE=.*/SELLER_PHONE=$PHONE/" .env
    fi

    # SESSION_SECRET
    echo -e "\n${BLUE}2. SESSION_SECRET (para seguridad de sesiones):${NC}"
    DEFAULT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    echo "   Generado automáticamente: ${DEFAULT_SECRET:0:16}..."
    sed -i '' "s/SESSION_SECRET=.*/SESSION_SECRET=$DEFAULT_SECRET/" .env

    # Mercado Libre OAuth
    echo -e "\n${BLUE}3. Credenciales de Mercado Libre OAuth:${NC}"
    echo "   "
    echo "   Si YA tienes credenciales:"
    read -p "   ML_CLIENT_ID (enter para omitir): " ML_CLIENT_ID
    if [ ! -z "$ML_CLIENT_ID" ]; then
        sed -i '' "s/ML_CLIENT_ID=.*/ML_CLIENT_ID=$ML_CLIENT_ID/" .env
    fi

    read -p "   ML_CLIENT_SECRET (enter para omitir): " ML_CLIENT_SECRET
    if [ ! -z "$ML_CLIENT_SECRET" ]; then
        sed -i '' "s/ML_CLIENT_SECRET=.*/ML_CLIENT_SECRET=$ML_CLIENT_SECRET/" .env
    fi

    # Puerto
    echo -e "\n${BLUE}4. Puerto (enter para 3000):${NC}"
    read -p "   Puerto: " PORT
    if [ ! -z "$PORT" ]; then
        sed -i '' "s/PORT=.*/PORT=$PORT/" .env
    fi

    echo -e "\n${GREEN}✓ .env configurado${NC}"
fi

# Verificar que el servidor inicia
echo -e "\n${BLUE}▶ Verificando que el servidor inicia...${NC}"
npm run start > /tmp/ml-publisher-test.log 2>&1 &
SERVER_PID=$!
sleep 3

if kill -0 $SERVER_PID 2>/dev/null; then
    echo -e "${GREEN}✓ Servidor arranca correctamente${NC}"
    kill $SERVER_PID 2>/dev/null || true
    wait $SERVER_PID 2>/dev/null || true
else
    echo -e "${RED}✗ Error al iniciar servidor${NC}"
    echo "Log de errores:"
    cat /tmp/ml-publisher-test.log
    exit 1
fi

# Verificar datos
echo -e "\n${BLUE}▶ Verificando datos locales...${NC}"
if [ -f data/users.json ]; then
    USERS_COUNT=$(grep -c '"' data/users.json || echo "0")
    echo -e "${GREEN}✓ data/users.json existe${NC}"
else
    echo -e "${YELLOW}⚠ No hay usuarios configurados${NC}"
    echo "  Crea uno con: node scripts/set-password.js tu_usuario"
fi

# Resumen final
echo -e "\n${BLUE}╔════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}✓ INSTALACIÓN COMPLETADA${NC}"
echo -e "${BLUE}╚════════════════════════════════════════════════════════════════╝${NC}"

echo -e "\n${YELLOW}📝 PRÓXIMOS PASOS:${NC}"
echo ""
echo "1. ${BLUE}Iniciar servidor en desarrollo:${NC}"
echo "   ${GREEN}npm run dev${NC}"
echo ""
echo "2. ${BLUE}Abrir en navegador:${NC}"
echo "   ${GREEN}http://localhost:3000${NC}"
echo ""
echo "3. ${BLUE}Crear usuario (si no existe):${NC}"
echo "   ${GREEN}node scripts/set-password.js tu_usuario${NC}"
echo ""
echo "4. ${BLUE}Conectar Mercado Libre:${NC}"
echo "   - Inicia sesión en la app"
echo "   - Haz clic en '🔗 Conectar Mercado Libre'"
echo "   - Autoriza el acceso"
echo ""
echo -e "${YELLOW}📚 DOCUMENTACIÓN:${NC}"
echo "   - README.md - Guía general"
echo "   - OAUTH_SETUP.md - Configurar credenciales de ML"
echo "   - VALIDACION_TRANSFERENCIA.md - Transferir a otra Mac"
echo ""
echo -e "${GREEN}¡Listo para empezar!${NC}"
