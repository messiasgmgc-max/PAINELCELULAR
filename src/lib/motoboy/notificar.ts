import { enviarTextoWhatsApp } from '@/lib/whatsappService';
import {
  telefoneParaWhatsApp,
  textoClienteEmRota,
  textoNotificacaoMotoboy,
  type DadosEntregaNotificacao,
} from './entregas';

export interface ResultadoEnvioWhatsApp {
  enviado: boolean;
  motivo?: 'sem_telefone' | 'falha';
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
  origin: string;
  lojaId?: string | null;
}): Promise<ResultadoEnvioWhatsApp> {
  const destino = telefoneParaWhatsApp(params.telefoneCliente);
  if (!destino) return { enviado: false, motivo: 'sem_telefone' };

  try {
    const base = params.origin.replace(/\/$/, '');
    const texto = textoClienteEmRota({
      clienteNome: params.clienteNome,
      numeroVenda: params.numeroVenda,
      aparelhoDescricao: params.aparelhoDescricao,
      motoboyNome: params.motoboyNome,
      reciboLink: `${base}/recibo/${params.vendaId}`,
    });
    const res = await enviarTextoWhatsApp({ lojaId: params.lojaId, telefone: destino, texto });
    return res.success ? { enviado: true } : { enviado: false, motivo: 'falha' };
  } catch (err) {
    console.warn('[Motoboy] Falha ao avisar cliente que saiu em rota:', err);
    return { enviado: false, motivo: 'falha' };
  }
}
