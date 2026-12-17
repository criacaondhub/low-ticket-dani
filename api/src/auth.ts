import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const KEY_LENGTH = 64

function scryptAsync(password: string, salt: Buffer, length: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, length, (err, key) => (err ? reject(err) : resolve(key))),
  )
}

/** Formato guardado no segredo: scrypt$<salt hex>$<hash hex>. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const hash = await scryptAsync(password, salt, KEY_LENGTH)
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, saltHex, hashHex] = stored.split('$')
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false

  const expected = Buffer.from(hashHex, 'hex')
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length)
  return timingSafeEqual(actual, expected)
}

/* Compara sem vazar, pelo tempo de resposta, quantos caracteres bateram. O
   hash antes iguala os tamanhos, que o timingSafeEqual exige. */
export function safeEqual(a: string, b: string) {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(a), digest(b))
}

/**
 * Limite de tentativas por chave (IP) numa janela fixa, em memória.
 *
 * Por isso a API roda com uma réplica só: com duas, cada uma contaria à
 * parte e o limite real dobraria.
 */
export function rateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>()

  return {
    /** Registra uma tentativa. true = passou do limite. */
    hit(key: string) {
      const now = Date.now()

      /* Faxina ocasional para o mapa não crescer sem fim. */
      if (hits.size > 10_000) {
        for (const [k, entry] of hits) if (entry.reset <= now) hits.delete(k)
      }

      let entry = hits.get(key)
      if (!entry || entry.reset <= now) {
        entry = { count: 0, reset: now + windowMs }
        hits.set(key, entry)
      }

      entry.count += 1
      return entry.count > max
    },
    reset(key: string) {
      hits.delete(key)
    },
  }
}
