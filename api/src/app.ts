import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { randomBytes } from 'node:crypto'
import type pg from 'pg'
import { rateLimiter, safeEqual, verifyPassword } from './auth.js'
import type { Config } from './config.js'
import { toCsv } from './csv.js'
import { NOME_MAX, validaResposta, type Pergunta } from './perguntas.js'

/**
 * Check-in pós-compra dos 20 funis, salvo aos poucos:
 *
 *   POST /api/checkin/inicio     nome (+ LP e UTMs). Cria a linha e devolve
 *                                id + token. Com id + token, corrige o nome
 *                                na mesma linha.
 *   POST /api/checkin/resposta   { id, token, campo, valor } a cada resposta,
 *                                já durante a digitação. Quem desiste no meio
 *                                fica com o que respondeu.
 *   POST /api/checkin/concluir   marca 'completo'.
 *
 * O dash (/check-in/dash) lê pelas rotas GET, com login.
 */

const COOKIE = 'lowticket_dash'
const SESSION_MS = 12 * 60 * 60 * 1000
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'] as const
const LPS = ['v1', 'v2']

/* Teto da listagem do dash; o total real vem à parte. O CSV não tem teto. */
const LIST_LIMIT = 5000

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/
const ID = /^\d{1,18}$/
const DATA = /^\d{4}-\d{2}-\d{2}$/

const CSV_DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' })

/* Atrás do Traefik o IP do visitante chega nos cabeçalhos; sem eles (dev),
   todo mundo divide a mesma chave. */
function clientIp(c: Context) {
  return (c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? 'local').trim()
}

/* O sendBeacon (usado quando a pessoa fecha a aba) manda text/plain: o corpo
   é lido como texto e interpretado como JSON, qualquer que seja o tipo. */
async function corpo(c: Context): Promise<Record<string, unknown> | null> {
  const texto = await c.req.text().catch(() => '')
  try {
    const json = JSON.parse(texto)
    return json && typeof json === 'object' && !Array.isArray(json) ? json : null
  } catch {
    return null
  }
}

function idToken(body: Record<string, unknown> | null) {
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : null
  const token = typeof body?.token === 'string' && TOKEN.test(body.token) ? body.token : null
  return id && token ? { id, token } : null
}

function texto(valor: unknown, max: number) {
  return typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, max) : null
}

export function createApp(pool: pg.Pool, config: Config, perguntas: Map<string, Pergunta>) {
  const app = new Hono().basePath('/api')

  const loginLimit = rateLimiter(5, 15 * 60_000)
  /* Um IP de escritório pode ter várias pessoas fazendo o check-in. */
  const inicioLimit = rateLimiter(30, 10 * 60_000)
  /* Por linha: a digitação gera vários salvamentos por pergunta. */
  const respostaLimit = rateLimiter(400, 10 * 60_000)

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ ok: false, error: err.message || 'pedido recusado' }, err.status)
    console.error('[api]', err)
    return c.json({ ok: false, error: 'erro interno' }, 500)
  })

  /* Sessão = cookie assinado com a hora de expiração. Sem tabela de sessões:
     é um usuário só, e trocar o SESSION_SECRET derruba todas de uma vez. */
  const requireSession: MiddlewareHandler = async (c, next) => {
    const expires = await getSignedCookie(c, config.sessionSecret, COOKIE)
    if (!expires || Number(expires) < Date.now()) return c.json({ ok: false, error: 'não autenticado' }, 401)
    /* Dado pessoal não fica em cache de navegador nem de proxy. */
    c.header('Cache-Control', 'no-store')
    await next()
  }

  app.get('/health', async (c) => {
    await pool.query('SELECT 1')
    return c.json({ ok: true })
  })

  /* ---------- sessão do dash ---------- */

  app.post('/login', bodyLimit({ maxSize: 2 * 1024 }), async (c) => {
    const ip = clientIp(c)
    if (loginLimit.hit(ip)) return c.json({ ok: false, error: 'muitas tentativas' }, 429)

    const body = await corpo(c)
    const usuario = typeof body?.usuario === 'string' ? body.usuario : ''
    const senha = typeof body?.senha === 'string' ? body.senha : ''

    /* As duas checagens rodam sempre, sem atalho: responder mais rápido para
       usuário errado entregaria qual é o usuário certo. */
    const userOk = safeEqual(usuario, config.dashUser)
    const passwordOk = await verifyPassword(senha, config.dashPasswordHash)
    if (!userOk || !passwordOk) return c.json({ ok: false, error: 'credenciais inválidas' }, 401)

    loginLimit.reset(ip)
    await setSignedCookie(c, COOKIE, String(Date.now() + SESSION_MS), config.sessionSecret, {
      path: '/api',
      httpOnly: true,
      /* Só a prévia (http no IP da VPS) liga COOKIE_INSEGURO=1. */
      secure: process.env.COOKIE_INSEGURO !== '1',
      sameSite: 'Strict',
      maxAge: SESSION_MS / 1000,
    })
    return c.json({ ok: true })
  })

  app.post('/logout', (c) => {
    deleteCookie(c, COOKIE, { path: '/api' })
    return c.json({ ok: true })
  })

  app.get('/session', requireSession, (c) => c.json({ ok: true }))

  /* ---------- formulário (público) ---------- */

  app.post('/checkin/inicio', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const body = await corpo(c)
    const nome = texto(body?.nome, NOME_MAX)
    if (!nome || nome.length < 2) return c.json({ ok: false, error: 'nome inválido' }, 400)

    /* A pessoa voltou e corrigiu o nome: a mesma linha, não uma nova. */
    const ja = idToken(body)
    if (ja) {
      const { rowCount } = await pool.query(
        `UPDATE checkins SET nome = $3, atualizado_em = now() WHERE id = $1 AND token = $2`,
        [ja.id, ja.token, nome],
      )
      if (rowCount) return c.json({ ok: true, id: ja.id, token: ja.token })
    }

    if (inicioLimit.hit(clientIp(c))) return c.json({ ok: false, error: 'muitas tentativas' }, 429)

    const lp = typeof body?.lp === 'string' && LPS.includes(body.lp.toLowerCase()) ? body.lp.toLowerCase() : null
    const utm = UTM_KEYS.map((key) => texto(body?.[key], 200))
    const token = randomBytes(18).toString('base64url')
    const { rows } = await pool.query(
      `INSERT INTO checkins (token, nome, lp, ${UTM_KEYS.join(', ')}) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [token, nome, lp, ...utm],
    )
    return c.json({ ok: true, id: String(rows[0].id), token }, 201)
  })

  app.post('/checkin/resposta', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const body = await corpo(c)
    const ja = idToken(body)
    if (!ja) return c.json({ ok: false, error: 'id ou token inválido' }, 400)
    if (respostaLimit.hit(ja.id)) return c.json({ ok: false, error: 'muitas tentativas' }, 429)

    const pergunta = typeof body?.campo === 'string' ? perguntas.get(body.campo) : undefined
    if (!pergunta) return c.json({ ok: false, error: 'pergunta inválida' }, 400)
    const resposta = validaResposta(pergunta, body?.valor)
    if (!resposta.ok) return c.json({ ok: false, error: resposta.error }, 400)

    /* A chave do jsonb é o id da pergunta (da lista fixa, não do usuário),
       passada como parâmetro de qualquer forma. Resposta apagada (texto
       vazio, nenhuma opção marcada) sai do jsonb. */
    const vazia = resposta.valor.length === 0
    const { rowCount } = await pool.query(
      vazia
        ? `UPDATE checkins SET respostas = respostas - $3, atualizado_em = now() WHERE id = $1 AND token = $2`
        : `UPDATE checkins SET respostas = respostas || jsonb_build_object($3::text, $4::jsonb),
                  ultima_pergunta = $3, atualizado_em = now()
            WHERE id = $1 AND token = $2`,
      vazia ? [ja.id, ja.token, pergunta.id] : [ja.id, ja.token, pergunta.id, JSON.stringify(resposta.valor)],
    )
    if (!rowCount) return c.json({ ok: false, error: 'check-in não encontrado' }, 404)
    return c.json({ ok: true })
  })

  app.post('/checkin/concluir', bodyLimit({ maxSize: 2 * 1024 }), async (c) => {
    const ja = idToken(await corpo(c))
    if (!ja) return c.json({ ok: false, error: 'id ou token inválido' }, 400)
    const { rowCount } = await pool.query(
      `UPDATE checkins SET etapa = 'completo', concluido_em = COALESCE(concluido_em, now()), atualizado_em = now()
        WHERE id = $1 AND token = $2`,
      [ja.id, ja.token],
    )
    if (!rowCount) return c.json({ ok: false, error: 'check-in não encontrado' }, 404)
    return c.json({ ok: true })
  })

  /* ---------- dash (com login) ---------- */

  /**
   * Filtros da listagem e do CSV, todos por parâmetro (nada do usuário vira
   * SQL). `semEtapa` serve aos números do topo, que mostram a divisão entre
   * concluídos e parados mesmo com o filtro de etapa ligado.
   */
  function filtros(q: Record<string, string>, semEtapa = false) {
    const where: string[] = []
    const params: unknown[] = []
    const p = (v: unknown) => {
      params.push(v)
      return `$${params.length}`
    }

    /* Datas no fuso de Brasília: "até 17/12" inclui o dia 17 inteiro. */
    if (DATA.test(q.de ?? '')) where.push(`criado_em >= (${p(q.de)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`)
    if (DATA.test(q.ate ?? '')) where.push(`criado_em < (${p(q.ate)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`)
    if (q.lp === 'sem') where.push('lp IS NULL')
    else if (LPS.includes(q.lp ?? '')) where.push(`lp = ${p(q.lp)}`)
    if (!semEtapa && ['andamento', 'completo'].includes(q.etapa ?? '')) where.push(`etapa = ${p(q.etapa)}`)
    for (const key of UTM_KEYS) if (q[key]) where.push(`${key} = ${p(q[key])}`)

    const busca = q.q?.trim()
    if (busca) {
      const like = p(`%${busca.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)
      where.push(`(nome ILIKE ${like} OR respostas::text ILIKE ${like})`)
    }

    /* Filtro por resposta: r.<id da pergunta>=valor. */
    for (const [chave, valor] of Object.entries(q)) {
      if (!chave.startsWith('r.') || !valor) continue
      const pergunta = perguntas.get(chave.slice(2))
      if (!pergunta) continue
      if (pergunta.tipo === 'opcao') where.push(`respostas->>${p(pergunta.id)} = ${p(valor)}`)
      else if (pergunta.tipo === 'varias') where.push(`respostas->${p(pergunta.id)} @> jsonb_build_array(${p(valor)}::text)`)
      else where.push(`respostas->>${p(pergunta.id)} ILIKE ${p(`%${valor}%`)}`)
    }

    return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params }
  }

  const COLUNAS = `id, criado_em, atualizado_em, concluido_em, etapa, lp, nome, respostas, ultima_pergunta, ${UTM_KEYS.join(', ')}`

  app.get('/checkin/respostas', requireSession, async (c) => {
    const q = c.req.query()
    const { where, params } = filtros(q)
    const topo = filtros(q, true)
    const [lista, total, numeros] = await Promise.all([
      pool.query(`SELECT ${COLUNAS} FROM checkins ${where} ORDER BY criado_em DESC LIMIT ${LIST_LIMIT}`, params),
      pool.query(`SELECT count(*)::int AS total FROM checkins ${where}`, params),
      pool.query(
        `SELECT count(*)::int AS iniciados,
                count(*) FILTER (WHERE etapa = 'completo')::int AS completos
           FROM checkins ${topo.where}`,
        topo.params,
      ),
    ])
    return c.json({ ok: true, total: total.rows[0].total, numeros: numeros.rows[0], itens: lista.rows })
  })

  app.get('/checkin/filtros', requireSession, async (c) => {
    const entries = await Promise.all(
      UTM_KEYS.map(async (key) => {
        const { rows } = await pool.query(`SELECT DISTINCT ${key} AS v FROM checkins WHERE ${key} IS NOT NULL ORDER BY v`)
        return [key, rows.map((r) => r.v as string)] as const
      }),
    )
    return c.json({ ok: true, ...Object.fromEntries(entries) })
  })

  app.get('/checkin/respostas.csv', requireSession, async (c) => {
    const { where, params } = filtros(c.req.query())
    const { rows } = await pool.query(`SELECT ${COLUNAS} FROM checkins ${where} ORDER BY criado_em DESC`, params)
    /* Os campos <id>_outro saem junto da pergunta de origem: "Outro: texto". */
    const lista = [...perguntas.values()].filter((p) => !p.de)
    const fmt = (p: Pergunta, r: Record<string, unknown>) => {
      const v = r[p.id]
      if (Array.isArray(v)) return v.join(', ')
      if (typeof v !== 'string') return null
      const escrito = r[`${p.id}_outro`]
      if (p.outro && v === p.outro && typeof escrito === 'string' && escrito) return `${v}: ${escrito}`
      /* "@fulano" sairia como '@fulano: o CSV protege célula que começa com
         @ (fórmula no Excel). Sem o @, o perfil chega limpo. */
      if (p.formato === 'instagram') return v.replace(/^@+/, '')
      return v
    }

    const csv = toCsv(
      [
        'Início',
        'Concluído em',
        'Etapa',
        'LP',
        'Nome',
        ...lista.map((p) => p.curta ?? p.label),
        'Última pergunta respondida',
        'UTM Source',
        'UTM Medium',
        'UTM Campaign',
      ],
      rows.map((r) => [
        CSV_DATE.format(r.criado_em),
        r.concluido_em ? CSV_DATE.format(r.concluido_em) : null,
        r.etapa === 'completo' ? 'Concluído' : 'Parou no meio',
        r.lp ? r.lp.toUpperCase() : null,
        r.nome,
        ...lista.map((p) => fmt(p, r.respostas ?? {})),
        r.ultima_pergunta ? (perguntas.get(r.ultima_pergunta)?.curta ?? r.ultima_pergunta) : null,
        ...UTM_KEYS.map((key) => r[key]),
      ]),
    )

    const hoje = new Date().toISOString().slice(0, 10)
    return c.body(csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="check-in-20-funis-${hoje}.csv"`,
    })
  })

  return app
}
