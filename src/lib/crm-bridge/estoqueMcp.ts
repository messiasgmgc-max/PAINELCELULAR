import { buscarEstoqueBridge } from './queries';

function positivo(valor: unknown, max: number) {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 && valor <= max ? valor : undefined;
}

/** Implementação da ferramenta consultar_estoque, compartilhada pelo MCP e pelo WhatsApp. */
export function consultarEstoqueMcp(lojaId: string, args: Record<string, unknown>, limit = 15, categoria?: 'aparelho') {
  return buscarEstoqueBridge(lojaId, {
    q: typeof args.query === 'string' ? args.query.trim().slice(0, 100) : '',
    categoria,
    condicao: typeof args.condicao === 'string' && /^(novo|seminovo|usado)$/.test(args.condicao) ? args.condicao : undefined,
    maxPreco: positivo(args.max_preco, 1_000_000),
    bateriaMin: positivo(args.bateria_min, 100),
    bateriaExata: positivo(args.bateria_exata, 100),
    somenteDisponivel: true,
    limit,
  });
}
