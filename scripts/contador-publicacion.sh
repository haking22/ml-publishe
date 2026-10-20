#!/usr/bin/env bash
# Contador en vivo de una publicación de lista (scripts/publish-list.js).
# Uso: scripts/contador-publicacion.sh <log> [total]
# El log es el que escribe `npm run publicar-lista`; el total son las propiedades únicas de la lista.
LOG="${1:?Indica el log de la publicación}"
TOTAL="${2:-83}"
while true; do
  P=$(grep -c ' publicada http' "$LOG")
  Y=$(grep -c 'ya estaba publicada' "$LOG")
  O=$(grep -c 'omitida:' "$LOG")
  D=$((P + Y + O))
  clear
  echo "Publicación de la lista"
  echo "-----------------------"
  echo "Publicadas ahora:  $P"
  echo "Ya estaban:        $Y"
  echo "Omitidas:          $O"
  echo "Procesadas:        $D de $TOTAL"
  echo "Faltan:            $((TOTAL - D))"
  if pgrep -f publish-list.js >/dev/null; then echo "Estado: corriendo"; else echo "Estado: terminó o se detuvo"; fi
  sleep 5
done
