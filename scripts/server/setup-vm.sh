#!/usr/bin/env bash
# Prepares a fresh Ubuntu 22.04 VM (Google Compute Engine e2-micro, x86_64, 1 GB RAM) for ml-publisher.
# Run once as the default user (ubuntu), with sudo. Safe to re-run.
set -euo pipefail

# With 1 GB of RAM, swap is what keeps Chrome from being killed during photo uploads.
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg git xvfb x11vnc fluxbox novnc websockify

# Google Chrome official build (amd64). The Ubuntu chromium package is a Snap and does not run on a VM like this.
if ! command -v google-chrome >/dev/null 2>&1; then
  curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | sudo gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
  echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main' | sudo tee /etc/apt/sources.list.d/google-chrome.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y google-chrome-stable
fi

# Docker (official convenience script; review it before running if you prefer).
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

# Node 20 for the app itself (sharp needs >= 20.9).
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "Listo. Cierra sesión y vuelve a entrar para que el grupo docker tome efecto."
echo "Siguiente: git clone del proyecto y docker compose up -d."
