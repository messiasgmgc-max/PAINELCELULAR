import { ehNomeClienteGenerico, isVendaAtacado } from '@/lib/vendas/pendencias';
import { vendaCancelada } from '@/lib/vendas/situacao';

export interface AnexoTermoAssinado {
  tipo: 'termo_assinado';
  nome: string;
  url: string;
  caminho: string;
  adicionado_em: string;
  ativado_em: string;
  aceite_termo: true;
  cliente_nome: string;
  cliente_cpf_mascarado?: string;
  ip?: string | null;
  user_agent?: string | null;
  metodo: 'auto_cadastro_cliente';
}

export interface AnexoAguardandoAtivacao {
  tipo: 'aguardando_ativacao';
  criado_em: string;
  telefone_sugerido?: string | null;
  nome_sugerido?: string | null;
}

export interface StatusAtivacaoGarantia {
  status: 'ativada' | 'pendente' | 'nao_aplicavel';
  podeAtivar: boolean;
  aguardandoLink: boolean;
  ativadoEm: string | null;
  assinaturaUrl: string | null;
  clienteNomeAssinado: string | null;
}

export interface PayloadAtivacaoGarantia {
  nome: string;
  cpf: string;
  telefone: string;
  email: string;
  instagram?: string | null;
  dataNascimento?: string | null;
  aceiteTermo: boolean;
  assinaturaDataUrl?: string | null;
}

export function somenteDigitos(valor: unknown): string {
  return String(valor ?? '').replace(/\D/g, '');
}

/**
 * Valida CPF brasileiro verificando os dois dígitos verificadores
 * e rejeitando sequências com todos os dígitos iguais.
 */
export function validarCpf(valor: unknown): boolean {
  const d = somenteDigitos(valor);
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += Number(d[i]) * (10 - i);
  }
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== Number(d[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += Number(d[i]) * (11 - i);
  }
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  return resto === Number(d[10]);
}

export function formatarCpf(valor: unknown): string {
  const d = somenteDigitos(valor).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function formatarTelefoneBr(valor: unknown): string {
  const d = somenteDigitos(valor).replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function validarEmail(valor: unknown): boolean {
  const email = String(valor ?? '').trim().toLowerCase();
  if (!email || email === 'sem@email.com') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function validarAssinaturaDataUrl(valor: unknown): string | null {
  if (!valor) return null;
  const texto = String(valor).trim();
  if (!texto) return null;
  if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(texto)) {
    return null;
  }
  // Limite de segurança (~250 KB em base64)
  if (texto.length > 350_000) {
    return null;
  }
  return texto;
}

export function validarPayloadAtivacao(
  raw: Record<string, unknown> | null | undefined
): { ok: true; dados: PayloadAtivacaoGarantia } | { ok: false; erro: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, erro: 'Dados inválidos.' };
  }

  const nome = String(raw.nome ?? '').replace(/\s+/g, ' ').trim();
  if (nome.length < 5 || nome.split(' ').filter((p) => p.length >= 2).length < 2) {
    return { ok: false, erro: 'Informe seu nome completo (nome e sobrenome).' };
  }

  const cpfDigitos = somenteDigitos(raw.cpf);
  if (!validarCpf(cpfDigitos)) {
    return { ok: false, erro: 'CPF inválido. Confira os 11 dígitos.' };
  }

  const telDigitos = somenteDigitos(raw.telefone).replace(/^55(?=\d{10,11}$)/, '');
  if (telDigitos.length < 10 || telDigitos.length > 11 || /^0+$/.test(telDigitos)) {
    return { ok: false, erro: 'Informe um WhatsApp válido com DDD.' };
  }

  const email = String(raw.email ?? '').trim().toLowerCase();
  if (!validarEmail(email)) {
    return { ok: false, erro: 'Informe um e-mail válido para receber sua notinha.' };
  }

  if (raw.aceiteTermo !== true) {
    return { ok: false, erro: 'É necessário concordar com o Termo de Garantia para ativar.' };
  }

  const assinaturaLimpa = validarAssinaturaDataUrl(raw.assinaturaDataUrl);
  if (raw.assinaturaDataUrl && !assinaturaLimpa) {
    return { ok: false, erro: 'Assinatura inválida. Tente assinar novamente.' };
  }

  const instagram = String(raw.instagram ?? '').trim().replace(/^@+/, '').slice(0, 50) || null;
  const dataNascBruta = String(raw.dataNascimento ?? '').trim();
  const dataNascimento = /^\d{4}-\d{2}-\d{2}$/.test(dataNascBruta) ? dataNascBruta : null;

  return {
    ok: true,
    dados: {
      nome,
      cpf: formatarCpf(cpfDigitos),
      telefone: formatarTelefoneBr(telDigitos),
      email,
      instagram,
      dataNascimento,
      aceiteTermo: true,
      assinaturaDataUrl: assinaturaLimpa,
    },
  };
}

export function extrairAtivacaoDosAnexos(anexos: unknown): AnexoTermoAssinado | null {
  if (!Array.isArray(anexos)) return null;
  const achado = anexos.find(
    (a): a is AnexoTermoAssinado =>
      Boolean(a) && typeof a === 'object' && (a as Record<string, unknown>).tipo === 'termo_assinado'
  );
  return achado || null;
}

/**
 * Extrai a imagem/URL da assinatura do cliente a partir da venda (campo direto ou
 * anexo `termo_assinado`). Aceita data URL (PNG/JPEG/WEBP) ou URL HTTP(S).
 */
export function extrairAssinaturaClienteDaVenda(
  venda: Record<string, unknown> | null | undefined
): string | null {
  if (!venda || typeof venda !== 'object') return null;
  const candidatos = [
    venda.assinaturaClienteUrl,
    venda.assinatura_cliente_url,
    venda.assinatura_cliente,
    extrairAtivacaoDosAnexos(venda.anexos)?.url,
  ];
  for (const cand of candidatos) {
    if (typeof cand !== 'string') continue;
    const limpo = cand.trim();
    if (!limpo) continue;
    if (
      /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(limpo) ||
      /^https?:\/\/\S+$/i.test(limpo)
    ) {
      return limpo;
    }
  }
  return null;
}

export function extrairMarcadorAguardandoAtivacao(anexos: unknown): AnexoAguardandoAtivacao | null {
  if (!Array.isArray(anexos)) return null;
  const achado = anexos.find(
    (a): a is AnexoAguardandoAtivacao =>
      Boolean(a) && typeof a === 'object' && (a as Record<string, unknown>).tipo === 'aguardando_ativacao'
  );
  return achado || null;
}

export function statusAtivacaoGarantia(
  venda: Record<string, unknown> | null | undefined,
  cliente: Record<string, unknown> | null | undefined
): StatusAtivacaoGarantia {
  if (!venda || vendaCancelada(venda) || isVendaAtacado(venda)) {
    return {
      status: 'nao_aplicavel',
      podeAtivar: false,
      aguardandoLink: false,
      ativadoEm: null,
      assinaturaUrl: null,
      clienteNomeAssinado: null,
    };
  }

  const termoAssinado = extrairAtivacaoDosAnexos(venda.anexos);
  if (termoAssinado) {
    return {
      status: 'ativada',
      podeAtivar: false,
      aguardandoLink: false,
      ativadoEm: termoAssinado.ativado_em || termoAssinado.adicionado_em || null,
      assinaturaUrl: termoAssinado.url || null,
      clienteNomeAssinado: termoAssinado.cliente_nome || null,
    };
  }

  const marcadorAguardando = extrairMarcadorAguardandoAtivacao(venda.anexos);
  const nomeVenda = String(venda.clienteNome ?? '').trim();
  const nomeEhPendente =
    !nomeVenda ||
    ehNomeClienteGenerico(nomeVenda) ||
    /aguardando\s+(?:cliente|link|cadastro)/i.test(nomeVenda);
  const cpfValido = validarCpf(cliente?.cpf);
  const emailValido = validarEmail(cliente?.email);

  const podeAtivar = Boolean(marcadorAguardando || nomeEhPendente || !cpfValido || !emailValido);

  return {
    status: podeAtivar ? 'pendente' : 'nao_aplicavel',
    podeAtivar,
    aguardandoLink: Boolean(marcadorAguardando || nomeEhPendente),
    ativadoEm: null,
    assinaturaUrl: null,
    clienteNomeAssinado: null,
  };
}

export function montarAnexosComTermoAssinado(
  anexosAtuais: unknown,
  novoTermo: AnexoTermoAssinado
): Array<Record<string, unknown>> {
  const lista = Array.isArray(anexosAtuais) ? (anexosAtuais as Array<Record<string, unknown>>) : [];
  const filtrados = lista.filter(
    (a) => a && typeof a === 'object' && a.tipo !== 'aguardando_ativacao' && a.tipo !== 'termo_assinado'
  );
  return [...filtrados, novoTermo as unknown as Record<string, unknown>];
}
