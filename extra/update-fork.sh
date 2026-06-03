#!/usr/bin/env bash
#
# Update script for the Uptime Kuma fork.
#
# Replaces the old "docker pull louislam/uptime-kuma:2" flow: it pulls the
# latest source from your fork, rebuilds the image locally (frontend is built
# inside Docker), and restarts the container against the same data volume.
#
# One-time setup on the host (only Docker + git required):
#   git clone https://github.com/ViipeZraveN/uptime-fork.git
#   cd uptime-fork
#
# Then to update, just run:
#   ./extra/update-fork.sh

set -euo pipefail

IMAGE_NAME="uptime-fork:latest"
CONTAINER_NAME="uptime-kuma"
DATA_VOLUME="uptime-kuma"
PORT="3001"
BRANCH="master"

# Always run from the repository root (this script lives in extra/).
cd "$(dirname "$0")/.."

echo "==> Pulling latest source from origin/${BRANCH}"
git pull origin "${BRANCH}"

echo "==> Building image ${IMAGE_NAME}"
docker build -f docker/dockerfile-fork --target release -t "${IMAGE_NAME}" .

echo "==> Restarting container ${CONTAINER_NAME}"
docker stop "${CONTAINER_NAME}" 2>/dev/null || true
docker rm "${CONTAINER_NAME}" 2>/dev/null || true
docker run -d \
    --restart=always \
    -p "${PORT}:3001" \
    -v "${DATA_VOLUME}:/app/data" \
    --name "${CONTAINER_NAME}" \
    "${IMAGE_NAME}"

echo "==> Cleaning up dangling images"
docker image prune -f >/dev/null

echo "==> Done. Uptime Kuma is running on port ${PORT}."
