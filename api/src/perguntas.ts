import { readFileSync } from 'node:fs'

export type Pergunta = {
  id: string
  curta?: string
  label: string
  tipo: 'texto' | 'opcao' | 'varias'
  formato?: string
  opcoes?: string[]
  /** A opção que abre um campo para escrever (a resposta escrita vai em <id>_outro). */
  outro?: string
  /** Opções que desmarcam as outras (ex.: "Nenhum"). */
  exclusivas?: string[]
  /** Só nos campos <id>_outro: o id da pergunta de origem. */
  de?: string
}

/* Texto livre tem teto: é o que a pessoa digita, e vai inteiro para o banco. */
export const TEXTO_MAX = 500
export const NOME_MAX = 120

/**
 * Lê o perguntas.json (o mesmo da página e do dash). Lido uma vez, na subida:
 * pergunta nova no arquivo pede deploy da API também, e o build.sh já faz os
 * dois. Arquivo quebrado derruba a subida, em vez de aceitar qualquer campo.
 */
export function carregaPerguntas(path: string): Map<string, Pergunta> {
  const json = JSON.parse(readFileSync(path, 'utf8')) as { perguntas?: Pergunta[] }
  const lista = json.perguntas ?? []
  const mapa = new Map<string, Pergunta>()

  for (const p of lista) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(p.id)) throw new Error(`perguntas.json: id inválido "${p.id}"`)
    if (mapa.has(p.id)) throw new Error(`perguntas.json: id repetido "${p.id}"`)
    if (!['texto', 'opcao', 'varias'].includes(p.tipo)) throw new Error(`perguntas.json: tipo inválido em "${p.id}"`)
    if (p.tipo !== 'texto' && !p.opcoes?.length) throw new Error(`perguntas.json: "${p.id}" sem opções`)
    if (p.outro && !p.opcoes?.includes(p.outro)) throw new Error(`perguntas.json: "${p.id}": "outro" fora das opções`)
    mapa.set(p.id, p)
  }
  /* O texto do "Outro" é gravado como um campo à parte, <id>_outro. */
  for (const p of [...mapa.values()]) {
    if (!p.outro) continue
    const id = `${p.id}_outro`
    if (mapa.has(id)) throw new Error(`perguntas.json: id repetido "${id}"`)
    mapa.set(id, { id, curta: `${p.curta ?? p.id} (outro)`, label: `${p.label} (outro)`, tipo: 'texto', de: p.id })
  }
  if (!mapa.size) throw new Error('perguntas.json: nenhuma pergunta')
  return mapa
}

/**
 * Confere uma resposta contra a definição da pergunta. Opção fora da lista é
 * recusada: o que entra no banco é sempre algo que a página ofereceu.
 */
export function validaResposta(p: Pergunta, valor: unknown): { ok: true; valor: string | string[] } | { ok: false; error: string } {
  if (p.tipo === 'texto') {
    if (typeof valor !== 'string') return { ok: false, error: 'valor inválido' }
    const texto = valor.trim()
    if (texto.length > TEXTO_MAX) return { ok: false, error: 'texto longo demais' }
    /* Número: só dígitos (o valor em reais, sem centavos). */
    if (p.formato === 'numero' && !/^\d{0,12}$/.test(texto)) return { ok: false, error: 'número inválido' }
    return { ok: true, valor: texto }
  }

  if (p.tipo === 'opcao') {
    if (typeof valor !== 'string' || !p.opcoes!.includes(valor)) return { ok: false, error: 'opção inválida' }
    return { ok: true, valor }
  }

  if (!Array.isArray(valor) || valor.some((v) => typeof v !== 'string' || !p.opcoes!.includes(v))) {
    return { ok: false, error: 'opção inválida' }
  }
  /* Na ordem da pergunta, sem repetição: a ordem do clique não importa. */
  return { ok: true, valor: p.opcoes!.filter((o) => valor.includes(o)) }
}
