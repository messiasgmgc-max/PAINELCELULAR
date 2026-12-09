/**
 * Teste das mensagens "com opções para clicar" da Evolution API (comando !testebotoes).
 * Envia os três formatos — botões, lista e enquete — e devolve o que a Evolution respondeu
 * em cada um, para descobrir quais chegam de verdade no WhatsApp conectado por QR code.
 */

export const PREFIXO_CLIQUE_TESTE = 'teste-opcao-';

export type FormatoOpcoes = 'botoes' | 'lista' | 'enquete';

export interface EnvioDeTeste {
  formato: FormatoOpcoes;
  rotulo: string;
  caminho: string;
  corpo: Record<string, unknown>;
}

export function montarEnviosDeTeste(numero: string): EnvioDeTeste[] {
  return [
    {
      formato: 'botoes',
      rotulo: 'Botões',
      caminho: '/message/sendButtons',
      corpo: {
        number: numero,
        title: 'Teste de botões',
        description: 'Toque em um dos botões abaixo.',
        footer: 'Phone Center',
        buttons: [
          { type: 'reply', displayText: 'Opção 1', id: `${PREFIXO_CLIQUE_TESTE}botao-1` },
          { type: 'reply', displayText: 'Opção 2', id: `${PREFIXO_CLIQUE_TESTE}botao-2` },
          { type: 'reply', displayText: 'Opção 3', id: `${PREFIXO_CLIQUE_TESTE}botao-3` },
        ],
      },
    },
    {
      formato: 'lista',
      rotulo: 'Lista',
      caminho: '/message/sendList',
      corpo: {
        number: numero,
        title: 'Teste de lista',
        description: 'Abra a lista e escolha um item.',
        buttonText: 'Ver opções',
        footerText: 'Phone Center',
        sections: [
          {
            title: 'Opções',
            rows: [
              { title: 'Item 1', description: 'Primeiro item', rowId: `${PREFIXO_CLIQUE_TESTE}lista-1` },
              { title: 'Item 2', description: 'Segundo item', rowId: `${PREFIXO_CLIQUE_TESTE}lista-2` },
            ],
          },
        ],
      },
    },
    {
      formato: 'enquete',
      rotulo: 'Enquete',
      caminho: '/message/sendPoll',
      corpo: {
        number: numero,
        name: 'Teste de enquete: qual opção?',
        selectableCount: 1,
        values: ['Opção 1', 'Opção 2', 'Opção 3'],
      },
    },
  ];
}

export interface ResultadoEnvioDeTeste {
  formato: FormatoOpcoes;
  rotulo: string;
  ok: boolean;
  status: number | null;
  detalhe: string;
}

export async function executarTesteDeOpcoes(
  cfg: { url: string; apiKey: string; instancia: string },
  numero: string,
  fetchFn: typeof fetch = fetch
): Promise<ResultadoEnvioDeTeste[]> {
  const resultados: ResultadoEnvioDeTeste[] = [];
  for (const envio of montarEnviosDeTeste(numero)) {
    try {
      const res = await fetchFn(`${cfg.url}${envio.caminho}/${cfg.instancia}`, {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', apikey: cfg.apiKey },
        body: JSON.stringify(envio.corpo),
      });
      const texto = res.ok ? '' : (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
      resultados.push({ formato: envio.formato, rotulo: envio.rotulo, ok: res.ok, status: res.status, detalhe: texto });
    } catch (err) {
      resultados.push({
        formato: envio.formato,
        rotulo: envio.rotulo,
        ok: false,
        status: null,
        detalhe: err instanceof Error ? err.message.slice(0, 160) : 'falha de rede',
      });
    }
  }
  return resultados;
}

export function resumoDoTeste(resultados: ResultadoEnvioDeTeste[]): string {
  const linhas = resultados.map((r) =>
    r.ok
      ? `✅ ${r.rotulo}: a Evolution aceitou (HTTP ${r.status})`
      : `❌ ${r.rotulo}: recusado (${r.status ? `HTTP ${r.status}` : 'sem resposta'})${r.detalhe ? ` — ${r.detalhe}` : ''}`
  );
  return (
    `🧪 *Teste de opções para clicar*\n\n${linhas.join('\n')}\n\n` +
    `"Aceitou" só quer dizer que a Evolution enviou. Vale o que apareceu aqui em cima na conversa: ` +
    `o que não apareceu, o WhatsApp bloqueou. Toque nas opções que chegaram; eu aviso quando receber o clique.`
  );
}

/** Texto do clique de teste ("teste-opcao-botao-2") → "botão 2"; null se não for um clique de teste. */
export function descreverCliqueDeTeste(texto: string): string | null {
  const m = texto.trim().toLowerCase().match(/^teste-opcao-(botao|lista)-(\d+)$/);
  if (!m) return null;
  return `${m[1] === 'botao' ? 'botão' : 'item da lista'} ${m[2]}`;
}
