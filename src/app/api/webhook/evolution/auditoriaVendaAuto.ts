import { MODELOS_GEMINI, MODELOS_GROQ, TIMEOUT_IA_MS, SEM_THINKING } from './modelosIA';
import { estaNoEstoque } from '@/lib/estoque/ciclo';
import { limparNomeModelo, type AparelhoEstoqueConsulta, type PropostaNotinha, type TrocaPropostaNotinha } from './notinhaAutomatica';
import type { ParsedVenda } from '@/lib/vendas/parseVendaTexto';

export interface AuditoriaIAResposta {
  aprovado: boolean;
  motivos: string[];
  observacaoAuditoria?: string;
  modeloUsado?: string;
}

export interface ResultadoAuditoriaVendaAuto {
  aprovado: boolean;
  motivos: string[];
  payloadJson: Record<string, unknown>;
  descricaoVendaComUpgrade: string;
  modeloIAUsado?: string;
  resumoAuditoria?: string;
}

export type ChamadorAuditoriaIA = (
  promptSistema: string,
  promptUsuario: string
) => Promise<{ rawText: string; modeloUsado: string } | null>;

const digitos = (v?: string | number | null): string => String(v ?? '').replace(/\D/g, '');

function normalizarModeloComparacao(str?: string | null): string {
  return limparNomeModelo(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(apple|xiaomi|samsung|motorola|realme)\b/gi, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function obterListaTrocasProposta(proposta: PropostaNotinha): TrocaPropostaNotinha[] {
  if (Array.isArray(proposta.trocas) && proposta.trocas.length > 0) {
    return proposta.trocas;
  }
  if (proposta.isUpgrade && proposta.modeloTroca) {
    return [
      {
        modelo: proposta.modeloTroca,
        imei: proposta.imeiTroca || undefined,
        valor: proposta.valorTroca || 0,
      },
    ];
  }
  return [];
}

/**
 * Monta a descrição da venda garantindo que todos os detalhes do(s) aparelho(s)
 * de upgrade fiquem documentados na venda, sem dar entrada no estoque quando
 * `pularTrocaEstoque` estiver ativo.
 */
export function construirDescricaoVendaComUpgrade(
  proposta: PropostaNotinha,
  pularTrocaEstoque: boolean
): string {
  const base = `Venda WhatsApp - ${proposta.modelo} para ${proposta.clienteNome}`;
  const listaTrocas = obterListaTrocasProposta(proposta);
  if (!proposta.isUpgrade || listaTrocas.length === 0) {
    return base;
  }

  const detalhes = listaTrocas
    .map((tr) => {
      const partes = [
        tr.modelo,
        tr.capacidade || null,
        tr.cor || null,
        tr.imei ? `IMEI/Serial: ${tr.imei}` : null,
        tr.bateria ? `Bateria: ${tr.bateria}%` : null,
        tr.observacoes && !/^recebido como troca/i.test(tr.observacoes.trim())
          ? `Estado: ${tr.observacoes.trim()}`
          : null,
        tr.valor && Number(tr.valor) > 0
          ? `Abatimento: R$ ${Number(tr.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
          : null,
      ].filter(Boolean);
      return partes.join(' | ');
    })
    .filter(Boolean)
    .join(' ; ');

  if (!detalhes) return base;
  const tag = pularTrocaEstoque ? 'Upgrade (sem entrada no estoque)' : 'Upgrade';
  return `${base} | ${tag}: ${detalhes}`;
}

function extrairEmailBrutoDoTexto(textoOriginal: string): string | null {
  const m = textoOriginal.match(/(?:e-?mail)[ \t]*:[ \t]*([^\n\r]+)/i);
  if (m && m[1]) {
    const limpo = m[1].replace(/[•⁠]/g, '').trim();
    if (limpo && !/^[-_]+$/.test(limpo)) return limpo;
  }
  const linhaComArroba = textoOriginal
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.includes('@') && l.length <= 90 && !/https?:\/\//i.test(l));
  return linhaComArroba || null;
}

function emailPareceValido(email: string): boolean {
  const limpo = email.trim();
  if (!limpo) return false;
  if (/\s/.test(limpo)) return false;
  return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(limpo);
}

function identificadorValido(identificador: string): boolean {
  const limpo = identificador.trim();
  if (!limpo) return false;
  const somenteDigitos = limpo.replace(/\D/g, '');
  // Se for puramente numérico (ou formatado com espaços/hífens):
  // - Final de IMEI padrão da loja tem 4 dígitos (aceita 4-6 dígitos)
  // - IMEI completo padrão tem 15 dígitos (aceita 14-16 dígitos)
  if (/^[\d\s.-]+$/.test(limpo)) {
    return (
      (somenteDigitos.length >= 4 && somenteDigitos.length <= 6) ||
      (somenteDigitos.length >= 14 && somenteDigitos.length <= 16)
    );
  }
  // Serial alfanumérico (ex: Apple 10-12 caracteres alfanuméricos)
  const alfanum = limpo.replace(/[^a-zA-Z0-9]/g, '');
  return alfanum.length >= 8 && alfanum.length <= 18;
}

function extrairValorPagamentoExplicitoNaLinha(textoOriginal: string): number | null {
  const linhas = textoOriginal.split(/\r?\n/);
  let soma = 0;
  let achou = false;

  for (const raw of linhas) {
    const l = raw.trim();
    if (!l) continue;
    // Checkbox marcado com valor na frente: "(X) Pix R$ 3.950,00" ou "(X) Pix 2150,00"
    const mCheck = l.match(
      /^\(\s*[xX✓✔]\s*\)\s*(?:pix|cart[aã]o(?:\s+de\s+(?:cr[eé]dito|d[eé]bito))?|dinheiro|transfer[eê]ncia|outro)\b[^0-9\n]*?(?:R\$\s*)?([0-9]{1,3}(?:\.[0-9]{3})*(?:,[0-9]{1,2})|[0-9]+(?:,[0-9]{1,2})|[0-9]{3,}(?:\.[0-9]{3})*)/i
    );
    if (mCheck) {
      const v = parseFloat(mCheck[1].replace(/\./g, '').replace(',', '.'));
      if (Number.isFinite(v) && v > 0) {
        soma += v;
        achou = true;
      }
      continue;
    }

    // Formato solto: "Pagamento no Pix R$6800,00"
    const mSolto = l.match(
      /pagamento\s+(?:no|em|via)\s+(?:pix|dinheiro|cart[aã]o(?:\s+de\s+(?:cr[eé]dito|d[eé]bito))?)\s*(?:de\s*)?R?\$?\s*([0-9.,]+)/i
    );
    if (mSolto) {
      const rawV = mSolto[1].trim();
      const v = rawV.includes(',')
        ? parseFloat(rawV.replace(/\./g, '').replace(',', '.'))
        : parseFloat(rawV.replace(/\./g, ''));
      if (Number.isFinite(v) && v > 0) {
        soma += v;
        achou = true;
      }
    }
  }

  return achou ? Number(soma.toFixed(2)) : null;
}

function textoOriginalMencionaUpgrade(textoOriginal: string): boolean {
  if (/\(\s*[xX✓✔]\s*\)\s*upgrade\b/i.test(textoOriginal)) return true;
  if (/upgrade[ \t]*[-:][ \t]*modelo[ \t]*:[ \t]*[^\s\r\n_\-(]/i.test(textoOriginal)) return true;
  return false;
}

function ehAcessorioSemImei(modelo?: string | null): boolean {
  const m = normalizarModeloComparacao(modelo);
  if (!m) return false;
  return /\b(airpods|earpods|fone|fones|fonte|carregador|cabo|pelicula|capa|capinha|case|magsafe|pencil|pulseira|adaptador|suporte|power\s*bank|bateria\s*externa|airtag|homepod)\b/i.test(
    m
  );
}

/**
 * Monta o JSON completo mapeado para a estrutura real do PhoneCenter, usado
 * tanto na validação determinística quanto na dupla checagem pela IA.
 */
export function montarPayloadJsonAuditoria(params: {
  proposta: PropostaNotinha;
  estoque: AparelhoEstoqueConsulta[];
  descricaoVendaComUpgrade: string;
}): Record<string, unknown> {
  const { proposta, estoque, descricaoVendaComUpgrade } = params;
  const itens =
    Array.isArray(proposta.itens) && proposta.itens.length > 0
      ? proposta.itens
      : [
          {
            modelo: proposta.modelo,
            capacidade: proposta.capacidade,
            cor: proposta.cor,
            imei: proposta.imei,
            statusEstoque: proposta.statusEstoque,
            aparelhoId: proposta.aparelhoId,
            custo: proposta.custo,
            valorUnitario: proposta.valorTotal,
          },
        ];

  const listaTrocas = obterListaTrocasProposta(proposta);
  const somaTrocas = listaTrocas.reduce((acc, tr) => acc + Number(tr.valor || 0), 0);

  return {
    cliente: {
      nome: proposta.clienteNome || null,
      cpf: proposta.cpf || null,
      telefone: proposta.telefone || null,
      email: proposta.email || null,
      enderecoEntrega: proposta.enderecoEntrega || null,
    },
    aparelhosSaida: itens.map((it) => {
      const regEstoque = it.aparelhoId ? estoque.find((e) => e.id === it.aparelhoId) : null;
      const imeiTrim = (it.imei || '').trim();
      const ehAcessorio = ehAcessorioSemImei(it.modelo);
      const jaVendidoStatus = /ja consta como vendido|j[aá] vendido/i.test(it.statusEstoque || '');
      const ambiguoStatus = /existem \d+ aparelhos/i.test(it.statusEstoque || '');
      const permitidoLancarDiretoNaNota =
        !regEstoque &&
        !jaVendidoStatus &&
        !ambiguoStatus &&
        (ehAcessorio || (Boolean(imeiTrim) && identificadorValido(imeiTrim)));

      return {
        modelo: it.modelo || null,
        capacidade: it.capacidade || null,
        cor: it.cor || null,
        imei: it.imei || null,
        bateria: it.bateria ?? null,
        ehAcessorio,
        permitidoLancarDiretoNaNota,
        statusEstoque: it.statusEstoque || null,
        aparelhoIdEstoque: it.aparelhoId || null,
        registroRealEstoque: regEstoque
          ? {
              id: regEstoque.id,
              modelo: regEstoque.modelo || null,
              capacidade: regEstoque.capacidade || null,
              cor: regEstoque.cor || null,
              imei: regEstoque.imei || null,
              status: regEstoque.status || null,
              ativo: regEstoque.ativo !== false,
              disponivelNoEstoque: estaNoEstoque(regEstoque as any),
            }
          : null,
      };
    }),
    upgrade: {
      ativo: Boolean(proposta.isUpgrade),
      darEntradaNoEstoque: false,
      registradoNaDescricaoVenda: descricaoVendaComUpgrade,
      itens: listaTrocas.map((tr) => ({
        modelo: tr.modelo || null,
        capacidade: tr.capacidade || null,
        cor: tr.cor || null,
        imei: tr.imei || null,
        bateria: tr.bateria ?? null,
        observacoes: tr.observacoes || null,
        valorAbatido: Number(tr.valor || 0),
      })),
    },
    financeiro: {
      valorTotal: Number(proposta.valorTotal || 0),
      formaPagamento: proposta.formaPagamento || null,
      somaAbatimentoUpgrade: somaTrocas,
      valorLiquidoEstimado: Math.max(0, Number(proposta.valorTotal || 0) - somaTrocas),
      upgradeSemValorInformado: Boolean(proposta.isUpgrade && somaTrocas === 0),
    },
    dataVenda: proposta.dataVenda || null,
    descricaoVenda: descricaoVendaComUpgrade,
  };
}

/**
 * Passo 1 — Auditoria determinística rigorosa contra a mensagem original,
 * a proposta montada e o estoque real do PhoneCenter.
 */
export function validarRegrasRigidasVendaAuto(params: {
  textoOriginal: string;
  proposta: PropostaNotinha;
  vendaDetectada?: ParsedVenda | null;
  estoque: AparelhoEstoqueConsulta[];
  descricaoVendaComUpgrade: string;
}): string[] {
  const { textoOriginal, proposta, estoque, descricaoVendaComUpgrade } = params;
  const erros: string[] = [];

  // 1. Dados de Cliente e Contato
  const nome = (proposta.clienteNome || '').trim();
  if (!nome || nome.length < 3 || /^cliente$/i.test(nome)) {
    erros.push('Nome do cliente ausente ou genérico.');
  }

  const cpfDig = digitos(proposta.cpf);
  if (proposta.cpf && cpfDig.length !== 11 && cpfDig.length !== 14) {
    erros.push(`CPF/CNPJ inválido (${proposta.cpf}).`);
  }

  const telDig = digitos(proposta.telefone);
  if (proposta.telefone) {
    const telValido = telDig.length === 10 || telDig.length === 11 || (telDig.startsWith('55') && (telDig.length === 12 || telDig.length === 13));
    if (!telValido) {
      erros.push(`Telefone incompleto ou inválido (${proposta.telefone}).`);
    }
  } else {
    erros.push('Telefone do cliente ausente.');
  }

  const emailBruto = extrairEmailBrutoDoTexto(textoOriginal);
  const emailChecar = emailBruto || (proposta.email || '').trim();
  if (emailChecar && !emailPareceValido(emailChecar)) {
    erros.push(`E-mail com erro de digitação ou inválido (${emailChecar}).`);
  }

  // 2. Aparelhos de Saída, IMEI/Serial e Estoque Real
  const itens =
    Array.isArray(proposta.itens) && proposta.itens.length > 0
      ? proposta.itens
      : [
          {
            modelo: proposta.modelo,
            capacidade: proposta.capacidade,
            cor: proposta.cor,
            imei: proposta.imei,
            statusEstoque: proposta.statusEstoque,
            aparelhoId: proposta.aparelhoId,
            custo: proposta.custo,
            valorUnitario: proposta.valorTotal,
          },
        ];

  if (itens.length === 0) {
    erros.push('Nenhum aparelho de saída identificado na nota.');
  }

  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    const prefixo = itens.length > 1 ? `Item ${i + 1} (${it.modelo || 'sem modelo'}): ` : '';
    const mod = (it.modelo || '').trim();

    if (!mod || /^smartphone$/i.test(mod) || mod.length < 3) {
      erros.push(`${prefixo}Modelo do aparelho ausente ou incompleto.`);
      continue;
    }

    const regEstoque = it.aparelhoId ? estoque.find((e) => e.id === it.aparelhoId) : null;
    const imeiItem = (it.imei || '').trim();
    const ehAcessorio = ehAcessorioSemImei(mod);
    const statusStr = it.statusEstoque || '';
    const jaVendidoStatus = /ja consta como vendido|j[aá] vendido/i.test(statusStr);
    const ambiguoStatus = /existem \d+ aparelhos/i.test(statusStr);

    if (!regEstoque) {
      if (jaVendidoStatus) {
        erros.push(`${prefixo}Conflito de estoque: ${statusStr}`);
        continue;
      }
      if (ehAcessorio) {
        // Acessório (ex: AirPods, Fonte, Película) pode ser lançado direto na nota mesmo sem cadastro no estoque
        continue;
      }
      if (!ambiguoStatus && imeiItem && identificadorValido(imeiItem)) {
        // Regra operacional: IMEI/Serial válido lido da foto ou texto que ainda não existe no estoque
        // (nem inteiro nem pelos 4 últimos dígitos) pode ser lançado direto adicionando o aparelho na nota!
        continue;
      }
      if (imeiItem && !identificadorValido(imeiItem)) {
        erros.push(`${prefixo}IMEI/Serial inválido ou com dígitos faltando (${imeiItem}).`);
        continue;
      }
      erros.push(`${prefixo}Aparelho sem IMEI válido e não vinculado a um item único disponível no estoque (${statusStr || 'não localizado'}).`);
      continue;
    }

    if (!estaNoEstoque(regEstoque as any) || jaVendidoStatus) {
      erros.push(`${prefixo}Aparelho encontrado no cadastro já está indisponível/vendido no estoque.`);
    }

    if (ambiguoStatus) {
      erros.push(`${prefixo}Conflito de estoque: ${statusStr}`);
    }

    // Valida IMEI/Serial quando há registro no estoque
    const imeiEstoque = (regEstoque.imei || '').trim();
    if (!ehAcessorio && !imeiItem && !imeiEstoque) {
      erros.push(`${prefixo}IMEI/Serial ausente tanto na nota quanto no cadastro do estoque.`);
    } else {
      if (imeiItem && !identificadorValido(imeiItem)) {
        erros.push(`${prefixo}IMEI/Serial inválido ou com dígitos faltando (${imeiItem}).`);
      }
      if (imeiItem && imeiEstoque) {
        const dItem = digitos(imeiItem);
        const dEst = digitos(imeiEstoque);
        const bateExato = imeiItem.toLowerCase() === imeiEstoque.toLowerCase();
        const bateDigitos =
          dItem.length >= 4 &&
          dEst.length >= 4 &&
          (dItem === dEst || dEst.endsWith(dItem) || dItem.endsWith(dEst));
        if (!bateExato && !bateDigitos) {
          erros.push(`${prefixo}IMEI/Serial da nota (${imeiItem}) diverge do estoque (${imeiEstoque}).`);
        }
      }
    }

    // Valida compatibilidade de modelo e capacidade contra o estoque real
    const modItemNorm = normalizarModeloComparacao(mod);
    const modEstNorm = normalizarModeloComparacao(regEstoque.modelo);
    if (modItemNorm && modEstNorm && modItemNorm !== modEstNorm && !modEstNorm.includes(modItemNorm) && !modItemNorm.includes(modEstNorm)) {
      erros.push(`${prefixo}Modelo da nota (${mod}) diverge do estoque (${regEstoque.modelo}).`);
    }

    const capItemDig = digitos(it.capacidade);
    const capEstDig = digitos(regEstoque.capacidade);
    if (capItemDig && capEstDig && capItemDig !== capEstDig) {
      erros.push(`${prefixo}Capacidade da nota (${it.capacidade}) diverge do estoque (${regEstoque.capacidade}).`);
    }
  }

  // 3. Regra Crítica de Upgrade (Documentar na nota sem dar entrada no estoque)
  const mencionaUpgrade = textoOriginalMencionaUpgrade(textoOriginal);
  const listaTrocas = obterListaTrocasProposta(proposta);
  if (mencionaUpgrade || proposta.isUpgrade) {
    if (!proposta.isUpgrade || listaTrocas.length === 0) {
      erros.push('Upgrade mencionado na mensagem, mas o aparelho de troca não foi extraído corretamente.');
    } else if (!/upgrade/i.test(descricaoVendaComUpgrade)) {
      erros.push('Dados do aparelho de upgrade não constam na descrição da venda.');
    }
  }

  // 4. Consistência Financeira
  const valorTotal = Number(proposta.valorTotal || 0);
  if (!Number.isFinite(valorTotal) || valorTotal <= 0) {
    erros.push('Valor total da venda ausente ou zerado.');
  }

  if (!proposta.formaPagamento || !proposta.formaPagamento.trim()) {
    erros.push('Forma de pagamento ausente.');
  }

  const somaUpgrades = listaTrocas.reduce((acc, tr) => acc + Number(tr.valor || 0), 0);
  if (valorTotal > 0 && somaUpgrades > valorTotal + 0.01) {
    erros.push(
      `Abatimento de upgrade (R$ ${somaUpgrades.toFixed(2)}) maior que o valor total (R$ ${valorTotal.toFixed(2)}).`
    );
  }

  const valorPagoExplicito = extrairValorPagamentoExplicitoNaLinha(textoOriginal);
  if (valorTotal > 0 && valorPagoExplicito !== null && somaUpgrades > 0) {
    const somaDeclarada = Number((valorPagoExplicito + somaUpgrades).toFixed(2));
    if (Math.abs(somaDeclarada - valorTotal) > 1.0) {
      erros.push(
        `Inconsistência financeira: pagamento (R$ ${valorPagoExplicito.toFixed(2)}) + upgrade (R$ ${somaUpgrades.toFixed(2)}) = R$ ${somaDeclarada.toFixed(2)}, diferente do valor total (R$ ${valorTotal.toFixed(2)}).`
      );
    }
  }

  return erros;
}

async function chamarGeminiOuGroqAuditoria(
  promptSistema: string,
  promptUsuario: string
): Promise<{ rawText: string; modeloUsado: string } | null> {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (geminiApiKey) {
    for (const modelName of MODELOS_GEMINI) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_IA_MS),
            body: JSON.stringify({
              contents: [
                {
                  parts: [{ text: promptSistema }, { text: promptUsuario }],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
                thinkingConfig: SEM_THINKING,
              },
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const textResponse = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (textResponse) {
            return { rawText: String(textResponse).trim(), modeloUsado: modelName };
          }
        } else {
          const errJson = await res.json().catch(() => ({}));
          console.warn(
            `⚠️ [Auditoria Auto Gemini] Falha em ${modelName} (${res.status}):`,
            errJson?.error?.message || res.statusText
          );
        }
      } catch (err) {
        console.warn(`⚠️ [Auditoria Auto Gemini] Exceção em ${modelName}:`, err);
      }
    }
  }

  const groqApiKey = process.env.GROQ_API_KEY;
  if (groqApiKey) {
    for (const groqModel of MODELOS_GROQ) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqApiKey}`,
          },
          signal: AbortSignal.timeout(TIMEOUT_IA_MS),
          body: JSON.stringify({
            model: groqModel,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: promptSistema },
              { role: 'user', content: promptUsuario },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const content = data?.choices?.[0]?.message?.content;
          if (content) {
            return { rawText: String(content).trim(), modeloUsado: groqModel };
          }
        }
      } catch (err) {
        console.warn(`⚠️ [Auditoria Auto Groq] Exceção em ${groqModel}:`, err);
      }
    }
  }

  return null;
}

/**
 * Passo 2 — Dupla checagem obrigatória por IA (Gemini / fallback Groq).
 * Fail-closed: se a IA não responder ou encontrar qualquer inconsistência, reprova.
 */
export async function auditarVendaAutomaticaComIA(params: {
  textoOriginal: string;
  payloadJson: Record<string, unknown>;
  chamarIA?: ChamadorAuditoriaIA;
}): Promise<AuditoriaIAResposta> {
  const { textoOriginal, payloadJson, chamarIA = chamarGeminiOuGroqAuditoria } = params;

  const promptSistema = `Você é o Auditor Rigoroso de Vendas do ERP PhoneCenter.
Sua missão é fazer a DUPLA CHECAGEM FINAL antes de lançar uma venda real no sistema.
Analise a MENSAGEM ORIGINAL do WhatsApp comparando ponto a ponto com o PAYLOAD JSON mapeado para o ERP.

REGRAS OPERACIONAIS PERMITIDAS (NÃO REPROVE POR ISTO):
- FINAL DE IMEI COM 4 A 6 DÍGITOS: É padrão da loja trabalhar apenas com os **4 últimos dígitos do IMEI** (ex: "6037", "9196") ou de 4 a 6 dígitos, além do IMEI completo (14-16 dígitos) ou Serial Apple. **NUNCA reprove** um IMEI por ter 4 a 6 dígitos!
- APARELHO FORA DO ESTOQUE COM IMEI VÁLIDO: Se um item tiver "permitidoLancarDiretoNaNota": true e "imei" válido (4-6 dígitos finais do IMEI, 14-16 dígitos completos ou Serial Apple), mesmo que "registroRealEstoque" seja null, ISTO É PERMITIDO E NORMAL! Significa que o aparelho ainda não havia sido cadastrado no estoque e será adicionado diretamente na nota com esse IMEI.
- UPGRADE SEM VALOR EM R$ (VALOR TOTAL = VALOR DE VOLTA): É muito comum a equipe listar o aparelho de upgrade/troca **sem informar o valor em R$ da troca** ("valorAbatido": 0, "somaAbatimentoUpgrade": 0, "upgradeSemValorInformado": true). Nesses casos, o campo "valorTotal" JÁ REPRESENTA o **valor de volta** pago pelo cliente (já descontando o aparelho da troca), e a nota DEVE ser emitida normalmente com esse valorTotal e o upgrade documentado em "descricaoVenda" (sem entrada no estoque). **NUNCA reprove** por valor de abatimento do upgrade estar zerado ou ausente na mensagem original quando "valorTotal" > 0!
- ACESSÓRIOS SEM ESTOQUE/IMEI: Acessórios como AirPods, Fonte, Cabo, Película, Capinha, MagSafe com "ehAcessorio": true e "permitidoLancarDiretoNaNota": true podem ser lançados diretamente na nota sem IMEI e sem cadastro prévio no estoque.
- ENDEREÇO DE ENTREGA E CAMPOS OPCIONAIS: NÃO reprove uma venda por diferença de formatação ou omissão de "enderecoEntrega" (Rua/Número/Bairro/Cidade/CEP), complemento vazio, horário de entrega vazio, data de nascimento com erro menor, ou "Data da compra" vazia. O endereço não bloqueia emissão da garantia.
- NORMALIZAÇÃO/TRADUÇÃO DE COR: O sistema normaliza cores comerciais para cores padrão do ERP (ex: "Silver" / "Prata" / "Starlight" / "Estelar" → "Branco"; "Desert" / "Gold" → "Dourado"; "Cosmic Orange" → "Laranja"; "Space Black" / "Graphite" / "Midnight" → "Preto"; "Deep Blue" → "Azul"). **NUNCA reprove** uma venda por diferença de cor ou tradução/normalização de cor!
- E-MAIL COM ACENTO DE AUTOCORRETOR: Se o e-mail estiver completo com "@" e domínio válido (ex: "Letícia.luciara@hotmail.com"), não reprove apenas por acento antes do "@".

REPROVE ("aprovado": false) SE DETECTAR QUALQUER UM DESTES PROBLEMAS:
1. Identificador (IMEI/Serial) claramente inválido (ex: menos de 4 dígitos, ou 7 a 13 dígitos numéricos incompletos), erro de digitação, divergente do registro de estoque vinculado, ou aparelho JÁ VENDIDO ("disponivelNoEstoque": false). (Lembre-se: 4 a 6 dígitos finais do IMEI é 100% VÁLIDO.)
2. Divergência de Modelo/Capacidade: nome do modelo incompleto, palavra faltando, modelo errado (ex: Pro vs Pro Max), capacidade trocada com o estoque vinculado, ou smartphone sem IMEI e sem item único no estoque ("permitidoLancarDiretoNaNota": false e "registroRealEstoque": null). (NÃO reprove por tradução/normalização de cor como Silver → Branco.)
3. Falha na regra de Upgrade: se a mensagem original mencionar upgrade/troca, o upgrade DEVE estar documentado em "upgrade.itens" e "descricaoVenda", e "upgrade.darEntradaNoEstoque" DEVE ser estritamente false. Se faltou algum aparelho de troca no JSON ou se o valor de troca foi confundido com o valor total da venda quando "Valor total:" estava em branco na mensagem, REPROVE.
4. Dados de Cliente/Contato com erro evidente: nome cortado/errado, telefone incompleto, e-mail claramente inválido/mal digitado (ex: faltando ponto no ".com") ou CPF errado.
5. Inconsistência Financeira: quando o valor em R$ do upgrade FOI informado explicitamente na mensagem original, soma de pagamento(s) + abatimento(s) de upgrade diferente do valor total declarado; ou "Valor total:" vazio na mensagem original mas preenchido com o valor do upgrade por engano; ou valor total zerado/nulo; ou forma de pagamento divergente da marcada no formulário. (Lembre-se: upgrade sem valor R$ na mensagem com "valorAbatido": 0 e "valorTotal" > 0 é PERMITIDO, pois valorTotal já é o valor de volta.)
6. Qualquer outro conflito, dúvida real ou erro de extração entre a mensagem original e o JSON.

Se estiver 100% consistente e seguro para emitir, retorne "aprovado": true.

Responda EXCLUSIVAMENTE um JSON válido neste formato:
{
  "aprovado": true | false,
  "motivos": ["lista objetiva dos erros encontrados, ou vazia se aprovado"],
  "observacaoAuditoria": "frase curta resumindo a conferência"
}`;

  const promptUsuario = `=== MENSAGEM ORIGINAL DO WHATSAPP ===
${textoOriginal}

=== PAYLOAD JSON MAPEADO PARA O ERP PHONECENTER ===
${JSON.stringify(payloadJson, null, 2)}`;

  const respostaBruta = await chamarIA(promptSistema, promptUsuario);
  if (!respostaBruta?.rawText) {
    return {
      aprovado: false,
      motivos: ['Auditoria por IA (Gemini) indisponível no momento — venda pausada por segurança.'],
    };
  }

  try {
    const limpo = respostaBruta.rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(limpo);
    const aprovado = parsed?.aprovado === true;
    const motivos = Array.isArray(parsed?.motivos)
      ? parsed.motivos.map((m: any) => String(m).trim()).filter(Boolean)
      : [];

    if (!aprovado && motivos.length === 0) {
      motivos.push('Auditoria por IA identificou inconsistência nos dados da nota.');
    }

    return {
      aprovado,
      motivos,
      observacaoAuditoria: parsed?.observacaoAuditoria ? String(parsed.observacaoAuditoria).trim() : undefined,
      modeloUsado: respostaBruta.modeloUsado,
    };
  } catch (err) {
    console.warn('⚠️ [Auditoria Auto IA] Falha ao parsear JSON da IA:', err);
    return {
      aprovado: false,
      motivos: ['Resposta inválida da auditoria por IA — venda pausada por segurança.'],
      modeloUsado: respostaBruta.modeloUsado,
    };
  }
}

/**
 * Orquestra a dupla checagem completa (Passo 1 Determinístico + Passo 2 IA).
 */
export async function executarDuplaChecagemVendaAuto(params: {
  textoOriginal: string;
  proposta: PropostaNotinha;
  vendaDetectada?: ParsedVenda | null;
  estoque: AparelhoEstoqueConsulta[];
  chamarIA?: ChamadorAuditoriaIA;
}): Promise<ResultadoAuditoriaVendaAuto> {
  const { textoOriginal, proposta, vendaDetectada, estoque, chamarIA } = params;

  const descricaoVendaComUpgrade = construirDescricaoVendaComUpgrade(proposta, true);
  const payloadJson = montarPayloadJsonAuditoria({
    proposta,
    estoque,
    descricaoVendaComUpgrade,
  });

  // Passo 1 — Regras determinísticas rigorosas
  const errosPasso1 = validarRegrasRigidasVendaAuto({
    textoOriginal,
    proposta,
    vendaDetectada,
    estoque,
    descricaoVendaComUpgrade,
  });

  if (errosPasso1.length > 0) {
    return {
      aprovado: false,
      motivos: errosPasso1,
      payloadJson,
      descricaoVendaComUpgrade,
      resumoAuditoria: 'Reprovada na validação rigorosa (Passo 1).',
    };
  }

  // Passo 2 — Segunda análise crítica via IA (obrigatória antes de emitir)
  const auditoriaIA = await auditarVendaAutomaticaComIA({
    textoOriginal,
    payloadJson,
    chamarIA,
  });

  return {
    aprovado: auditoriaIA.aprovado,
    motivos: auditoriaIA.motivos,
    payloadJson,
    descricaoVendaComUpgrade,
    modeloIAUsado: auditoriaIA.modeloUsado,
    resumoAuditoria: auditoriaIA.observacaoAuditoria,
  };
}

/**
 * Formata um timestamp (em segundos ou milissegundos) para YYYY-MM-DD no fuso de Brasília.
 */
export function obterDataBrasiliaDeTimestamp(tsRaw: number | string | Date): string {
  let ms = 0;
  if (tsRaw instanceof Date) {
    ms = tsRaw.getTime();
  } else {
    const n = Number(tsRaw || 0);
    if (!n) return '';
    ms = n > 1e12 ? n : n * 1000;
  }
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Interpreta o alvo de data do comando `!processar [hoje | ontem | DD/MM | DD/MM/AAAA] [simular]`.
 */
export function interpretarComandoProcessarAuto(
  texto: string,
  agoraRef: Date = new Date()
): { dataIso: string; labelData: string; simular: boolean; reprocessarAlertas?: boolean } | null {
  const limpo = texto.trim();
  if (!/^!(?:processar|rodarauto|varrer|autonotas|fecharnotas|fecharvendas)\b/i.test(limpo)) {
    return null;
  }

  const lower = limpo.toLowerCase();
  const simular = /\b(simular|simulacao|simula[cç][aã]o|dry|teste|preview)\b/i.test(lower);
  const reprocessarAlertas = /\b(reprocessar|retry|retentar|alertas|urgencias|urg[êe]ncias)\b/i.test(lower);

  const hojeIso = obterDataBrasiliaDeTimestamp(agoraRef);
  const [anoHoje, mesHoje, diaHoje] = hojeIso.split('-').map(Number);

  // Data explícita DD/MM ou DD/MM/AA ou DD/MM/AAAA
  const mData = limpo.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (mData) {
    const dd = String(Number(mData[1])).padStart(2, '0');
    const mm = String(Number(mData[2])).padStart(2, '0');
    let aaaa = anoHoje;
    if (mData[3]) {
      aaaa = mData[3].length === 2 ? 2000 + Number(mData[3]) : Number(mData[3]);
    }
    return {
      dataIso: `${aaaa}-${mm}-${dd}`,
      labelData: `${dd}/${mm}/${aaaa}`,
      simular,
      ...(reprocessarAlertas ? { reprocessarAlertas: true } : {}),
    };
  }

  if (/\bontem\b/i.test(lower)) {
    const dt = new Date(Date.UTC(anoHoje, mesHoje - 1, diaHoje, 12, 0, 0));
    dt.setUTCDate(dt.getUTCDate() - 1);
    const dataIso = dt.toISOString().slice(0, 10);
    const [a, m, d] = dataIso.split('-');
    return {
      dataIso,
      labelData: `ontem (${d}/${m}/${a})`,
      simular,
      ...(reprocessarAlertas ? { reprocessarAlertas: true } : {}),
    };
  }

  return {
    dataIso: hojeIso,
    labelData: `hoje (${String(diaHoje).padStart(2, '0')}/${String(mesHoje).padStart(2, '0')}/${anoHoje})`,
    simular,
    ...(reprocessarAlertas ? { reprocessarAlertas: true } : {}),
  };
}

/**
 * Extrai timestamp em milissegundos de qualquer formato retornado pela Evolution API / Baileys / Prisma:
 * número (segundos ou ms), string numérica, Long protobuf `{ low, high }` ou string ISO (`createdAt`).
 */
export function extrairTimestampMsEvolution(r: any): number {
  const candidatos = [r?.messageTimestamp, r?.timestamp, r?.message?.messageTimestamp, r?.createdAt, r?.updatedAt];
  for (const val of candidatos) {
    if (val === null || val === undefined) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val > 1e12 ? val : val * 1000;
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) continue;
      if (/^\d+$/.test(s)) {
        const n = Number(s);
        if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
      }
      const parsed = Date.parse(s);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (typeof val === 'object') {
      if (typeof (val as any).toNumber === 'function') {
        const n = Number((val as any).toNumber());
        if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
      }
      if (typeof (val as any).low === 'number' && (val as any).low > 0) {
        const n = Number((val as any).low);
        return n > 1e12 ? n : n * 1000;
      }
    }
  }
  return 0;
}

/**
 * Extrai o texto útil de uma mensagem do histórico Evolution API (incluindo efêmeras,
 * editadas, legendas de imagem/documento e `extendedTextMessage`).
 */
export function extrairTextoMensagemEvolution(r: any): string {
  const msg = r?.message || {};
  const unwrapped =
    msg.ephemeralMessage?.message ||
    msg.viewOnceMessage?.message ||
    msg.viewOnceMessageV2?.message ||
    msg.documentWithCaptionMessage?.message ||
    msg;
  const editada =
    unwrapped?.editedMessage?.message?.protocolMessage?.editedMessage ||
    unwrapped?.protocolMessage?.editedMessage ||
    unwrapped?.editedMessage?.message ||
    null;
  const alvo = editada || unwrapped;

  return String(
    alvo?.conversation ||
      alvo?.extendedTextMessage?.text ||
      alvo?.imageMessage?.caption ||
      alvo?.videoMessage?.caption ||
      alvo?.documentMessage?.caption ||
      r?.body ||
      r?.text ||
      ''
  ).trim();
}

/**
 * Retorna true quando o registro do histórico Evolution é apenas um evento de edição
 * (protocolMessage.editedMessage) apontando para outra mensagem original.
 */
export function ehRegistroApenasEdicaoEvolution(r: any): boolean {
  const msg = r?.message || {};
  const unwrapped =
    msg.ephemeralMessage?.message ||
    msg.viewOnceMessage?.message ||
    msg.viewOnceMessageV2?.message ||
    msg;
  const proto = unwrapped?.editedMessage?.message?.protocolMessage || unwrapped?.protocolMessage;
  return Boolean(proto?.editedMessage && proto?.key?.id);
}

/**
 * Mapeia edições de mensagens no WhatsApp (ex: mensagem marcada como "Editada 14:41")
 * devolvendo o texto mais recente para cada `messageId` original.
 */
export function mapearEdicoesDoHistoricoEvolution(records: any[]): Map<string, string> {
  const mapa = new Map<string, { tsMs: number; texto: string }>();

  for (const r of records || []) {
    const msg = r?.message || {};
    const unwrapped =
      msg.ephemeralMessage?.message ||
      msg.viewOnceMessage?.message ||
      msg.viewOnceMessageV2?.message ||
      msg;

    // 1. Formato Evolution/Baileys: protocolMessage com key.id da mensagem original + editedMessage
    const proto = unwrapped?.editedMessage?.message?.protocolMessage || unwrapped?.protocolMessage;
    if (proto?.editedMessage && proto?.key?.id) {
      const targetId = String(proto.key.id).trim();
      const novoTexto = extrairTextoMensagemEvolution({ message: proto.editedMessage });
      if (targetId && novoTexto) {
        const tsMs = extrairTimestampMsEvolution(r) || Date.now();
        const atual = mapa.get(targetId);
        if (!atual || tsMs >= atual.tsMs) {
          mapa.set(targetId, { tsMs, texto: novoTexto });
        }
      }
    }

    // 2. Formato alternativo: array de `MessageUpdate` / `updates` embutido no próprio registro
    const updates = Array.isArray(r?.MessageUpdate)
      ? r.MessageUpdate
      : Array.isArray(r?.updates)
        ? r.updates
        : [];
    const ownId = String(r?.key?.id || r?.id || '').trim();
    if (ownId && updates.length > 0) {
      for (const up of updates) {
        const textoUp = extrairTextoMensagemEvolution(up?.update || up);
        if (textoUp) {
          const tsMs = extrairTimestampMsEvolution(up) || extrairTimestampMsEvolution(r) || Date.now();
          const atual = mapa.get(ownId);
          if (!atual || tsMs >= atual.tsMs) {
            mapa.set(ownId, { tsMs, texto: textoUp });
          }
        }
      }
    }
  }

  const resultado = new Map<string, string>();
  for (const [id, info] of mapa.entries()) {
    resultado.set(id, info.texto);
  }
  return resultado;
}

function normalizarTextoMatch(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escolhe uma loja a partir da resposta do usuário no privado (por número "1", nome exato,
 * parcial ou tolerante a erros leves de ditado como "Lucas importas" -> "Lucas Imports").
 */
export function escolherLojaPorTexto(
  texto: string,
  lojas: Array<{ id: string; nome: string }>
): { id: string; nome: string } | null {
  if (!texto || !Array.isArray(lojas) || lojas.length === 0) return null;
  const limpo = texto.trim();

  // 1. Número da lista ("1", "2"...)
  const mNum = limpo.match(/^#?(\d{1,2})\.?$/);
  if (mNum) {
    const idx = Number(mNum[1]) - 1;
    if (idx >= 0 && idx < lojas.length) return lojas[idx];
  }

  const alvoNorm = normalizarTextoMatch(limpo);
  if (!alvoNorm) return null;

  // 2. Match exato normalizado
  const exato = lojas.find((l) => normalizarTextoMatch(l.nome) === alvoNorm);
  if (exato) return exato;

  // 3. Match de inclusão (ex: "lucas" -> "Lucas Imports" ou "processar ontem lucas imports")
  const inclusao = lojas.find((l) => {
    const ln = normalizarTextoMatch(l.nome);
    return ln.length >= 3 && (ln.includes(alvoNorm) || alvoNorm.includes(ln));
  });
  if (inclusao) return inclusao;

  // 4. Match por tokens / prefixo de palavras (tolera ditado: "lucas importas" -> "lucas imports")
  const tokensAlvo = alvoNorm.split(' ').filter((t) => t.length >= 3);
  if (tokensAlvo.length === 0) return null;

  let melhor: { loja: { id: string; nome: string }; score: number } | null = null;
  for (const loja of lojas) {
    const tokensLoja = normalizarTextoMatch(loja.nome).split(' ').filter((t) => t.length >= 3);
    if (tokensLoja.length === 0) continue;
    let acertos = 0;
    for (const tl of tokensLoja) {
      const pref = tl.slice(0, Math.min(4, tl.length));
      if (tokensAlvo.some((ta) => ta === tl || ta.startsWith(pref) || tl.startsWith(ta.slice(0, Math.min(4, ta.length))))) {
        acertos += 1;
      }
    }
    const score = acertos / tokensLoja.length;
    if (acertos >= 1 && score >= 0.5 && (!melhor || score > melhor.score)) {
      melhor = { loja, score };
    }
  }

  return melhor ? melhor.loja : null;
}

/**
 * Seleciona o grupo de vendas/saídas (ex.: "VENDAS - SAÍDAS") na lista de grupos
 * retornada pela Evolution API, evitando confundir com grupos de ESTOQUE ou ATACADO.
 */
export function escolherGrupoVendasSaidas(
  grupos: Array<{ id?: string; subject?: string; name?: string }>,
  nomeLoja?: string | null
): { id: string; nome: string } | null {
  const validos = (grupos || [])
    .filter((g): g is { id: string; subject?: string; name?: string } => typeof g?.id === 'string' && g.id.endsWith('@g.us'))
    .map((g) => ({
      id: g.id,
      nome: String(g.subject || g.name || '').trim(),
      norm: normalizarTextoMatch(g.subject || g.name || ''),
    }))
    .filter((g) => Boolean(g.norm));

  if (validos.length === 0) return null;

  const lojaTokens = normalizarTextoMatch(nomeLoja || '')
    .split(' ')
    .filter((t) => t.length >= 4);

  const temNomeLoja = (norm: string) => lojaTokens.length > 0 && lojaTokens.some((t) => norm.includes(t));

  // Pontua cada candidato: prioriza "VENDAS - SAÍDAS" e desempata pelo nome da loja se houver mais de um
  const candidatos = validos
    .map((g) => {
      let score = 0;
      const temVendas = /\bvendas?\b/.test(g.norm);
      const temSaidas = /\bsaidas?\b/.test(g.norm);
      const ehEstoque = /\bestoque\b/.test(g.norm) && !temVendas;
      const ehAtacado = /\batacado\b/.test(g.norm) && !temVendas;

      if (ehEstoque || ehAtacado) return { ...g, score: -1 };
      if (g.norm === 'vendas saidas' || g.norm === 'vendas e saidas') score += 100;
      else if (temVendas && temSaidas) score += 80;
      else if (temVendas) score += 45;
      else if (temSaidas) score += 30;

      if (score > 0 && temNomeLoja(g.norm)) score += 25;
      return { ...g, score };
    })
    .filter((g) => g.score > 0)
    .sort((a, b) => b.score - a.score);

  if (candidatos.length === 0) return null;
  return { id: candidatos[0].id, nome: candidatos[0].nome };
}

/**
 * Verifica se um emoji de reação equivale a ✅ (done) ou 🚨 (urgência/erro).
 */
export function ehReacaoBloqueioAuto(emoji?: string | null): 'done' | 'urgencia' | null {
  const e = String(emoji || '').trim();
  if (!e) return null;
  if (e === '✅' || e === '✔' || e === '✔️' || e === '☑️') return 'done';
  if (e === '🚨' || e === '⚠️' || e === '⚠' || e === '🛑') return 'urgencia';
  return null;
}

/**
 * Extrai um mapa `messageId -> Set<'done' | 'urgencia'>` inspecionando os registros
 * retornados pela Evolution API (`/chat/findMessages`), cobrindo tanto reações
 * embutidas no objeto da mensagem quanto mensagens separadas do tipo `reactionMessage`.
 */
export function mapearReacoesDoHistoricoEvolution(
  records: any[],
  reacoesExternas?: Map<string, Set<'done' | 'urgencia'>>
): Map<string, Set<'done' | 'urgencia'>> {
  const mapa = new Map<string, Set<'done' | 'urgencia'>>();

  const registrar = (msgId: string, tipo: 'done' | 'urgencia' | null) => {
    if (!msgId || !tipo) return;
    if (!mapa.has(msgId)) mapa.set(msgId, new Set());
    mapa.get(msgId)!.add(tipo);
  };

  if (reacoesExternas) {
    for (const [id, tipos] of reacoesExternas.entries()) {
      for (const t of tipos) registrar(id, t);
    }
  }

  for (const r of records || []) {
    const rid = String(r?.key?.id || r?.id || '').trim();

    // 1. Mensagem separada de reação (reactionMessage) no histórico
    const reactMsg = r?.message?.reactionMessage || r?.reactionMessage;
    if (reactMsg?.key?.id) {
      const alvoId = String(reactMsg.key.id).trim();
      const tipo = ehReacaoBloqueioAuto(reactMsg.text || reactMsg.reaction);
      registrar(alvoId, tipo);
    }

    // 2. Reações embutidas no registro da mensagem (Evolution v2 / Prisma / Baileys)
    const listasReacoes = [r?.reactions, r?.MessageReaction, r?.messageReactions, r?.message?.reactions];
    for (const lista of listasReacoes) {
      if (!Array.isArray(lista)) continue;
      for (const item of lista) {
        const emoji = item?.text ?? item?.reaction ?? item?.emoji ?? item?.value;
        registrar(rid, ehReacaoBloqueioAuto(emoji));
      }
    }
  }

  return mapa;
}

/**
 * Converte um motivo técnico da auditoria em uma instrução clara e amigável
 * para a equipe corrigir diretamente no grupo VENDAS - SAÍDAS.
 */
export function humanizarMotivoPendenciaGarantia(motivoBruto: string): string {
  const m = String(motivoBruto || '').trim();
  if (!m) return 'Conferir os dados desta notinha.';

  const mEmail = m.match(/e-mail com erro de digita[çc][aã]o ou inv[aá]lido\s*\(([^)]+)\)/i);
  if (mEmail) {
    return `Corrigir o *e-mail* do cliente (está \`${mEmail[1].trim()}\`).`;
  }
  if (/telefone do cliente ausente/i.test(m)) {
    return 'Informar o *telefone/WhatsApp* do cliente (com DDD).';
  }
  if (/telefone incompleto ou inv[aá]lido/i.test(m)) {
    return 'Corrigir o *telefone/WhatsApp* do cliente (está incompleto, precisa de DDD + número).';
  }
  if (/cpf\/cnpj inv[aá]lido/i.test(m)) {
    return 'Conferir o *CPF/CNPJ* do cliente (quantidade de dígitos incorreta).';
  }
  if (/nome do cliente ausente/i.test(m)) {
    return 'Informar o *nome completo* do cliente.';
  }
  if (/valor total da venda ausente ou zerado/i.test(m)) {
    return 'Informar o *Valor total* da venda.';
  }
  if (/inconsist[êe]ncia financeira/i.test(m)) {
    return `Conferir os *valores da venda* (${m.replace(/^inconsist[êe]ncia financeira:\s*/i, '')}).`;
  }
  if (/existem \d+ aparelhos deste modelo no estoque|sem imei v[aá]lido/i.test(m)) {
    return 'Enviar *foto legível da etiqueta/IMEI* (ou digitar o IMEI) do aparelho vendido para identificar qual unidade dar baixa.';
  }
  if (/j[aá] est[aá] indispon[íi]vel\/vendido|j[aá] consta como vendido/i.test(m)) {
    return 'Conferir o *IMEI* enviado — este aparelho já consta como vendido no sistema.';
  }
  if (/imei\/serial inv[aá]lido ou com d[íi]gitos faltando/i.test(m)) {
    return 'Conferir o *IMEI/Serial* do aparelho (está incompleto ou com dígitos faltando).';
  }
  if (/modelo do aparelho ausente ou incompleto/i.test(m)) {
    return 'Informar o *modelo completo* do aparelho vendido.';
  }
  if (/forma de pagamento ausente/i.test(m)) {
    return 'Marcar a *forma de pagamento* da venda.';
  }
  return m;
}

/**
 * Monta a mensagem de reply individual que o bot envia respondendo a notinha
 * original no grupo VENDAS - SAÍDAS quando o dono confirma o disparo das pendências.
 */
export function formatarMensagemPendenciaGarantiaGrupo(params: {
  cliente: string;
  modelo: string;
  motivos: string[];
}): string {
  const cliente = (params.cliente || 'Cliente').trim();
  const modelo = (params.modelo || 'Aparelho').trim();
  const itensUnicos = Array.from(
    new Set(
      (params.motivos || [])
        .map((m) => humanizarMotivoPendenciaGarantia(m))
        .filter(Boolean)
    )
  ).slice(0, 4);

  const lista =
    itensUnicos.length > 0
      ? itensUnicos.map((i) => `• ${i}`).join('\n')
      : '• Conferir os dados faltantes/incorretos desta venda.';

  return (
    `🚨 *Pendência para emissão da garantia — ${cliente}*\n` +
    `📱 *Aparelho:* ${modelo}\n\n` +
    `*O que precisa ajustar:*\n` +
    `${lista}\n\n` +
    `_Assim que corrigirem/enviarem a informação aqui, avisem para emitirmos a notinha._`
  );
}

/**
 * Interpreta a resposta do dono no PV após receber o relatório de notas pausadas:
 * - 'enviar' → dispara 1 reply por notinha no grupo VENDAS - SAÍDAS e salva as pendências
 * - 'ignorar' → mantém apenas no privado e limpa a pergunta pendente
 */
export function interpretarRespostaEnvioPendenciasPv(texto: string): 'enviar' | 'ignorar' | null {
  const limpo = String(texto || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!limpo) return null;

  if (
    /^(?:1|sim|s|ok|manda|mandar|enviar|envia|cobrar|cobra|pode mandar|pode enviar|mandar pendencias|enviar pendencias|cobrar pendencias|cobrar no grupo|avisar no grupo|avisar equipe|manda no grupo|mandar no grupo|manda la)$/.test(
      limpo
    ) ||
    /\b(?:mandar|enviar|cobrar)\s+(?:as\s+)?pendencias\b/.test(limpo)
  ) {
    return 'enviar';
  }

  if (/^(?:2|nao|n|ignorar|cancelar|cancela|deixa|deixar|agora nao|depois|so aqui|manter no privado)$/.test(limpo)) {
    return 'ignorar';
  }

  return null;
}

