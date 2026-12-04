import type { SupabaseClient } from '@supabase/supabase-js';
import { estaNoEstoque, patchSaida, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque, registrarEntradaEstoque, gerarLoteId } from '@/lib/estoque/movimentacoes';
import { notificarEntradaGrupoEntradas } from '@/lib/whatsapp/notificarEntradaEstoque';
import { gerarCodigoEtiqueta } from '@/lib/pdv/cadastroRapido';
import { precosPeloCusto } from '@/lib/estoque/precificacao';
import { parseTextoEntradaAparelhos, extrairDataEntradaEstoque, ItemEntradaDetectado, normalizarNomeModelo, obterEmojiDaCor, ehRelatorioOuConferencia } from '../entradaInteligente';
import { obterDataAtualBrasiliaIso } from '@/lib/vendas/parseVendaTexto';
import { extrairCorDeTexto } from '@/lib/vendas/parseVendaTexto';
import { melhorOuAmbiguo, ranquear } from '../matching';
import {
  Capability,
  descreverAparelho,
  moeda,
  numero,
  texto,
} from './core';

/** Colunas seguras para exibir um aparelho no WhatsApp. */
const COLUNAS_APARELHO = 'id, marca, modelo, capacidade, cor, imei, codigo, preco, custo, condicao, status, ativo';

/** ativo=true não basta: há registros ativos com status 'vendido'/'baixado' (inconsistência antiga). */
const noEstoque = (aparelho: Record<string, unknown>) => estaNoEstoque(aparelho as EstadoCicloAparelho);

/**
 * `condicao` é estado físico e nunca recebe 'vendido' (isso é `status`).
 * Descarta o valor quando a IA ou o usuário o mandam como condição.
 */
function condicaoFisica(valor: string): string {
  return valor.trim().toLowerCase() === 'vendido' ? '' : valor;
}

/**
 * Localiza UM aparelho a partir de identificadores livres (imei, código ou
 * modelo). Retorna a lista de candidatos para que a capacidade possa pedir
 * desambiguação em vez de alterar vários registros de uma vez.
 */
async function localizarAparelhos(
  supabase: SupabaseClient,
  lojaId: string,
  identificador: string,
  imei?: string
) {
  // IMEI e código são identificadores exatos: resolvem sem ambiguidade.
  if (imei) {
    const { data } = await supabase
      .from('aparelhos')
      .select(COLUNAS_APARELHO)
      .eq('loja_id', lojaId)
      .eq('ativo', true)
      .eq('imei', imei)
      .limit(5);
    return ((data || []) as Record<string, unknown>[]).filter(noEstoque);
  }

  if (/^\d{6,}$/.test(identificador)) {
    const { data } = await supabase
      .from('aparelhos')
      .select(COLUNAS_APARELHO)
      .eq('loja_id', lojaId)
      .eq('ativo', true)
      .or(`imei.eq.${identificador},codigo.eq.${identificador}`)
      .limit(5);
    return ((data || []) as Record<string, unknown>[]).filter(noEstoque);
  }

  // Para texto livre, um ilike erra em "15pm", "13pro" e erro de digitação.
  // Traz o estoque e ranqueia com o casamento tolerante.
  const { data } = await supabase
    .from('aparelhos')
    .select(COLUNAS_APARELHO)
    .eq('loja_id', lojaId)
    .eq('ativo', true)
    .limit(400);

  const itens = ((data || []) as Record<string, unknown>[]).filter(noEstoque);
  const ranking = ranquear(identificador, itens, descreverAparelho);
  const { escolhido, ambiguos } = melhorOuAmbiguo(ranking);

  if (escolhido) return [escolhido];
  if (ambiguos.length > 0) return ambiguos.slice(0, 10);
  return [];
}

function listarCandidatos(itens: Record<string, unknown>[]): string {
  return itens
    .map((ap, i) => `${i + 1}. ${descreverAparelho(ap)} — ${moeda(Number(ap.preco || 0))}${ap.imei ? ` | IMEI ${ap.imei}` : ''}`)
    .join('\n');
}

export const capabilitiesEstoque: Capability[] = [
  {
    action: 'list_estoque',
    titulo: 'Consultar estoque',
    descricao: 'Listar ou buscar aparelhos disponíveis no estoque',
    recurso: 'estoque',
    papeis: ['owner', 'staff', 'motoboy'],
    escrita: false,
    atalho: '!estoque',
    parametros: [
      { nome: 'termo', descricao: 'modelo ou texto buscado (opcional)' },
    ],
    exemplos: ['"tem iphone 13?" -> {"termo": "iphone 13"}', '"me manda o estoque" -> {}'],
    async executar(ctx, params) {
      const termo = texto(params, 'termo', 'modelo', 'aparelho', 'busca');

      // A consulta natural multi-loja continua no route.ts; reaproveitamos.
      if (ctx.delegates?.listarEstoque) {
        const resposta = await ctx.delegates.listarEstoque(termo);
        if (resposta) return resposta;
      }

      const { data } = await ctx.supabase
        .from('aparelhos')
        .select(COLUNAS_APARELHO)
        .eq('loja_id', ctx.lojaId)
        .eq('ativo', true)
        .order('modelo')
        .limit(termo ? 400 : 30);

      let itens = ((data || []) as Record<string, unknown>[]).filter(noEstoque);
      if (termo) {
        itens = ranquear(termo, itens, descreverAparelho).slice(0, 30).map((c) => c.item);
      }

      if (itens.length === 0) {
        return termo
          ? `📦 Nenhum aparelho encontrado para *${termo}*.`
          : '📦 Nenhum aparelho disponível no estoque no momento.';
      }

      const linhas = itens
        .map((ap) => `• ${descreverAparelho(ap)} — ${moeda(Number(ap.preco || 0))}`)
        .join('\n');
      return `📦 *Estoque${termo ? ` — ${termo}` : ''}* (${itens.length}):\n\n${linhas}`;
    },
  },

  {
    action: 'create_aparelho',
    titulo: 'Cadastrar aparelho',
    descricao: 'Cadastrar um novo aparelho no estoque',
    recurso: 'estoque',
    papeis: ['owner', 'staff'],
    escrita: true,
    atalho: '!cadastrar',
    parametros: [
      { nome: 'modelo', descricao: 'modelo do aparelho', obrigatorio: true },
      { nome: 'preco', descricao: 'preço de venda', obrigatorio: true },
      { nome: 'marca', descricao: 'marca (padrão Apple)' },
      { nome: 'capacidade', descricao: 'capacidade, ex 128gb' },
      { nome: 'cor', descricao: 'cor' },
      { nome: 'imei', descricao: 'IMEI' },
      { nome: 'custo', descricao: 'custo de aquisição' },
      { nome: 'condicao', descricao: 'novo | seminovo | usado' },
      { nome: 'observacoes', descricao: 'observação do aparelho (opcional)' },
    ],
    exemplos: [
      '"cadastra um iphone 12 128gb preto por 1800" -> {"marca":"Apple","modelo":"iPhone 12","capacidade":"128gb","cor":"preto","preco":1800}',
    ],
    async executar(ctx, params) {
      const modeloBruto = texto(params, 'modelo', 'aparelho');
      const preco = numero(params, 'preco', 'valor');

      if (!modeloBruto) return '⚠️ Qual é o modelo do aparelho a cadastrar?';
      if (preco <= 0) return `⚠️ Qual é o preço de venda do *${modeloBruto}*?`;

      const corInformada = texto(params, 'cor');
      const corExtraida = extrairCorDeTexto(corInformada) || extrairCorDeTexto(modeloBruto);
      const cor = corExtraida || corInformada || null;

      let modLimpo = modeloBruto;
      if (cor) {
        modLimpo = modLimpo
          .replace(new RegExp(`\\b${cor}\\b`, 'gi'), '')
          .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }
      const norm = normalizarNomeModelo(modLimpo || modeloBruto);
      const modelo = norm.modelo;

      const imei = texto(params, 'imei');

      if (imei) {
        const { data: existente } = await ctx.supabase
          .from('aparelhos')
          .select('id, modelo')
          .eq('loja_id', ctx.lojaId)
          .eq('imei', imei)
          .eq('ativo', true)
          .maybeSingle();
        if (existente) {
          return `⚠️ Já existe um aparelho ativo com o IMEI *${imei}* (${existente.modelo}). Cadastro cancelado para não duplicar.`;
        }
      }

      const registro = {
        loja_id: ctx.lojaId,
        marca: texto(params, 'marca') || 'Apple',
        modelo,
        capacidade: texto(params, 'capacidade') || null,
        cor: cor || null,
        preco,
        custo: numero(params, 'custo') || 0,
        imei: imei || null,
        condicao: condicaoFisica(texto(params, 'condicao')) || 'seminovo',
        status: 'disponivel',
        ativo: true,
        dataCadastro: new Date().toISOString(),
        observacoes: texto(params, 'observacoes', 'observacao', 'obs') || null,
      };

      // estoque-guard: auditado
      const { data: inserido, error } = await ctx.supabase.from('aparelhos').insert(registro).select('id, loja_id, ativo, status, condicao').single();
      if (error) throw error;

      const entrada = await registrarEntradaEstoque(ctx.supabase, {
        aparelhos: inserido ? [inserido] : [],
        origem: 'bot_whatsapp',
        lojaId: ctx.lojaId,
        usuarioNome: ctx.pushName,
        observacao: 'Cadastro via WhatsApp',
      });
      if (!entrada.auditoriaRegistrada) {
        console.warn('[Estoque] Aparelho cadastrado via WhatsApp sem auditoria completa:', entrada.erroAuditoria);
      }

      const notifGrupo = await notificarEntradaGrupoEntradas({
        supabase: ctx.supabase,
        lojaId: ctx.lojaId,
        itens: [
          {
            marca: registro.marca,
            modelo: registro.modelo,
            capacidade: registro.capacidade,
            cor: registro.cor,
            imei: registro.imei,
            custo: registro.custo,
            preco: registro.preco,
            condicao: registro.condicao,
          },
        ],
        usuarioNome: ctx.pushName || 'Equipe',
        origemIsGroup: ctx.isGroup,
      });

      return (
        `✅ *Aparelho cadastrado!*\n\n` +
        `📱 ${descreverAparelho(registro)}\n` +
        `💰 ${moeda(preco)}\n` +
        (imei ? `🔢 IMEI: ${imei}\n` : '') +
        (notifGrupo.enviado ? '\n📢 _Entrada também registrada no grupo de entradas._' : '')
      );
    },
  },

  {
    action: 'create_aparelhos_lote',
    titulo: 'Entrada de aparelhos em lote',
    descricao: 'Dar entrada inteligente em múltiplos aparelhos no estoque (texto livre ou lista de fornecedor)',
    recurso: 'estoque',
    papeis: ['owner', 'staff'],
    escrita: true,
    atalho: '!entradas',
    parametros: [
      { nome: 'texto', descricao: 'texto ou lista com os aparelhos', obrigatorio: true },
      { nome: 'itens', descricao: 'lista estruturada de itens (opcional)' },
    ],
    exemplos: [
      '"Entradas: 13 128gb azul 2200, 14 128gb preto 3100" -> {"texto":"13 128gb azul 2200, 14 128gb preto 3100"}',
      '"dar entrada nos aparelhos: iPhone 15 128gb 4200" -> {"texto":"iPhone 15 128gb 4200"}',
    ],
    async executar(ctx, params) {
      const textoBruto = texto(params, 'texto', 'lista', 'aparelhos', 'conteudo');
      if (ehRelatorioOuConferencia(textoBruto)) {
        return 'ℹ️ A mensagem compartilhada é um relatório/conferência de estoque e não uma lista de novas entradas. Nenhuma alteração foi realizada no estoque.';
      }

      let itensParaCadastrar: ItemEntradaDetectado[] = [];

      if (Array.isArray(params.itens) && params.itens.length > 0) {
        itensParaCadastrar = params.itens as ItemEntradaDetectado[];
      } else if (textoBruto) {
        itensParaCadastrar = parseTextoEntradaAparelhos(textoBruto);
      }

      if (itensParaCadastrar.length === 0) {
        return (
          `⚠️ Não consegui identificar os aparelhos na mensagem.\n\n` +
          `💡 *Exemplo de uso:* "Entradas: iPhone 13 128gb azul 2200, iPhone 14 128gb preto 3100" ou cole sua lista em linhas separadas!`
        );
      }

      // Busca aparelhos atuais para gerar códigos únicos de etiqueta
      const { data: aparelhosExistentes } = await ctx.supabase
        .from('aparelhos')
        .select('codigo')
        .eq('loja_id', ctx.lojaId)
        .limit(2000);

      const listaCodigos = (aparelhosExistentes || []) as Array<{ codigo?: string | null }>;

      const loteId = gerarLoteId();
      const registrosParaInserir: any[] = [];
      const hojeBr = obterDataAtualBrasiliaIso();
      const agoraIso = new Date().toISOString();
      const dataEntradaTexto = textoBruto ? extrairDataEntradaEstoque(textoBruto, hojeBr) : null;

      for (const item of itensParaCadastrar) {
        const codigoInformado =
          item.idEtiquetaInformado &&
          item.idEtiqueta &&
          !listaCodigos.some((c) => String(c.codigo || '') === String(item.idEtiqueta))
            ? item.idEtiqueta
            : null;
        const codigoEtiqueta = codigoInformado || gerarCodigoEtiqueta(listaCodigos);
        listaCodigos.push({ codigo: codigoEtiqueta });

        const norm = normalizarNomeModelo(item.modelo);
        const obsPartes = [
          item.observacoes ? `Obs: ${item.observacoes}` : '',
          `ID: ${codigoEtiqueta}`,
          item.bateria ? `Bateria: ${item.bateria}` : '',
          item.imei ? `IMEI: ${item.imei}` : '',
        ].filter(Boolean);

        const dataItemIso = item.dataEntrada || dataEntradaTexto;
        const dataCadastroRegistro =
          dataItemIso && dataItemIso !== hojeBr
            ? new Date(`${dataItemIso}T12:00:00.000-03:00`).toISOString()
            : agoraIso;

        registrosParaInserir.push({
          loja_id: ctx.lojaId,
          marca: norm.marca || item.marca || 'Apple',
          modelo: norm.modelo,
          capacidade: item.capacidade || null,
          cor: item.cor || null,
          saude_bateria: item.bateria || null,
          preco: item.preco || (item.custo ? precosPeloCusto(item.custo).preco : 0),
          precoAtacado: item.precoAtacado || (item.custo ? precosPeloCusto(item.custo).precoAtacado : 0),
          custo: item.custo || 0,
          imei: item.imei || null,
          condicao: item.condicao || 'seminovo',
          status: 'disponivel',
          ativo: true,
          codigo: codigoEtiqueta,
          dataCadastro: dataCadastroRegistro,
          observacoes: obsPartes.length > 0 ? obsPartes.join(' | ') : null,
        });
      }

      // estoque-guard: auditado
      const { data: criados, error } = await ctx.supabase
        .from('aparelhos')
        .insert(registrosParaInserir)
        .select('id, loja_id, ativo, status, condicao, modelo, preco, codigo, imei, custo');

      if (error) throw error;

      const entrada = await registrarEntradaEstoque(ctx.supabase, {
        aparelhos: criados || [],
        origem: 'bot_whatsapp',
        loteId,
        lojaId: ctx.lojaId,
        usuarioNome: ctx.pushName,
        observacao: `Entrada em lote via WhatsApp (${registrosParaInserir.length} itens)`,
      });

      if (!entrada.auditoriaRegistrada) {
        console.warn('[Estoque] Entrada em lote cadastrada sem auditoria completa:', entrada.erroAuditoria);
      }

      const linhasConfirmacao = registrosParaInserir.map((reg, idx) => {
        const cod = reg.codigo ? ` (Cód: #${reg.codigo})` : '';
        const batStr = reg.saude_bateria ? ` | 🔋 ${reg.saude_bateria}` : '';
        const custoStr = reg.custo > 0 ? ` | Custo: ${moeda(reg.custo)}` : '';
        const imeiStr = reg.imei ? ` | IMEI: ${reg.imei}` : '';
        const emojiCor = obterEmojiDaCor(reg.cor);
        const corTexto = reg.cor ? ` ${emojiCor} ${reg.cor}` : '';
        return `${idx + 1}. 📱 *${reg.modelo}* ${reg.capacidade || ''}${corTexto}${batStr}${custoStr}${cod}${imeiStr}`;
      }).join('\n');

      const dataEntradaUsada = itensParaCadastrar[0]?.dataEntrada || dataEntradaTexto;
      const linhaDataEntrada = dataEntradaUsada
        ? `📅 *Data de entrada:* ${dataEntradaUsada.slice(8, 10)}/${dataEntradaUsada.slice(5, 7)}/${dataEntradaUsada.slice(0, 4)}\n`
        : '';

      const notifGrupo = await notificarEntradaGrupoEntradas({
        supabase: ctx.supabase,
        lojaId: ctx.lojaId,
        itens: registrosParaInserir.map((reg) => ({
          marca: reg.marca,
          modelo: reg.modelo,
          capacidade: reg.capacidade,
          cor: reg.cor,
          imei: reg.imei,
          codigo: reg.codigo,
          saude_bateria: reg.saude_bateria,
          observacoes: reg.observacoes,
          custo: reg.custo,
          preco: reg.preco,
          condicao: reg.condicao,
        })),
        usuarioNome: ctx.pushName || 'Equipe',
        dataEntrada: dataEntradaUsada,
        origemIsGroup: ctx.isGroup,
      });

      const rodapeGrupo = notifGrupo.enviado
        ? '\n📢 _Entradas também registradas no grupo de entradas._'
        : '';

      return (
        `📦 *Entrada no estoque realizada com sucesso!*\n\n` +
        linhaDataEntrada +
        `Total: *${registrosParaInserir.length} aparelho(s)* cadastrado(s):\n\n` +
        linhasConfirmacao +
        `\n\n⚡ _Códigos de etiqueta gerados e estoque atualizado no sistema._${rodapeGrupo}`
      );
    },
  },

  {
    action: 'update_preco',
    titulo: 'Alterar preço',
    descricao: 'Alterar o preço de venda de um aparelho do estoque',
    recurso: 'estoque',
    papeis: ['owner', 'staff'],
    escrita: true,
    parametros: [
      { nome: 'aparelho', descricao: 'modelo, código ou IMEI do aparelho', obrigatorio: true },
      { nome: 'novoPreco', descricao: 'novo preço de venda', obrigatorio: true },
    ],
    exemplos: ['"muda o preço do 13 pro pra 3000" -> {"aparelho":"13 pro","novoPreco":3000}'],
    async executar(ctx, params) {
      const identificador = texto(params, 'aparelho', 'modelo', 'imei', 'codigo');
      const novoPreco = numero(params, 'novoPreco', 'preco', 'valor');

      if (!identificador) return '⚠️ Qual aparelho (modelo, código ou IMEI) deve ter o preço alterado?';
      if (novoPreco <= 0) return `⚠️ Para qual valor devo alterar o preço de *${identificador}*?`;

      const candidatos = await localizarAparelhos(ctx.supabase, ctx.lojaId, identificador, texto(params, 'imei'));

      if (candidatos.length === 0) {
        return `⚠️ Não encontrei nenhum aparelho ativo para *${identificador}*.`;
      }

      // Alterar preço em massa por um "ilike" solto é destrutivo: pede escolha.
      if (candidatos.length > 1) {
        return (
          `❓ Encontrei ${candidatos.length} aparelhos para *${identificador}*:\n\n` +
          `${listarCandidatos(candidatos)}\n\n` +
          `Me diga o IMEI ou o código do que você quer alterar.`
        );
      }

      const alvo = candidatos[0];
      const precoAnterior = Number(alvo.preco || 0);

      const { error } = await ctx.supabase
        .from('aparelhos') // estoque-guard: sem-ciclo
        .update({ preco: novoPreco })
        .eq('id', alvo.id as string)
        .eq('loja_id', ctx.lojaId);
      if (error) throw error;

      return (
        `✅ *Preço atualizado!*\n\n` +
        `📱 ${descreverAparelho(alvo)}\n` +
        `De ${moeda(precoAnterior)} para *${moeda(novoPreco)}*`
      );
    },
  },

  {
    action: 'update_aparelho',
    titulo: 'Editar aparelho',
    descricao: 'Editar dados de um aparelho do estoque (cor, capacidade, condição, custo, IMEI)',
    recurso: 'estoque',
    papeis: ['owner', 'staff'],
    escrita: true,
    parametros: [
      { nome: 'aparelho', descricao: 'modelo, código ou IMEI do aparelho', obrigatorio: true },
      { nome: 'cor', descricao: 'nova cor' },
      { nome: 'capacidade', descricao: 'nova capacidade' },
      { nome: 'condicao', descricao: 'novo estado: novo | seminovo | usado' },
      { nome: 'custo', descricao: 'novo custo de aquisição' },
      { nome: 'novoImei', descricao: 'IMEI a gravar' },
    ],
    exemplos: ['"o 13 pro é seminovo, corrige aí" -> {"aparelho":"13 pro","condicao":"seminovo"}'],
    async executar(ctx, params) {
      const identificador = texto(params, 'aparelho', 'modelo', 'imei', 'codigo');
      if (!identificador) return '⚠️ Qual aparelho devo editar?';

      const alteracoes: Record<string, unknown> = {};
      const cor = texto(params, 'cor');
      const capacidade = texto(params, 'capacidade');
      const condicaoInformada = texto(params, 'condicao');
      const condicao = condicaoFisica(condicaoInformada);
      const novoImei = texto(params, 'novoImei');
      const custo = numero(params, 'custo');

      if (cor) alteracoes.cor = cor;
      if (capacidade) alteracoes.capacidade = capacidade;
      if (condicao) alteracoes.condicao = condicao;
      if (novoImei) alteracoes.imei = novoImei;
      if (custo > 0) alteracoes.custo = custo;

      if (Object.keys(alteracoes).length === 0) {
        if (condicaoInformada) {
          return '⚠️ *vendido* não é condição do aparelho. Para registrar a venda use *!vender*; para tirar do estoque, peça a remoção.';
        }
        return '⚠️ O que devo alterar nesse aparelho? (cor, capacidade, condição, custo ou IMEI)';
      }

      const candidatos = await localizarAparelhos(ctx.supabase, ctx.lojaId, identificador, texto(params, 'imei'));
      if (candidatos.length === 0) return `⚠️ Não encontrei nenhum aparelho ativo para *${identificador}*.`;
      if (candidatos.length > 1) {
        return (
          `❓ Encontrei ${candidatos.length} aparelhos para *${identificador}*:\n\n` +
          `${listarCandidatos(candidatos)}\n\nMe diga o IMEI ou o código do que devo editar.`
        );
      }

      const alvo = candidatos[0];
      const { error } = await ctx.supabase
        .from('aparelhos') // estoque-guard: sem-ciclo
        .update(alteracoes)
        .eq('id', alvo.id as string)
        .eq('loja_id', ctx.lojaId);
      if (error) throw error;

      const resumo = Object.entries(alteracoes)
        .map(([campo, valor]) => `• ${campo}: ${valor}`)
        .join('\n');
      return `✅ *Aparelho atualizado!*\n\n📱 ${descreverAparelho(alvo)}\n\n${resumo}`;
    },
  },

  {
    action: 'remover_aparelho',
    titulo: 'Remover do estoque',
    descricao: 'Desativar/dar baixa em um aparelho sem registrar venda (perda, devolução, erro de cadastro)',
    recurso: 'estoque',
    papeis: ['owner'],
    escrita: true,
    parametros: [
      { nome: 'aparelho', descricao: 'modelo, código ou IMEI do aparelho', obrigatorio: true },
      { nome: 'motivo', descricao: 'motivo da baixa' },
    ],
    exemplos: ['"tira o iphone 11 de imei 123 do estoque, foi devolvido" -> {"aparelho":"123","motivo":"devolvido"}'],
    async executar(ctx, params) {
      const identificador = texto(params, 'aparelho', 'modelo', 'imei', 'codigo');
      if (!identificador) return '⚠️ Qual aparelho devo remover do estoque?';

      const candidatos = await localizarAparelhos(ctx.supabase, ctx.lojaId, identificador, texto(params, 'imei'));
      if (candidatos.length === 0) return `⚠️ Não encontrei nenhum aparelho ativo para *${identificador}*.`;
      if (candidatos.length > 1) {
        return (
          `❓ Encontrei ${candidatos.length} aparelhos para *${identificador}*:\n\n` +
          `${listarCandidatos(candidatos)}\n\nMe diga o IMEI ou o código do que devo remover.`
        );
      }

      const alvo = candidatos[0];
      const motivo = texto(params, 'motivo') || 'baixa manual';

      const resultado = await aplicarMudancaEstoque(ctx.supabase, {
        ids: [alvo.id as string],
        patch: {
          ...patchSaida('baixado', 'baixa_manual'),
          observacoes: `Baixa via WhatsApp por ${ctx.pushName}: ${motivo}`,
        },
        tipo: 'baixa',
        origem: 'bot_whatsapp',
        lojaId: ctx.lojaId,
        usuarioNome: ctx.pushName,
        observacao: `Baixa via WhatsApp: ${motivo}`,
        camposAuditados: ['observacoes'],
        filtroElegivel: estaNoEstoque,
      });

      if (resultado.afetados === 0) {
        return `⚠️ *${descreverAparelho(alvo)}* já não está no estoque. Nada foi alterado.`;
      }
      if (!resultado.auditoriaRegistrada) {
        console.warn('[Estoque] Baixa via WhatsApp aplicada sem auditoria completa:', resultado.erroAuditoria);
      }

      return `✅ *${descreverAparelho(alvo)}* removido do estoque.\n📝 Motivo: ${motivo}`;
    },
  },
];
