#!/usr/bin/env bash
# Genera "ML Publisher.app" y un .dmg para instalar en una Mac Intel (x64).
# La app lleva su propio Node y PostgreSQL embebido: la Mac destino no necesita nada instalado,
# salvo Google Chrome (la publicación se hace en tu Chrome).
# Uso: scripts/build-mac-app.sh
set -euo pipefail

# Node 22 LTS (macOS 11+) y PostgreSQL 16 (macOS 12+) para que corra en Monterey (12.x).
NODE_VERSION="v22.23.3"
PG_VERSION="16.14.0-beta.17"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build"
CACHE="$BUILD/cache"
STAGE="$BUILD/stage"
OUT="$BUILD/dist"
APP="$OUT/ML Publisher.app"
DMG="$OUT/ML-Publisher-x64.dmg"

mkdir -p "$CACHE" "$OUT"

# 1) Node x64 oficial (se descarga una vez por versión).
if [ ! -f "$CACHE/node.version" ] || [ "$(cat "$CACHE/node.version")" != "$NODE_VERSION" ]; then
  echo "Descargando Node $NODE_VERSION (darwin-x64)..."
  rm -rf "$CACHE/node"
  curl -fSL -o "$CACHE/node-x64.tar.gz" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-x64.tar.gz"
  tar -xzf "$CACHE/node-x64.tar.gz" -C "$CACHE"
  mv "$CACHE/node-$NODE_VERSION-darwin-x64" "$CACHE/node"
  rm -f "$CACHE/node-x64.tar.gz"
  echo "$NODE_VERSION" > "$CACHE/node.version"
fi

# 2) Estructura del .app y código directamente dentro (sin copias extra, por espacio en disco).
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/node/bin" "$APP/Contents/Resources/app"
cp "$CACHE/node/bin/node" "$APP/Contents/Resources/node/bin/node"
cp "$ROOT/scripts/mac-app/launcher.js" "$APP/Contents/Resources/launcher.js"
APP_DIR="$APP/Contents/Resources/app"
cp -R "$ROOT/src" "$ROOT/public" "$ROOT/scripts" "$ROOT/package.json" "$ROOT/package-lock.json" "$APP_DIR/"
rm -rf "$APP_DIR/scripts/server"

# 3) Dependencias x64 (sharp, pg) y PostgreSQL embebido 16 x64.
(cd "$APP_DIR" && npm ci --omit=dev --os=darwin --cpu=x64 --no-audit --no-fund)
(cd "$APP_DIR" && npm install --no-save --os=darwin --cpu=x64 --no-audit --no-fund "embedded-postgres@$PG_VERSION")
node "$APP_DIR/node_modules/@embedded-postgres/darwin-x64/scripts/hydrate-symlinks.js"

cat > "$APP/Contents/MacOS/launch.sh" <<'SH'
#!/bin/bash
DIR="$(cd "$(dirname "$0")/../Resources" && pwd)"
exec "$DIR/node/bin/node" "$DIR/launcher.js"
SH
chmod +x "$APP/Contents/MacOS/launch.sh" "$APP/Contents/Resources/node/bin/node"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ML Publisher</string>
  <key>CFBundleDisplayName</key><string>ML Publisher</string>
  <key>CFBundleIdentifier</key><string>do.plusval.ml-publisher</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>CFBundleExecutable</key><string>launch.sh</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSArchitecturePriority</key><array><string>x86_64</string></array>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# 4) DMG con acceso directo a Aplicaciones.
DMG_DIR="$BUILD/dmg-root"
rm -rf "$DMG_DIR" "$DMG"
mkdir -p "$DMG_DIR"
mv "$APP" "$DMG_DIR/"
ln -s /Applications "$DMG_DIR/Aplicaciones"
hdiutil create -volname "ML Publisher" -srcfolder "$DMG_DIR" -ov -format UDZO "$DMG" >/dev/null
mv "$DMG_DIR/ML Publisher.app" "$OUT/"
rm -rf "$DMG_DIR"

echo "Listo: $DMG"
du -sh "$DMG"
