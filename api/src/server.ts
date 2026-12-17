import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { createPool, migrate } from './db.js'
import { carregaPerguntas } from './perguntas.js'

const config = loadConfig()
const perguntas = carregaPerguntas(config.perguntasPath)

const pool = createPool()
await migrate(pool)

const port = Number(process.env.PORT ?? 3000)
const server = serve({ fetch: createApp(pool, config, perguntas).fetch, port }, () => {
  console.log(`[api] ouvindo na porta ${port} · ${perguntas.size} perguntas`)
})

/* O Swarm manda SIGTERM no deploy: fecha as conexões antes de sair, em vez
   de deixar consultas pela metade. */
const shutdown = () => {
  server.close()
  void pool.end()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
