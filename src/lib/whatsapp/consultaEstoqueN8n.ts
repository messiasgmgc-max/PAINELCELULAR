import { auditarN8n } from './auditoriaN8n';
import { supabaseAdmin as db } from '@/integrations/supabase/server';
import { consultarEstoqueMcp } from '@/lib/crm-bridge/estoqueMcp';
import { formatarEstoquePorAntiguidade, pediuEstoquePorAntiguidade } from '@/lib/estoque/antiguidadeWhatsapp';
import { gerarListaEstoqueWhatsApp } from '@/lib/estoque/listaWhatsapp';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';

export function pareceConsultaEstoque(texto: string, marcouBot: boolean) {
  const normal = texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  if (!normal || normal.startsWith('!') || normal.length > 350 || /\[vendido\]|\b(?:cliente|cpf|pagamento)\s*:/.test(normal)) return false;
  const estoque = /\b(iphone|samsung|xiaomi|celular|telefone|aparelho|estoque|bateria|disponivel|\d{2}\s*(?:pro|max|pm))\b/.test(normal);
  const pergunta = /\?|^(?:tem|teria|quanto|qual|quais|quantos|algum|alguma|consulta|confere|mostra|voces tem|a gente tem)\b|\b(?:em estoque|disponivel)\b/.test(normal);
  return pediuEstoquePorAntiguidade(normal) || (estoque && (marcouBot || pergunta));
}

function numeroCanonico(telefone: string) {
  const limpo = telefone.replace(/\D/g, '');
  const nacional = /^(?:55)?([1-9]{2})(9?)([6-9]\d{7})$/.exec(limpo);
  if (nacional) return '55' + nacional[1] + nacional[3];
  return limpo.length === 10 ? '55' + limpo : limpo;
}

export async function equipeAutorizadaParaConsulta(loja: string, telefone: string) {
  const [cadastro, equipe, permissoes] = await Promise.all([
    db.from('lojas').select('dono_whatsapp,plano_status').eq('id', loja).eq('ativo', true).maybeSingle(),
    db.from('tecnicos').select('telefone,whatsapp,whatsapp_2').eq('loja_id', loja).eq('ativo', true),
    db.from('whatsapp_permissoes').select('telefone,papel,ativo').eq('loja_id', loja),
  ]);
  if (cadastro.error || equipe.error || permissoes.error || !cadastro.data || !['ativo', 'vitalicio'].includes(cadastro.data.plano_status)) return false;
  const numero = numeroCanonico(telefone);
  const bate = (candidato: unknown) => typeof candidato === 'string' && numeroCanonico(candidato) === numero;
  const regras = permissoes.data.filter(p => bate(p.telefone));
  if (regras.length) return regras.some(p => p.ativo && ['owner', 'staff'].includes(p.papel));
  return bate(cadastro.data.dono_whatsapp) || equipe.data.some(p => [p.telefone, p.whatsapp, p.whatsapp_2].some(bate));
}

export async function consultarEstoquePeloN8n(loja: string, mensagem: string, nomeLoja: string): Promise<string | null | undefined> {
  const { data, error } = await db.from('whatsapp_atendimento_config').select('consultas_estoque').eq('loja_id', loja).maybeSingle();
  if (error || data?.consultas_estoque !== true) return undefined;
  const posVenda = process.env.N8N_POS_VENDA_URL;
  const token = process.env.N8N_POS_VENDA_TOKEN;
  try {
    if (pediuEstoquePorAntiguidade(mensagem)) {
      const aparelhos = await buscarTodasPaginas((de, ate) => db.from('aparelhos')
        .select('id, modelo, capacidade, cor, condicao, status, ativo, categoria, saude_bateria, dataCadastro')
        .eq('loja_id', loja)
        .or('ativo.is.null,ativo.eq.true')
        .order('id')
        .range(de, ate));
      return formatarEstoquePorAntiguidade(aparelhos, nomeLoja);
    }
    if (!posVenda || !token) return null;
    const url = new URL('phonecenter-consulta-estoque', posVenda);
    const texto = mensagem.replace(/https?:\/\/\S+|(?:\d[ .()+-]*){7,}/gi, '[ocultado]').slice(0, 350);
    const r = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-phonecenter-token': token },
      body: JSON.stringify({ texto }), cache: 'no-store', signal: AbortSignal.timeout(9000),
    });
    if (!r.ok) {
      await auditarN8n(loja, 'estoque', 'falha_n8n');
      return 'Não consegui consultar o estoque agora. Tenta novamente em instantes.';
    }
    const filtros = await r.json();
    if (filtros.acao === 'indisponivel') {
      await auditarN8n(loja, 'estoque', 'falha_n8n');
      return 'Não consegui consultar o estoque agora. Tenta novamente em instantes.';
    }
    if (filtros.acao !== 'consultar') return null;
    const acima = /(?:acima de|mais de|maior que)\s*(\d{1,3})\s*%/i.exec(texto);
    if (acima) {
      const minimo = Number(acima[1]) + 1;
      if (minimo > 100) return 'A saúde da bateria vai até 100%.';
      filtros.bateria_min = minimo;
      delete filtros.bateria_exata;
    }
    const itens = await consultarEstoqueMcp(loja, filtros, 7, 'aparelho');
    if (!itens.length) return 'Não encontrei aparelhos disponíveis com esses filtros no estoque da loja.';
    const lista = gerarListaEstoqueWhatsApp(itens.slice(0, 6).map(item => ({
      modelo: item.modelo,
      capacidade: item.capacidade,
      cor: item.cor,
      condicao: item.condicao,
      saude_bateria: item.saudeBateria,
      preco: item.preco,
      quantidade: item.quantidade,
    })), { nomeLoja, incluirCodigo: false, mostrarQuantidade: false, mostrarPrecoVarejo: true });
    return itens.length > 6 ? lista + '\n\n_Mostrando 6 opções. Para refinar, informe modelo, capacidade ou faixa de preço._' : lista;
  } catch {
    await auditarN8n(loja, 'estoque', 'falha_n8n');
    return 'Não consegui consultar o estoque agora. Tenta novamente em instantes.';
  }
}
