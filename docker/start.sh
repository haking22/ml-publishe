#!/bin/bash
# Arranca pantalla virtual, vista remota (noVNC), Chrome y la app en un solo contenedor.
set -u

mkdir -p "$CHROME_PROFILE_DIR"

Xvfb "$DISPLAY" -screen 0 1366x900x24 -nolisten tcp &
sleep 1
fluxbox >/dev/null 2>&1 &

# VNC solo en localhost: el único acceso es el proxy /remoto de la app, detrás del login.
x11vnc -display "$DISPLAY" -forever -shared -nopw -localhost -rfbport 5900 -quiet &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &

# Chrome se relanza solo si se cierra; el perfil vive en el volumen y conserva la sesión de Mercado Libre.
(
  while true; do
    rm -f "$CHROME_PROFILE_DIR"/SingletonLock "$CHROME_PROFILE_DIR"/SingletonCookie "$CHROME_PROFILE_DIR"/SingletonSocket
    google-chrome-stable \
      --remote-debugging-port=9333 \
      --user-data-dir="$CHROME_PROFILE_DIR" \
      --no-first-run --no-default-browser-check \
      $CHROME_FLAGS \
      --window-size=1366,860 \
      https://www.mercadolibre.com.do/
    sleep 3
  done
) &

exec node src/backend/server.js
