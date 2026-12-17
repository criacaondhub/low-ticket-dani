# Low ticket: danielsantoslara.com.br

Páginas estáticas servidas por nginx, em container no Swarm, atrás do Traefik (rede `nddNet`).

| Caminho | O que é |
|---|---|
| `/` | redireciona (302) para `/20-funis/`, mantendo a query string |
| `/20-funis/` | LP dos 20 funis de marketing, V1 (pasta `20-funis/`, checkout Kiwify `2dFtpZH`) |
| `/20-formas-de-vender/` | V2 do teste A/B, copy para quem não é de marketing (pasta `20-formas-de-vender/`, checkout Kiwify `HeizQ1x`) |
| `www.` | redireciona (301) para o domínio sem www |

## Dados da LP
Os dados variáveis (checkout, WhatsApp, rodapé, FAQ) estão direto no `index.html` de cada LP.
LP nova: pasta na raiz do repo, `COPY` no Dockerfile e o nome na regra de barra final do `nginx.conf`.
Imagem de compartilhamento: fonte em `og/`, gerada com `og/render.sh`.
Se a página voltar a ter marcadores `__ASSIM__`, o build de produção falha até serem trocados.

## Prévia (antes do deploy)
    docker build -t lowticket:previa .
    docker rm -f lowticket-previa; docker run -d --name lowticket-previa --restart unless-stopped -p 8092:80 lowticket:previa

Abre em http://IP_DA_VPS:8092/20-funis/. Para tirar do ar: `docker rm -f lowticket-previa`.

## Deploy
    bash build.sh

Constrói `lowticket:latest`, faz o `docker stack deploy` (stack `lowticket`) e força a atualização do serviço `lowticket_lowticket`.
O DNS de `danielsantoslara.com.br` e `www` aponta para a VPS; o Traefik emite o certificado sozinho.
