import { NextResponse } from 'next/server';
import { supabaseAdmin as db } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { lojaEfetiva, PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { estaNoEstoque } from '@/lib/estoque/ciclo';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { dataLocal, formaPagamento, type Pagamento } from '@/lib/operacao';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const responder = (dados: unknown, status = 200) => NextResponse.json(dados, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const acesso = await exigirAcesso(request, { lojaId: null, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const lojaId = lojaEfetiva(acesso.usuario, q.get('loja'));
  const area = q.get('area');
  const rede = area === 'estoque' && acesso.usuario.superAdmin && q.get('rede') === '1';
  if (!rede && (!lojaId || !uuid.test(lojaId))) return responder({ erro: 'Selecione uma loja válida.' }, 400);

  if (area === 'estoque' && q.get('rede') === '1' && !rede) return responder({ erro: 'Comparação entre lojas restrita ao administrador da plataforma.' }, 403);

  try {
    if (area === 'pix-cartao') {
      const mes = q.get('mes') || '';
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(mes)) return responder({ erro: 'Informe o mês.' }, 400);
      const inicio = mes + '-01T00:00:00-03:00';
      const [ano, numero] = mes.split('-').map(Number);
      const fim = new Date(Date.UTC(ano, numero, 1, 3)).toISOString();
      const vendas = await buscarTodasPaginas((de, ate) => db.from('vendas')
        .select('id,dataPagamento,status,ativo,cancelada_em,metodo,pagamentos,valor,valorPago,taxa_cartao')
        .eq('loja_id', lojaId!).gte('dataPagamento', inicio).lt('dataPagamento', fim).order('id').range(de, ate));
      const pagamentos: Pagamento[] = [];
      for (const v of vendas) {
        if (vendaCancelada(v)) continue;
        const itens = Array.isArray(v.pagamentos) && v.pagamentos.length ? v.pagamentos : [{ metodo: v.metodo, valor: v.valorPago ?? (v.status === 'pago' ? v.valor : 0) }];
        const quantidadeCartoes = itens.filter(p => formaPagamento(p.metodo) === 'cartao').length;
        itens.forEach((p, i) => {
          const forma = formaPagamento(p.metodo);
          const bruto = Math.round(Number(p.valor) * 100);
          if (forma && Number.isSafeInteger(bruto) && bruto > 0) pagamentos.push({
            id: v.id + ':' + i, data: dataLocal(v.dataPagamento), forma, bruto,
            taxaEsperada: forma === 'cartao' && quantidadeCartoes === 1 && Number(v.taxa_cartao) > 0
              ? Math.round(Number(v.taxa_cartao) * 100) : undefined,
          });
        });
      }
      return responder({ pagamentos });
    }

    if (area === 'imei') {
      const imei = (q.get('imei') || '').trim();
      if (!/^(\d{4}|\d{15})$/.test(imei)) return responder({ erro: 'Informe o IMEI de 15 dígitos ou seu final de quatro dígitos.' }, 400);
      const consulta = db.from('aparelhos').select('id,modelo,marca,capacidade,cor,imei,status,condicao,dataCadastro,data_saida,saude_bateria')
        .eq('loja_id', lojaId!).order('dataCadastro', { ascending: false }).limit(51);
      const { data: aparelhos, error } = await (imei.length === 4 ? consulta.like('imei', '%' + imei) : consulta.eq('imei', imei));
      if (error) throw error;
      const selecionado = q.get('aparelho');
      const ap = aparelhos.find(a => a.id === selecionado) || (aparelhos.length === 1 ? aparelhos[0] : null);
      if (!ap) return responder({ aparelhos: aparelhos.slice(0, 50), limitado: aparelhos.length > 50 });
      const [movimentos, ordens, vendas, upgrades] = await Promise.all([
        buscarTodasPaginas((de, ate) => db.from('movimentacoes_estoque').select('id,tipo,origem,created_at,observacao').eq('loja_id', lojaId!).eq('aparelho_id', ap.id).order('created_at', { ascending: false }).order('id').range(de, ate)),
        buscarTodasPaginas((de, ate) => db.from('ordens_servico').select('id,numeroOS,status,dataEntrada,dataConclusao').eq('loja_id', lojaId!).eq('aparelhoId', ap.id).order('id').range(de, ate)),
        buscarTodasPaginas((de, ate) => db.from('vendas').select('id,dataPagamento,status,itens,anexos').eq('loja_id', lojaId!).contains('itens', JSON.stringify([{ aparelhoId: ap.id }])).order('id').range(de, ate)),
        buscarTodasPaginas((de, ate) => db.from('fila_upgrades').select('id,venda_id,estado,criado_em').eq('loja_id', lojaId!).eq('aparelho_id', ap.id).order('id').range(de, ate)),
      ]);
      return responder({ aparelhos, aparelho: ap, movimentos, ordens, upgrades, vendas: vendas.map(v => ({
        id: v.id, data: v.dataPagamento, status: v.status, anexos: Array.isArray(v.anexos) ? v.anexos.length : 0,
      })) });
    }

    if (area === 'estoque') {
      const desde = new Date(Date.now() - 30 * 86400000).toISOString();
      const [aparelhos, saidas] = await Promise.all([
        buscarTodasPaginas((de, ate) => {
          const query = db.from('aparelhos').select('id,loja_id,modelo,capacidade,condicao,dataCadastro,ativo,status,quantidade').eq('categoria','aparelho').order('id').range(de, ate);
          return rede ? query : query.eq('loja_id', lojaId!);
        }),
        buscarTodasPaginas((de, ate) => {
          const query = db.from('movimentacoes_estoque').select('id,loja_id,aparelho_id').eq('tipo','venda').gte('created_at', desde).order('id').range(de, ate);
          return rede ? query : query.eq('loja_id', lojaId!);
        }),
      ]);
      const lojas = await db.from('lojas').select('id,nome').eq('ativo', true);
      if (lojas.error) throw lojas.error;
      const nomes = new Map(lojas.data.map(l => [l.id, l.nome]));
      const chave = (a: (typeof aparelhos)[number]) => [a.modelo, a.capacidade, a.condicao].map(v => String(v || '').trim().toLowerCase()).join(' / ');
      const agrupado = new Map<string, { loja: string; lojaId: string; modelo: string; disponiveis: number; parados: number; vendas: number }>();
      const obter = (id: string, modelo: string) => {
        const k = id + ':' + modelo;
        if (!agrupado.has(k)) agrupado.set(k, { loja: nomes.get(id) || 'Loja', lojaId: id, modelo, disponiveis: 0, parados: 0, vendas: 0 });
        return agrupado.get(k)!;
      };
      const catalogo = new Map(aparelhos.map(a => [a.id, a]));
      for (const a of aparelhos) if (nomes.has(a.loja_id) && estaNoEstoque(a) && a.status !== 'reservado') {
        const linha = obter(a.loja_id, chave(a));
        const qtd = Math.max(1, Number(a.quantidade) || 1);
        linha.disponiveis += qtd;
        if (a.dataCadastro && Date.parse(a.dataCadastro) < Date.parse(desde)) linha.parados += qtd;
      }
      for (const s of saidas) {
        const ap = s.aparelho_id && catalogo.get(s.aparelho_id);
        if (ap && nomes.has(s.loja_id)) obter(s.loja_id, chave(ap)).vendas++;
      }
      const linhas = [...agrupado.values()].sort((a,b) => b.parados - a.parados || b.vendas - a.vendas);
      const sugestoes = [];
      if (rede) for (const origem of linhas.filter(l => l.parados > 0 && l.vendas === 0)) {
        const destino = linhas.find(l => l.lojaId !== origem.lojaId && l.modelo === origem.modelo && l.vendas > 0 && l.disponiveis === 0);
        if (destino) sugestoes.push({ modelo: origem.modelo, de: origem.loja, para: destino.loja, quantidade: Math.min(origem.parados, destino.vendas) });
      }
      return responder({ linhas, sugestoes });
    }
    return responder({ erro: 'Área inválida.' }, 400);
  } catch (e) {
    console.error('[Operação] Falha na consulta', e);
    return responder({ erro: 'Não foi possível consultar os dados.' }, 500);
  }
}
