#!/bin/bash
# Publica o site: constrói a imagem e atualiza o serviço no Swarm.
# O Swarm nomeia o serviço como <STACK>_<SERVICE>.
set -euo pipefail
cd "$(dirname "$0")"

STACK=lowticket
SERVICE=lowticket
IMAGE=lowticket:latest

git pull --ff-only
docker build -t "$IMAGE" .
docker stack deploy -c docker-compose.yml "$STACK"
# A tag é sempre :latest; sem o --force o Swarm não percebe a imagem nova.
docker service update --force --image "$IMAGE" "${STACK}_${SERVICE}"
