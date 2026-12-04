/**
 * Pix "copia e cola" estático (BR Code, padrão EMV do Banco Central).
 *
 * Gera o texto que o cliente cola no app do banco ou lê pelo QR Code, já com o valor.
 * É um Pix estático: o dinheiro cai direto na chave da loja, sem intermediário, e o
 * sistema NÃO fica sabendo sozinho que foi pago (a baixa continua manual).
 */

export interface DadosPix {
  chave: string;
  valor?: number | null;
  /** Nome do recebedor (a loja). */
  nome: string;
  cidade?: string | null;
  /** Identificador que aparece no extrato de quem recebe (até 25 letras e números). */
  identificador?: string | null;
}

function campo(id: string, valor: string): string {
  return `${id}${String(valor.length).padStart(2, '0')}${valor}`;
}

/** Sem acentos nem símbolos, em maiúsculas, cortado no tamanho que o padrão aceita. */
export function textoPix(texto: string, tamanho: number): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, tamanho)
    .trim();
}

/** Chave no formato que o Pix espera: telefone com +55, CPF/CNPJ só com números, e-mail em minúsculas. */
export function normalizarChavePix(chave: string): string {
  const bruta = chave.trim();
  if (bruta.includes('@')) return bruta.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bruta)) return bruta.toLowerCase();
  if (bruta.startsWith('+')) return `+${bruta.replace(/\D/g, '')}`;
  const digitos = bruta.replace(/\D/g, '');
  const comMascaraDeTelefone = /[()]/.test(bruta) || /^\d{2} ?9?\d{4}-\d{4}$/.test(bruta);
  // 11 dígitos pode ser CPF ou celular: só trata como celular quando veio escrito como telefone.
  if (comMascaraDeTelefone && (digitos.length === 10 || digitos.length === 11)) return `+55${digitos}`;
  return digitos || bruta;
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como o padrão exige. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (let i = 0; i < texto.length; i += 1) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Texto do Pix copia e cola, ou null quando falta a chave. */
export function gerarPixCopiaECola(dados: DadosPix): string | null {
  const chave = normalizarChavePix(dados.chave || '');
  if (!chave) return null;

  const valor = Number(dados.valor);
  const identificador = (dados.identificador || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const partes = [
    campo('00', '01'),
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)),
    campo('52', '0000'),
    campo('53', '986'),
    Number.isFinite(valor) && valor > 0 ? campo('54', valor.toFixed(2)) : '',
    campo('58', 'BR'),
    campo('59', textoPix(dados.nome, 25) || 'LOJA'),
    campo('60', textoPix(dados.cidade || '', 15) || 'BRASIL'),
    campo('62', campo('05', identificador)),
    '6304',
  ].join('');
  return partes + crc16(partes);
}
