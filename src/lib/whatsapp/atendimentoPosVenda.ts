import { auditarN8n } from './auditoriaN8n';
import { createHash } from 'node:crypto';
import { supabaseAdmin as db } from '@/integrations/supabase/server';
import { formatarTelefoneWhatsApp } from '@/lib/whatsappService';
import { vendaCancelada } from '@/lib/vendas/situacao';

const janela = 48 * 60 * 60 * 1000;
type Turno = { papel: 'cliente' | 'assistente'; texto: string };

function chaveContato(loja: string, telefone: string) {
  const fone = formatarTelefoneWhatsApp(telefone);
  const numero = fone.replace(/^(55\d{2})9([6-9]\d{7})$/, '$1$2');
  return createHash('sha256').update(loja + ':' + numero).digest('hex');
}

function limparMensagem(texto: string) {
  return texto.replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[e-mail]')
    .replace(/(?:\d[ .()+-]*){7,}/g, '[número]')
    .trim().slice(0, 800);
}

export async function registrarLinkPosVenda(loja: string, fone: string, venda: string) {
  const { error } = await db.from('whatsapp_atendimento_conversas').upsert({
    loja_id: loja, contato_hash: chaveContato(loja, fone), final_telefone: fone.replace(/\D/g, '').slice(-4),
    venda_id: venda, turnos: [], aberto_em: new Date().toISOString(), atualizado_em: new Date().toISOString(),
  }, { onConflict: 'loja_id,contato_hash' });
  if (error) console.warn('[Pós-venda] Não foi possível registrar contexto.', error.code);
}

async function ativo(loja: string) {
  const { data, error } = await db.from('whatsapp_atendimento_config').select('ativo').eq('loja_id', loja).maybeSingle();
  return !error && data?.ativo === true;
}

export async function tratarPosVenda(loja: string, telefoneJid: string, mensagem: string, enviar: (resposta: string) => Promise<boolean>) {
  const match = /^(\d{10,15})(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.exec(telefoneJid);
  if (!match || !mensagem || /^\s*!/.test(mensagem)) return false;
  const { data: conversa } = await db.from('whatsapp_atendimento_conversas')
    .select('id,venda_id,pausa,turnos,aberto_em,atualizado_em').eq('loja_id', loja)
    .eq('contato_hash', chaveContato(loja, '+' + match[1])).maybeSingle();
  if (!conversa) return false;

  // Conversas de clientes conhecidas não seguem para o copiloto interno.
  if (conversa.pausa || Date.now() - Date.parse(conversa.aberto_em) >= janela || !await ativo(loja)) return true;

  const url = process.env.N8N_POS_VENDA_URL;
  const token = process.env.N8N_POS_VENDA_TOKEN;
  if (!url || !token) return true;

  const { data: venda } = await db.from('vendas').select('id,status,dados_cliente_pendente')
    .eq('loja_id', loja).eq('id', conversa.venda_id).maybeSingle();
  if (!venda || vendaCancelada(venda)) return true;

  const texto = limparMensagem(mensagem);
  if (!texto) return true;
  const breve = texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!breve || /^(ok(?:ay)?|obrigad[oa]|valeu|beleza|certo|entendi|fechado)(?: mesmo| muito)?$/.test(breve)) return true;
  const anteriores = (Array.isArray(conversa.turnos) ? conversa.turnos as Turno[] : []).slice(-11);
  const turnos: Turno[] = [...anteriores, { papel: 'cliente', texto }];
  const salvar = async (dados: Record<string, unknown>) => {
    const { data } = await db.from('whatsapp_atendimento_conversas')
      .update({ ...dados, atualizado_em: new Date().toISOString() }).eq('id', conversa.id)
      .eq('loja_id', loja).eq('atualizado_em', conversa.atualizado_em).select('id').maybeSingle();
    return Boolean(data);
  };

  const auditar = (resultado: Parameters<typeof auditarN8n>[2]) => auditarN8n(loja, 'pos-venda', resultado);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-phonecenter-token': token },
      body: JSON.stringify({ turnos, contexto: 'A loja enviou link para preencher os dados e assinar a notinha de compra.' }),
      cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) { await auditar('falha_n8n'); return true; }
    const decisao = await r.json();
    if (decisao.acao === 'humano') {
      await auditar(await salvar({ pausa: true, turnos }) ? 'humano' : 'sem_envio');
      return true;
    }
    const resposta = typeof decisao.texto === 'string' ? decisao.texto.trim() : '';
    if (decisao.acao !== 'responder' || !resposta || resposta.length > 420 || /https?:|\b\d{7,}\b/i.test(resposta)) {
      await salvar({ turnos });
      await auditar('silenciado');
      return true;
    }
    if (await ativo(loja) && await salvar({ turnos })) {
      const enviado = await enviar(resposta);
      await auditar(enviado ? 'enviado' : 'falha_envio');
      if (enviado) {
        const { data: atual } = await db.from('whatsapp_atendimento_conversas').select('turnos,atualizado_em').eq('id', conversa.id).eq('loja_id', loja).maybeSingle();
        if (atual && JSON.stringify(atual.turnos) === JSON.stringify(turnos)) {
          await db.from('whatsapp_atendimento_conversas').update({
            turnos: [...turnos, { papel: 'assistente', texto: limparMensagem(resposta) }].slice(-12),
          }).eq('id', conversa.id).eq('loja_id', loja).eq('atualizado_em', atual.atualizado_em);
        }
      }
    } else await auditar('sem_envio');
  } catch {
    await auditar('falha_n8n');
    console.warn('[Pós-venda] n8n indisponível ou resposta inválida.');
  }
  return true;
}
