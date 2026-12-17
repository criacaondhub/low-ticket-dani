# API do check-in

Grava o check-in pós-compra dos 20 funis (`/check-in`) aos poucos e serve o dash (`/check-in/dash`).
Roda no mesmo stack do site (`docker-compose.yml`), no padrão da API da ND Med:

| Serviço  | O que faz                                                      | Rede               |
| -------- | -------------------------------------------------------------- | ------------------ |
| `api`    | Node.js. O Traefik manda para ela tudo o que começa com `/api` | `nddNet` + interna |
| `db`     | Postgres 17. Sem porta publicada                               | só interna         |
| `backup` | `pg_dump` diário no volume `backups`, guarda os últimos 7 dias | só interna         |

## Como as respostas chegam

Uma pergunta por tela, e nada espera o fim do formulário:

1. **Nome**: ~1 s depois de a pessoa parar de digitar, `POST /api/checkin/inicio` cria a linha
   (com a LP do `?lp=v1|v2` e os UTMs) e devolve `id` + `token`, que ficam no `localStorage`.
2. **Cada resposta**: `POST /api/checkin/resposta { id, token, campo, valor }`. Texto ~1 s depois de
   parar de digitar; opção no clique. Fechar a aba manda o que estiver pendente.
3. **Fim**: `POST /api/checkin/concluir` marca `etapa = 'completo'`.

Recarregar a página continua de onde parou. Quem não termina aparece no dash como **Respondendo agora**
(resposta nos últimos 10 min) ou **Parou no meio**.

As respostas ficam numa coluna `jsonb` (`respostas`), uma chave por pergunta. A API recusa pergunta que
não existe e opção fora da lista.

## As perguntas

Ficam em **`check-in/perguntas.json`**, o único lugar a mexer: a página, a API (validação) e o dash
(colunas, filtros e CSV) leem o mesmo arquivo. Trocar perguntas não pede migração do banco. O `id` de
uma pergunta que já tem respostas não deve mudar: as antigas somem das colunas do dash (continuam no
banco e no detalhe de cada pessoa, como "pergunta antiga").

O link do grupo de WhatsApp da tela final é `final.grupo_whatsapp` no mesmo arquivo. Vazio, o botão
não aparece.

Na Kiwify, a página de obrigado de cada produto aponta para
`https://danielsantoslara.com.br/check-in?lp=v1` (20 funis) ou `?lp=v2` (20 formas de vender).

## Rotas

| Rota                                | Acesso | O que faz                                    |
| ----------------------------------- | ------ | -------------------------------------------- |
| `POST /api/checkin/inicio`          | aberta | cria a linha (ou corrige o nome)             |
| `POST /api/checkin/resposta`        | aberta | grava uma resposta (precisa do token)        |
| `POST /api/checkin/concluir`        | aberta | marca concluído (precisa do token)           |
| `POST /api/login`, `/api/logout`    | –      | sessão do dash (cookie assinado, 12 h)       |
| `GET /api/checkin/respostas`        | login  | lista + números do topo, com filtros         |
| `GET /api/checkin/respostas.csv`    | login  | CSV com os mesmos filtros, sem limite        |
| `GET /api/checkin/filtros`          | login  | valores de UTM para os filtros               |
| `GET /api/health`                   | aberta | confere o banco                              |

Filtros: `de`, `ate` (AAAA-MM-DD, horário de Brasília), `lp` (`v1`, `v2`, `sem`), `etapa`
(`andamento`, `completo`), `q` (busca em nome e respostas), `utm_*` e `r.<id da pergunta>`.

## Segredos (uma vez, antes do primeiro deploy)

Docker secrets do Swarm, criados na VPS. Nenhum vai para o git.

```sh
# Gerados aleatórios: ninguém precisa saber
openssl rand -base64 32 | tr -d '/+=\n' | docker secret create lowticket_db_password -
openssl rand -hex 32 | tr -d '\n' | docker secret create lowticket_session_secret -
printf %s 'dani-funis' | docker secret create lowticket_dash_user -
```

A senha do dash: o hash é gerado de uma senha digitada sem eco (fica fora do histórico e da tela),
com pelo menos 12 caracteres:

```sh
read -rs SENHA && printf %s "$SENHA" | docker run --rm -i lowticket-api:latest node dist/hash-senha.js \
  | tr -d '\n' | docker secret create lowticket_dash_password_hash - ; unset SENHA
```

Trocar a senha depois: o Swarm não edita secret em uso. Crie `lowticket_dash_password_hash_2`, troque
o nome no `docker-compose.yml` e rode o `build.sh`. Trocar o `lowticket_session_secret` desloga todo
mundo.

## Backup e restauração

```sh
# Lista os backups
docker run --rm -v lowticket_backups:/b alpine ls -lh /b
# Restaura um (apaga o que está no banco!)
docker run --rm -v lowticket_backups:/b alpine cat /b/lowticket-AAAA-MM-DD_HHMM.sql.gz | gunzip \
  | docker exec -i $(docker ps -qf name=lowticket_db) psql -U lowticket lowticket
```

## Dev

```sh
cd api && npm ci && npm run build
```
