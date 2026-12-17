# Low ticket: danielsantoslara.com.br

Páginas estáticas servidas por nginx, em container no Swarm, atrás do Traefik (rede `nddNet`).

| Caminho | O que é |
|---|---|
| `/` | redireciona (302) para `/20-funis/`, mantendo a query string |
| `/20-funis/` | LP dos 20 funis de marketing (pasta `20-funis/`) |
| `www.` | redireciona (301) para o domínio sem www |

## Dados pendentes na LP
A página tem marcadores `__ASSIM__` que precisam ser trocados direto no `20-funis/index.html`:
`__CHECKOUT_URL__`, `__WHATSAPP_URL__`, `__BRAND_NAME__`, `__CNPJ__`, `__TERMS_URL__`,
`__PRIVACY_URL__`, `__ACCESS_DURATION__`. O build de produção falha enquanto sobrar algum.

## Prévia (antes do deploy)
    docker build --build-arg PREVIA=1 -t lowticket:previa .
    docker rm -f lowticket-previa; docker run -d --name lowticket-previa --restart unless-stopped -p 8092:80 lowticket:previa

Abre em http://IP_DA_VPS:8092/20-funis/. Para tirar do ar: `docker rm -f lowticket-previa`.

## Deploy
    docker build -t lowticket:latest .
    docker stack deploy -c docker-compose.yml lowticket
    docker service update --force --image lowticket:latest lowticket_lowticket

O DNS de `danielsantoslara.com.br` (e `www`) precisa apontar para a VPS antes, senão o Let's Encrypt não emite o certificado.
