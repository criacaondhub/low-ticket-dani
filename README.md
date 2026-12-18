# Low ticket: danielsantoslara.com.br

Páginas estáticas servidas por nginx, em container no Swarm, atrás do Traefik (rede `nddNet`), e uma
API com Postgres para o check-in dos alunos (pasta `api/`, ver `api/README.md`).

| Caminho | O que é |
|---|---|
| `/` | redireciona (302) para `/20-funis/`, mantendo a query string |
| `/20-funis/` | LP dos 20 funis de marketing, V1 (pasta `20-funis/`, checkout Kiwify `2dFtpZH`) |
| `/20-formas-de-vender/` | V2 do teste A/B, copy para quem não é de marketing (pasta `20-formas-de-vender/`, checkout Kiwify `HeizQ1x`) |
| `/check-in/` | check-in pós-compra, uma pergunta por tela, salvo a cada resposta (pasta `check-in/`). Perguntas em `check-in/perguntas.json` |
| `/check-in/dash/` | dash das respostas, com login (usuário `dani-funis`) |
| `/api/` | API do check-in (o Traefik manda direto para o serviço `api`) |
| `www.` | redireciona (301) para o domínio sem www |

## Dados da LP
Os dados variáveis (checkout, WhatsApp, rodapé, FAQ) estão direto no `index.html` de cada LP.
LP nova: pasta na raiz do repo, `COPY` no Dockerfile e o nome na regra de barra final do `nginx.conf`.
Imagem de compartilhamento: fonte em `og/`, gerada com `og/render.sh`.
Meta Pixel do Dani (`1589646156238426`) nas duas LPs: PageView ao abrir e InitiateCheckout no clique do
botão `#comprar` (`content_name` diz se é V1 ou V2). Purchase vem da Kiwify, com o pixel cadastrado nos produtos.
O token da API de Conversões fica só na Kiwify, nunca no repositório.
Se a página voltar a ter marcadores `__ASSIM__`, o build de produção falha até serem trocados.

## Prévia (antes do deploy)
Só o site:

    docker build --build-arg PREVIA=1 -t lowticket:previa .
    docker rm -f lowticket-previa; docker run -d --name lowticket-previa --restart unless-stopped -p 8092:80 lowticket:previa

Com o check-in funcionando, a prévia precisa de banco e API próprios (nada de produção): rede
`lowticket-previa-net`, containers `lowticket-previa-db` e `lowticket-previa-api` (`COOKIE_INSEGURO=1`,
porque a prévia é http), e o nginx da prévia com um arquivo em `/etc/nginx/previa/` que repassa
`/api/` para a API. Segredos da prévia em `/root/daniel/low-ticket-previa/` (fora do repo).

Abre em http://IP_DA_VPS:8092/20-funis/. Para tirar do ar:
`docker rm -f lowticket-previa lowticket-previa-api lowticket-previa-db; docker network rm lowticket-previa-net`.

## Deploy
    bash build.sh

Constrói `lowticket:latest` e `lowticket-api:latest`, faz o `docker stack deploy` (stack `lowticket`) e força a
atualização de `lowticket_lowticket` e `lowticket_api`. O banco (`lowticket_db`) não reinicia no deploy.
Antes do primeiro deploy com a API, crie os segredos (`api/README.md`).
O DNS de `danielsantoslara.com.br` e `www` aponta para a VPS; o Traefik emite o certificado sozinho.
