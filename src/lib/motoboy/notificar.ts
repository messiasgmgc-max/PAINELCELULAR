import { enviarTextoWhatsApp } from '@/lib/whatsappService';
import { urlConfirmacaoEntrega } from './confirmacao';
import {
  mensagemMotoboyChegouParaCliente,
  telefoneParaWhatsApp,
  textoClienteEmRota,
  textoNotificacaoMotoboy,
  type DadosEntregaNotificacao,
} from './entregas';

export interface ResultadoEnvioWhatsApp {
  enviado: boolean;
  motivo?: 'sem_telefone' | 'falha';
}

export interface ResultadoNotificacaoChegada {
  ok: boolean;
  motivo?: string;
}

export async function notificarMotoboyNovaEntrega(
  telefoneMotoboy: string | null | undefined,
  dados: DadosEntregaNotificacao,
  origin: string,
  lojaId?: string | null,
): Promise<ResultadoEnvioWhatsApp> {
  const destino = telefoneParaWhatsApp(telefoneMotoboy);
  if (!destino) return { enviado: false, motivo: 'sem_telefone' };

  try {
    const texto = textoNotificacaoMotoboy(dados, origin);
    const res = await enviarTextoWhatsApp({ lojaId, telefone: destino, texto });
    return res.success ? { enviado: true } : { enviado: false, motivo: 'falha' };
  } catch (err) {
    console.warn('[Motoboy] Falha ao notificar motoboy no WhatsApp:', err);
    return { enviado: false, motivo: 'falha' };
  }
}

export async function notificarClienteEmRota(params: {
  telefoneCliente: string | null | undefined;
  clienteNome?: string | null;
  numeroVenda: string;
  aparelhoDescricao?: string | null;
  motoboyNome?: string | null;
  vendaId: string;
  token?: string | null;
  origin: string;
  lojaId?: string | null;
}): Promise<ResultadoEnvioWhatsApp> {
  const destino = telefoneParaWhatsApp(params.telefoneCliente);
  if (!destino) return { enviado: false, motivo: 'sem_telefone' };

  try {
    const base = params.origin.replace(/\/$/, '');
    const confirmacaoLink = params.token ? urlConfirmacaoEntrega(params.token, base) : null;
    const texto = textoClienteEmRota({
      clienteNome: params.clienteNome,
      numeroVenda: params.numeroVenda,
      aparelhoDescricao: params.aparelhoDescricao,
      motoboyNome: params.motoboyNome,
      reciboLink: `${base}/recibo/${params.vendaId}`,
      confirmacaoLink,
    });
    const res = await enviarTextoWhatsApp({ lojaId: params.lojaId, telefone: destino, texto });
    return res.success ? { enviado: true } : { enviado: false, motivo: 'falha' };
  } catch (err) {
    console.warn('[Motoboy] Falha ao avisar cliente que saiu em rota:', err);
    return { enviado: false, motivo: 'falha' };
  }
}

export async function notificarClienteMotoboyChegou(params: {
  telefoneCliente: string | null | undefined;
  clienteNome?: string | null;
  motoboyNome?: string | null;
  aparelhoDescricao?: string | null;
  numeroVenda?: string | null;
  enderecoEntrega?: string | null;
  lojaNome?: string | null;
  lojaId?: string | null;
  token?: string | null;
  origin?: string | null;
  enviarTexto?: typeof enviarTextoWhatsApp;
}): Promise<ResultadoNotificacaoChegada> {
  const destino = telefoneParaWhatsApp(params.telefoneCliente);
  if (!destino) {
    return { ok: false, motivo: 'Cliente sem telefone válido para WhatsApp.' };
  }

  try {
    const confirmacaoLink =
      params.token && params.origin ? urlConfirmacaoEntrega(params.token, params.origin) : null;
    const texto = mensagemMotoboyChegouParaCliente({
      clienteNome: params.clienteNome,
      motoboyNome: params.motoboyNome,
      aparelhoDescricao: params.aparelhoDescricao,
      numeroVenda: params.numeroVenda,
      enderecoEntrega: params.enderecoEntrega,
      lojaNome: params.lojaNome,
      confirmacaoLink,
    });
    const sender = params.enviarTexto ?? enviarTextoWhatsApp;
    const res = await sender({ lojaId: params.lojaId, telefone: destino, texto });
    if (res.success) {
      return { ok: true };
    }
    return { ok: false, motivo: res.error || 'Não foi possível enviar a mensagem no WhatsApp.' };
  } catch (err: any) {
    console.warn('[Motoboy] Falha ao avisar cliente que motoboy chegou:', err);
    return { ok: false, motivo: err?.message || 'WhatsApp indisponível no momento.' };
  }
}
