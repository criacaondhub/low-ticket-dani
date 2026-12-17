/* Marca de ordem de bytes do UTF-8, montada pelo código do caractere: escrita
   como o próprio caractere ela seria invisível no editor e sumiria numa
   edição qualquer. */
const BOM = String.fromCharCode(0xfeff)

/**
 * CSV no formato que o Excel em pt-BR abre direto: separador ";" (a vírgula
 * lá é decimal) e BOM no início (sem ele os acentos quebram).
 *
 * Célula que começa com = + - @ ganha um ' na frente: aberta no Excel, ela
 * viraria fórmula — e o nome do lead é texto livre digitado por qualquer um.
 */
export function toCsv(headers: string[], rows: (string | null)[][]) {
  const cell = (value: string | null) => {
    let text = value ?? ''
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }

  return BOM + [headers, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')
}
