export type Forma = 'pix' | 'cartao';
export type Pagamento = { id: string; data: string; forma: Forma; bruto: number; taxaEsperada?: number };
export type Extrato = { linha: number; data: string; forma: Forma; bruto: number; taxa: number; liquido: number };

export function formaPagamento(metodo: unknown): Forma | null {
  const texto = String(metodo || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  if (texto === 'pix' || texto.startsWith('pix_')) return 'pix';
  return /cartao|credit|debit/.test(texto) ? 'cartao' : null;
}

export function dataLocal(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const data = new Date(iso);
  return Number.isNaN(data.valueOf()) ? '' : new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(data);
}

export function lerExtrato(texto: string): Extrato[] {
  const linhas = texto.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (linhas.length < 2 || linhas[0].trim().toLowerCase() !== 'data;forma;bruto;taxa;liquido') {
    throw new Error('Use o cabeçalho data;forma;bruto;taxa;liquido.');
  }
  const centavos = (valor: string) => {
    const v = valor.trim().replace(/^"|"$/g, '');
    if (!/^\d+(?:[,.]\d{1,2})?$/.test(v)) return NaN;
    const n = Math.round(Number(v.replace(',', '.')) * 100);
    return Number.isSafeInteger(n) ? n : NaN;
  };
  return linhas.slice(1).flatMap((linha, i) => {
    if (!linha.trim()) return [];
    const [dia, metodo, valor, desconto, credito, ...extras] = linha.split(';');
    const data = dia?.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
    const forma = formaPagamento(metodo);
    const bruto = centavos(valor || '');
    const taxa = centavos(desconto || '');
    const liquido = centavos(credito || '');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(data) ? new Date(data + 'T00:00:00Z') : null;
    if (extras.length || !d || Number.isNaN(d.valueOf()) || d.toISOString().slice(0, 10) !== data
      || !forma || !(bruto > 0) || taxa + liquido !== bruto) {
      throw new Error('Linha ' + (i + 2) + ' inválida. Confira a data, a forma e se bruto menos taxa é igual ao líquido.');
    }
    return [{ linha: i + 2, data, forma, bruto, taxa, liquido }];
  });
}

export function conciliar(pagamentos: Pagamento[], extratos: Extrato[]) {
  const chave = (p: Pagamento | Extrato) => [p.data, p.forma, p.bruto].join(':');
  const porChave = new Map<string, Pagamento[]>();
  const ocorrencias = new Map<string, number>();
  for (const p of pagamentos) {
    const k = chave(p);
    porChave.set(k, [...(porChave.get(k) || []), p]);
  }
  for (const e of extratos) ocorrencias.set(chave(e), (ocorrencias.get(chave(e)) || 0) + 1);
  const conciliados = new Set<string>();
  const linhas = extratos.map(e => {
    const k = chave(e);
    const candidatos = porChave.get(k) || [];
    const venda = candidatos.length === 1 && ocorrencias.get(k) === 1 ? candidatos[0] : null;
    if (venda) conciliados.add(venda.id);
    const diferencaTaxa = venda?.taxaEsperada === undefined ? null : e.taxa - venda.taxaEsperada;
    return {
      ...e, venda: venda?.id || null, diferencaTaxa,
      status: venda ? (diferencaTaxa ? 'Taxa divergente' : 'Correspondência única') : candidatos.length ? 'Ambíguo' : 'Sem venda correspondente',
    };
  });
  return { linhas, semExtrato: pagamentos.filter(p => !conciliados.has(p.id)) };
}
