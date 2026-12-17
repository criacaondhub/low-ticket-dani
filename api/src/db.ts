import pg from 'pg'
import { secret } from './config.js'

/* Host, usuário e banco vêm das variáveis padrão do Postgres (PGHOST,
   PGUSER, PGDATABASE), que o pg lê sozinho. Só a senha passa pelo secret(),
   porque em produção ela está num arquivo. */
export function createPool() {
  const pool = new pg.Pool({ password: secret('PGPASSWORD'), max: 5 })

  /* Erro numa conexão ociosa (banco reiniciou, por exemplo) sem este handler
     derruba o processo inteiro. */
  pool.on('error', (err) => console.error('[db] conexão ociosa caiu:', err.message))

  return pool
}

/* Idempotente: roda a cada subida da API. Mudança de esquema no futuro entra
   como ALTER ... IF NOT EXISTS aqui embaixo, nunca editando o CREATE.

   As respostas ficam num jsonb, uma chave por pergunta (o "id" do
   perguntas.json). Trocar, tirar ou incluir pergunta não pede migração. */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS checkins (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Só quem criou a linha (o navegador da pessoa) sabe o token: é ele que
  -- autoriza gravar as respostas seguintes nela.
  token           text NOT NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  concluido_em    timestamptz,
  -- 'andamento' até a última pergunta; 'completo' depois.
  etapa           text NOT NULL DEFAULT 'andamento',
  -- De qual LP veio a compra: ?lp=v1 ou ?lp=v2 na página de obrigado da Kiwify.
  lp              text,
  nome            text NOT NULL,
  respostas       jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Id da última pergunta respondida: onde parou quem não terminou.
  ultima_pergunta text,
  utm_source      text,
  utm_medium      text,
  utm_campaign    text
);
CREATE INDEX IF NOT EXISTS checkins_criado_em_idx ON checkins (criado_em DESC);
`

export async function migrate(pool: pg.Pool) {
  await pool.query(SCHEMA)
}
