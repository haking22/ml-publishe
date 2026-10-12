FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Chrome real (no el de Playwright) más una pantalla virtual con acceso por navegador (noVNC).
RUN apt-get update \
 && apt-get install -y --no-install-recommends wget gnupg ca-certificates procps \
      xvfb x11vnc novnc websockify fluxbox fonts-liberation \
 && wget -qO- https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends google-chrome-stable \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
RUN chmod +x docker/start.sh

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    DISPLAY=:99 \
    CHROME_PATH=/usr/bin/google-chrome-stable \
    CHROME_PROFILE_DIR=/data/chrome-profile \
    CHROME_FLAGS="--no-sandbox --disable-dev-shm-usage --disable-gpu" \
    REMOTE_VIEW_URL=http://127.0.0.1:6080

CMD ["docker/start.sh"]
