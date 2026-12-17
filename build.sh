#!/bin/bash
# Publica o site: constrói a imagem e atualiza o serviço no Swarm.
# O Swarm nomeia o serviço como <STACK>_<SERVICE>.
set -euo pipefail
cd "$(dirname "$0")"

STACK=lowticket
SERVICE=lowticket
IMAGE=lowticket:latest
API_IMAGE=lowticket-api:latest

git pull --ff-only
docker build -t "$IMAGE" .
# Contexto na raiz: a API lê o mesmo check-in/perguntas.json da página.
docker build -t "$API_IMAGE" -f api/Dockerfile .
# --resolve-image never: sem isto o deploy re-resolve as tags para digest e
# pode recriar db e backup.
docker stack deploy --resolve-image never -c docker-compose.yml "$STACK"
# A tag é sempre :latest; sem o --force o Swarm não percebe a imagem nova.
docker service update --force --image "$IMAGE" "${STACK}_${SERVICE}"
docker service update --force --image "$API_IMAGE" "${STACK}_api"
# db e backup ficam de fora de propósito: o deploy do site não reinicia o
# Postgres (o digest fixo no compose garante isso no stack deploy acima).
