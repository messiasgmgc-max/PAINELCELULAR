import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeNaLoja } from '../financeiro/regras';
import { numeroSeguro } from '../dashboard/resumo';
import {
  cobrarAutomaticamenteHoje,
  mensagemCobranca,
  tipoCobranca,
  valorAtualizado,
  type ContratoCrediario,
  type ParcelaCrediario,
  type TipoCobranca,
} from './regras';

/**
 * Envio das cobranças do crediário pelo WhatsApp da loja (só servidor).
 *
 * `enviar` vem por parâmetro (enviarTextoWhatsApp nas rotas) para o fluxo ser
 * testável sem a Evolution API. Cada parcela enviada grava ultima_cobranca_em,
 * o que impede a rotina automática de repetir a mensagem no mesmo dia.
 */

export type Enviar = (params: { lojaId: string; telefone: string; texto: string }) => Promise<{ success: boolean; error?: string }>;

export interface ResultadoCobranca {
  parcelaId: string;
  cliente: string;
  tipo: TipoCobranca | null;
  enviado: boolean;
  erro?: string;
}

interface LojaCobranca {
  id: string;
  nome: string | null;
  chave_pix?: string | null;
  chave_pix_cobranca?: string | null;
}

const PAUSA_ENTRE_ENVIOS_MS = 1200;

function pausar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function enviarCobrancas(
  supabase: SupabaseClient,
  enviar: Enviar,
  opcoes: {
    parcelas: ParcelaCrediario[];
    /** true: só as parcelas que a régua automática manda hoje, de contratos com cobrança automática. */
    automatica: boolean;
    hoje?: string;
    pausaMs?: number;
    /** Teto de mensagens nesta execução; o que sobrar fica para a próxima. */
    maximoEnvios?: number;
  }
): Promise<ResultadoCobranca[]> {
  const hoje = opcoes.hoje || hojeNaLoja();
  const parcelas = opcoes.parcelas;
  if (parcelas.length === 0) return [];

  const contratoIds = [...new Set(parcelas.map((p) => p.contrato_id))];
  const lojaIds = [...new Set(parcelas.map((p) => p.loja_id))];
  const [contratosRes, lojasRes] = await Promise.all([
    supabase.from('crediario_contratos').select('*').in('id', contratoIds),
    supabase.from('lojas').select('id, nome, chave_pix, chave_pix_cobranca').in('id', lojaIds),
  ]);
  if (contratosRes.error) throw new Error(`Falha ao ler os contratos: ${contratosRes.error.message}`);
  if (lojasRes.error) throw new Error(`Falha ao ler as lojas: ${lojasRes.error.message}`);

  const contratos = new Map(((contratosRes.data || []) as ContratoCrediario[]).map((c) => [c.id, c]));
  const lojas = new Map(((lojasRes.data || []) as LojaCobranca[]).map((l) => [l.id, l]));

  const resultados: ResultadoCobranca[] = [];
  let enviados = 0;
  for (const p of parcelas) {
    if (opcoes.maximoEnvios !== undefined && enviados >= opcoes.maximoEnvios) break;
    const contrato = contratos.get(p.contrato_id);
    const loja = lojas.get(p.loja_id);
    const base = { parcelaId: p.id, cliente: contrato?.cliente_nome || '' };

    if (!contrato || !loja || contrato.loja_id !== p.loja_id) {
      resultados.push({ ...base, tipo: null, enviado: false, erro: 'Contrato não encontrado.' });
      continue;
    }
    if (contrato.status !== 'ativo') {
      resultados.push({ ...base, tipo: null, enviado: false, erro: 'Contrato não está ativo.' });
      continue;
    }
    if (opcoes.automatica && !contrato.cobranca_automatica) continue;

    const tipo = opcoes.automatica ? cobrarAutomaticamenteHoje(p, hoje) : tipoCobranca(p, hoje);
    if (!tipo) {
      if (!opcoes.automatica) resultados.push({ ...base, tipo: null, enviado: false, erro: 'Parcela já paga.' });
      continue;
    }
    if (!contrato.cliente_telefone.trim()) {
      resultados.push({ ...base, tipo, enviado: false, erro: 'Cliente sem telefone.' });
      continue;
    }

    const texto = mensagemCobranca({
      tipo,
      clienteNome: contrato.cliente_nome,
      nomeLoja: loja.nome || 'nossa loja',
      numero: p.numero,
      totalParcelas: contrato.parcelas,
      valor: numeroSeguro(p.valor),
      vencimento: p.vencimento,
      encargos: valorAtualizado(p, contrato, hoje),
      chavePix: loja.chave_pix_cobranca || loja.chave_pix || null,
    });

    if (enviados > 0) await pausar(opcoes.pausaMs ?? PAUSA_ENTRE_ENVIOS_MS);
    let envio: { success: boolean; error?: string };
    try {
      envio = await enviar({ lojaId: p.loja_id, telefone: contrato.cliente_telefone, texto });
    } catch (err) {
      envio = { success: false, error: err instanceof Error ? err.message : 'Falha no envio.' };
    }
    enviados += 1;

    if (envio.success) {
      await supabase
        .from('crediario_parcelas')
        .update({ ultima_cobranca_em: hoje, cobrancas: (Number(p.cobrancas) || 0) + 1 })
        .eq('id', p.id)
        .eq('loja_id', p.loja_id);
    }
    resultados.push({ ...base, tipo, enviado: envio.success, erro: envio.success ? undefined : envio.error || 'Falha no envio.' });
  }
  return resultados;
}
