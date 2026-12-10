import type { SupabaseClient } from '@supabase/supabase-js';
import { registrarLog } from '@/lib/logger';
import { aplicarPrecos, itemAvulsoDaSaida, numeroDaSaida, type SaidaAtacado } from '@/lib/atacado/saidas';
import {
  acharSaidaAbertaComAparelho,
  anexarFotoNaSaida,
  criarSaidaAtacado,
  eventoSaida,
  guardarFotoDeSaida,
  pastaDaSaida,
} from '@/lib/atacado/saidasServidor';
import {
  descricaoCurta,
  localizarAparelhoPeloImei,
  localizarPerfumeNoEstoque,
  mensagemJaSaiu,
  mensagemSaidaPendente,
  nomeCadastradoDoLojista,
  type AparelhoCandidato,
  type LeituraFotoSaida,
  type MotivoPendencia,
  type PerfumeCandidato,
} from '@/lib/atacado/saidaPeloGrupo';

/**
 * Foto no grupo de atacado -> saída de atacado aberta (o mesmo registro da tela "Saída de
 * atacado" do painel). Quem chama (o webhook) só reage ✅ ou manda o texto do problema.
 */

export interface FotoRecebida {
  base64: string;
  mime: string;
}

export interface EntradaSaidaPeloGrupo {
  supabase: SupabaseClient;
  lojaId: string;
  /** Nome escrito na legenda ("CL", "Gabriel GR"). */
  lojista: string;
  /** Preço da legenda ("CL 7k" -> 7000); 0 quando não veio. */
  preco: number;
  leitura: LeituraFotoSaida;
  /** Foto ainda não guardada (primeira tentativa) ou caminho de uma já guardada (pendência). */
  foto?: FotoRecebida | null;
  fotoCaminho?: string | null;
  /** Vendedor que postou (nome da equipe) — vira "entregue por". */
  quem: string;
  /** Confirmado com ✅ numa pendência: anota sem mexer no estoque. */
  anotarSemEstoque?: boolean;
}

export type ResultadoSaidaPeloGrupo =
  | { tipo: 'registrada'; saida: SaidaAtacado; descricao: string; semEstoque: boolean }
  | { tipo: 'foto_na_saida'; saida: SaidaAtacado; aviso?: string }
  | { tipo: 'pendente'; mensagem: string; motivo: MotivoPendencia; fotoCaminho: string | null }
  | { tipo: 'recusada'; mensagem: string };

const CAMPOS_APARELHO = 'id, loja_id, marca, modelo, capacidade, cor, imei, custo, quantidade, categoria, ativo, status, condicao, data_saida, motivo_saida, cliente';

async function lojistasCadastrados(supabase: SupabaseClient, lojaId: string): Promise<string[]> {
  const [devedores, compradores] = await Promise.all([
    supabase.from('lojistas_devedores').select('nome').eq('loja_id', lojaId).limit(500),
    supabase.from('compradores_frequentes').select('nome, tipo').eq('loja_id', lojaId).limit(500),
  ]);
  return [
    ...((devedores.data || []) as Array<{ nome?: string }>).map((l) => String(l.nome || '')),
    ...((compradores.data || []) as Array<{ nome?: string; tipo?: string }>).filter((c) => !c.tipo || c.tipo === 'lojista').map((c) => String(c.nome || '')),
  ].filter(Boolean);
}

function bufferDaFoto(foto: FotoRecebida): Buffer | null {
  const limpo = foto.base64.includes(';base64,') ? foto.base64.split(';base64,')[1] : foto.base64;
  try {
    const buf = Buffer.from(limpo, 'base64');
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

async function guardarFoto(supabase: SupabaseClient, pasta: string, foto?: FotoRecebida | null): Promise<string | null> {
  if (!foto?.base64) return null;
  const buf = bufferDaFoto(foto);
  return buf ? guardarFotoDeSaida(supabase, pasta, buf, foto.mime) : null;
}

async function logDaSaida(lojaId: string, quem: string, acao: string, detalhes: string, depois?: unknown) {
  await registrarLog({
    loja_id: lojaId,
    usuario_nome: quem,
    tipo_evento: 'estoque',
    acao,
    detalhes: detalhes.slice(0, 1500),
    valor_novo: depois,
  });
}

export async function registrarSaidaPelaFotoDoGrupo(e: EntradaSaidaPeloGrupo): Promise<ResultadoSaidaPeloGrupo> {
  const { supabase, lojaId, leitura, quem } = e;
  const preco = e.preco > 0 ? e.preco : 0;
  const lojista = nomeCadastradoDoLojista(e.lojista, await lojistasCadastrados(supabase, lojaId).catch(() => []));

  // Pendência: a foto fica guardada numa pasta de espera até alguém responder.
  const pendente = async (motivo: MotivoPendencia, quantos?: number): Promise<ResultadoSaidaPeloGrupo> => {
    const fotoCaminho = e.fotoCaminho || (await guardarFoto(supabase, `${lojaId}/atacado/pendentes`, e.foto));
    return { tipo: 'pendente', motivo, fotoCaminho, mensagem: mensagemSaidaPendente({ lojista, preco, leitura, motivo, quantos }) };
  };

  // Saída nova com aparelho do estoque ou item(ns) anotado(s), e a foto do post junto.
  const registrar = async (entrada: {
    aparelho?: AparelhoCandidato;
    avulso?: ReturnType<typeof itemAvulsoDaSaida>;
    avulsos?: ReturnType<typeof itemAvulsoDaSaida>[];
    /** Vai no histórico da saída (ex.: perfume em lote que precisa de baixa no painel). */
    nota?: string;
  }): Promise<ResultadoSaidaPeloGrupo> => {
    const listaAvulsos = entrada.avulsos?.length ? entrada.avulsos : entrada.avulso ? [entrada.avulso] : [];
    const r = await criarSaidaAtacado(supabase, {
      lojaId,
      lojista,
      aparelhos: entrada.aparelho ? [entrada.aparelho] : [],
      precos: entrada.aparelho ? { [entrada.aparelho.id]: preco } : {},
      avulsos: listaAvulsos,
      criadoPor: { id: null, nome: quem },
      complementoEvento: `(foto no grupo do WhatsApp)${entrada.nota ? ` · ${entrada.nota}` : ''}`,
    });
    if (!r.ok) return { tipo: 'recusada', mensagem: `⚠️ *Saída para ${lojista} não registrada:* ${r.erro}` };

    const caminho = e.fotoCaminho || (await guardarFoto(supabase, pastaDaSaida(lojaId, r.saida.id), e.foto));
    if (caminho) {
      await anexarFotoNaSaida(supabase, { lojaId, saidaId: r.saida.id, caminho, por: quem, detalhe: 'Foto do grupo do WhatsApp' });
    }
    const itensRegistrados = r.saida.itens || [];
    const item = itensRegistrados[0];
    const descricao =
      itensRegistrados.length > 1
        ? `${itensRegistrados.length} itens: ${itensRegistrados.map((i) => i.descricao).join(' + ')}`
        : `${item?.descricao || 'Item'}${item?.imei ? ` (IMEI ${item.imei})` : ''}`;
    await logDaSaida(
      lojaId,
      quem,
      'Saída de atacado registrada (WhatsApp)',
      `Saída #${numeroDaSaida(r.saida.id)} para ${lojista} pela foto no grupo: ${descricao}${preco > 0 ? ` · R$ ${preco.toFixed(2)}` : ' · sem preço'}${item?.semEstoque ? ' · anotada sem tirar do estoque' : ''}`,
      r.saida
    );
    return { tipo: 'registrada', saida: r.saida, descricao, semEstoque: Boolean(item?.semEstoque) };
  };

  // Múltiplos itens na mesma foto (ex: 1 capinha transparente + 1 película 3D na mesma mão):
  // registra cada item separadamente dentro da mesma saída de atacado.
  if (Array.isArray(leitura.itens) && leitura.itens.length > 0 && !leitura.imei) {
    const expandidos: Array<{ categoria: 'aparelho' | 'acessorio' | 'perfume'; descricao: string }> = [];
    for (const it of leitura.itens) {
      const cat = it.categoria === 'acessorio' || it.categoria === 'perfume' ? it.categoria : 'aparelho';
      const qtd = Math.max(1, Math.trunc(it.quantidade || 1));
      for (let k = 0; k < qtd; k++) {
        expandidos.push({ categoria: cat, descricao: it.descricao });
      }
    }
    if (expandidos.length >= 2) {
      const precoUnit = preco > 0 ? Number((preco / expandidos.length).toFixed(2)) : 0;
      const avulsos = expandidos.map((it, idx) => ({
        ...itemAvulsoDaSaida({
          descricao: it.descricao,
          preco:
            preco > 0 && idx === expandidos.length - 1
              ? Number((preco - precoUnit * (expandidos.length - 1)).toFixed(2))
              : precoUnit,
          categoria: it.categoria,
        }),
      }));
      return registrar({ avulsos });
    }
  }

  // Perfume: sai do estoque se estiver lá (unidade avulsa, pelo nome e tamanho); se não
  // estiver, a saída é registrada do mesmo jeito, anotada, sem perguntar nada no grupo.
  if (leitura.categoria === 'perfume' && !e.anotarSemEstoque) {
    const { data: perfumes, error: erroPerfumes } = await supabase
      .from('aparelhos')
      .select(CAMPOS_APARELHO)
      .eq('loja_id', lojaId)
      .eq('categoria', 'perfume')
      .limit(1000);
    if (erroPerfumes) throw erroPerfumes;
    const achado = localizarPerfumeNoEstoque((perfumes || []) as Array<AparelhoCandidato & PerfumeCandidato>, leitura.descricao);
    if (achado.status === 'no_estoque') return registrar({ aparelho: achado.perfume });
    const nota =
      achado.status === 'lote'
        ? `${descricaoCurta(achado.perfume)} está em lote no estoque: ajuste a quantidade no painel`
        : achado.status === 'ambiguo'
          ? `${achado.candidatos.length} perfumes parecidos no estoque: confira e dê a baixa no painel`
          : undefined;
    return registrar({
      avulso: itemAvulsoDaSaida({ descricao: leitura.descricao || 'Perfume (ver foto)', preco, categoria: 'perfume' }),
      nota,
    });
  }

  // Acessório, perfume (ou pendência confirmada com ✅): entra na saída sem mexer no estoque.
  if (leitura.categoria === 'acessorio' || leitura.categoria === 'perfume' || e.anotarSemEstoque) {
    const categoria = leitura.categoria === 'acessorio' || leitura.categoria === 'perfume' ? leitura.categoria : 'aparelho';
    const padrao = categoria === 'acessorio' ? 'Acessório (ver foto)' : categoria === 'perfume' ? 'Perfume (ver foto)' : 'Item da foto (ver foto)';
    return registrar({
      avulso: itemAvulsoDaSaida({ descricao: leitura.descricao || padrao, preco, imei: leitura.imei, categoria }),
    });
  }

  if (!leitura.imei) return pendente(leitura.categoria === 'outro' ? 'nao_identificado' : 'sem_imei');

  const final4 = leitura.imei.slice(-4);
  const { data: candidatos, error } = await supabase
    .from('aparelhos')
    .select(CAMPOS_APARELHO)
    .eq('loja_id', lojaId)
    .ilike('imei', `%${final4}`)
    .limit(30);
  if (error) throw error;

  const achado = localizarAparelhoPeloImei((candidatos || []) as AparelhoCandidato[], leitura.imei, leitura.modelo);
  if (achado.status === 'no_estoque') return registrar({ aparelho: achado.aparelho });
  if (achado.status === 'ambiguo') return pendente('ambiguo', achado.candidatos.length);
  if (achado.status === 'nao_encontrado' || achado.status === 'sem_imei') return pendente(achado.status);

  // Já saiu do estoque: se está numa saída aberta (registrada pelo painel ou por outra foto),
  // a foto vai para ela e, se a legenda trouxe preço e o item ainda não tinha, o preço também.
  const aberta = await acharSaidaAbertaComAparelho(supabase, lojaId, achado.aparelho.id);
  if (!aberta) return { tipo: 'recusada', mensagem: mensagemJaSaiu({ lojista, aparelho: achado.aparelho }) };

  const caminho = e.fotoCaminho || (await guardarFoto(supabase, pastaDaSaida(lojaId, aberta.id), e.foto));
  if (caminho) {
    await anexarFotoNaSaida(supabase, { lojaId, saidaId: aberta.id, caminho, por: quem, detalhe: 'Foto do grupo do WhatsApp' });
  }
  const item = aberta.itens.find((i) => i.aparelhoId === achado.aparelho.id);
  if (preco > 0 && item && !(Number(item.preco) > 0)) {
    const itens = aplicarPrecos(aberta.itens, { [item.aparelhoId]: preco });
    const { data: atual } = await supabase.from('saidas_atacado').select('eventos').eq('id', aberta.id).eq('loja_id', lojaId).maybeSingle();
    const eventos = [
      ...(Array.isArray(atual?.eventos) ? atual.eventos : aberta.eventos),
      eventoSaida('preco', quem, `${item.descricao}: R$ ${preco.toFixed(2).replace('.', ',')} (legenda da foto no grupo)`),
    ];
    await supabase.from('saidas_atacado').update({ itens, eventos }).eq('id', aberta.id).eq('loja_id', lojaId).eq('situacao', 'aberta');
  }
  await logDaSaida(lojaId, quem, 'Foto da saída de atacado (WhatsApp)', `Saída #${numeroDaSaida(aberta.id)} (${aberta.lojista_nome}): foto do grupo de ${descricaoCurta(achado.aparelho)}`);
  const outroLojista = nomeCadastradoDoLojista(aberta.lojista_nome, [lojista]) !== lojista;
  return {
    tipo: 'foto_na_saida',
    saida: aberta,
    ...(outroLojista
      ? {
          aviso:
            `⚠️ *${descricaoCurta(achado.aparelho)}* já está na saída #${numeroDaSaida(aberta.id)} para *${aberta.lojista_nome}*. ` +
            `Juntei a foto lá. Se o lojista certo é ${lojista}, ajuste no painel.`,
        }
      : {}),
  };
}
