import { readFileSync } from 'node:fs'

/**
 * Lê um segredo. Em produção ele vem de arquivo: o Docker secret montado em
 * /run/secrets, apontado por NOME_FILE. No dev pode vir direto em NOME.
 *
 * Nunca tem valor padrão: segredo faltando derruba a API na subida, em vez
 * de ela rodar com uma senha previsível.
 */
export function secret(name: string): string {
  const file = process.env[`${name}_FILE`]
  const value = file ? readFileSync(file, 'utf8').trim() : process.env[name]?.trim()
  if (!value) throw new Error(`Segredo ausente: defina ${name}_FILE ou ${name}`)
  return value
}

export type Config = {
  dashUser: string
  /** scrypt$<salt hex>$<hash hex>, gerado por dist/hash-senha.js. */
  dashPasswordHash: string
  /** Assina o cookie de sessão. Trocar invalida todas as sessões abertas. */
  sessionSecret: string
  /** Caminho do perguntas.json (o mesmo arquivo que a página e o dash leem). */
  perguntasPath: string
}

export function loadConfig(): Config {
  return {
    dashUser: secret('DASH_USER'),
    dashPasswordHash: secret('DASH_PASSWORD_HASH'),
    sessionSecret: secret('SESSION_SECRET'),
    perguntasPath: process.env.PERGUNTAS_PATH?.trim() || new URL('../perguntas.json', import.meta.url).pathname,
  }
}
