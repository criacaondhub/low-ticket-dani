import { hashPassword } from './auth.js'

/* Gera o hash da senha do painel (conteúdo do segredo
   lowticket_dash_password_hash — ver api/README.md).

   Lê a senha do stdin, e não de argumento, para ela não ficar no histórico
   do shell nem aparecer na lista de processos:
     printf %s "$SENHA" | node dist/hash-senha.js */

const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
const password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')

/* O painel fica aberto na internet, protegido só por esta senha. */
if (password.length < 12) {
  console.error('Senha curta demais: use pelo menos 12 caracteres.')
  process.exit(1)
}

console.log(await hashPassword(password))
