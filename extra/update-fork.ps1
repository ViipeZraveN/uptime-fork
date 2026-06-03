# Update script for the Uptime Kuma fork (Windows / PowerShell).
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
#   .\extra\update-fork.ps1

$ErrorActionPreference = "Stop"

$ImageName     = "uptime-fork:latest"
$ContainerName = "uptime-kuma"
$DataVolume    = "uptime-kuma"
$Port          = "3001"
$Branch        = "master"

# Always run from the repository root (this script lives in extra/).
Set-Location (Join-Path $PSScriptRoot "..")

Write-Host "==> Pulling latest source from origin/$Branch"
git pull origin $Branch

Write-Host "==> Building image $ImageName"
docker build -f docker/dockerfile-fork --target release -t $ImageName .

Write-Host "==> Restarting container $ContainerName"
docker stop $ContainerName 2>$null
docker rm $ContainerName 2>$null
docker run -d `
    --restart=always `
    -p "$($Port):3001" `
    -v "$($DataVolume):/app/data" `
    --name $ContainerName `
    $ImageName

Write-Host "==> Cleaning up dangling images"
docker image prune -f | Out-Null

Write-Host "==> Done. Uptime Kuma is running on port $Port."
