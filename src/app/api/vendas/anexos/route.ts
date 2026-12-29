import { after, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { lojaEfetiva } from '@/lib/auth/acesso';
import { TAMANHO_MAXIMO_ANEXO, caminhoDoAnexo, extensaoDoAnexo, type AnexoVenda, type TipoAnexo } from '@/lib/vendas/vendaSimples';
import { enviarAnexoVendaNoGrupoWhatsApp, type VendaParaNotificacaoGrupo } from '@/lib/whatsapp/notificarVendaGrupo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fotos de uma venda: termo de garantia assinado, comprovante de pagamento e foto do aparelho de upgrade.
 * Ficam no bucket privado `vendas-anexos`; o painel só recebe links assinados de 1 hora.
 */

const BUCKET = 'vendas-anexos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION = 'Falta rodar supabase/migrations/20261206_fechamento_loja.sql no Supabase para guardar as fotos.';

function erro(mensagem: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error: mensagem, ...extra }, { status });
}

function faltaMigration(mensagem: string): boolean {
  return /anexos|bucket not found|does not exist|schema cache/i.test(mensagem);
}

async function vendaDaLoja(vendaId: string, lojaId: string): Promise<{ anexos: AnexoVenda[] } | 'sem_migration' | null> {
  const { data, error } = await supabaseAdmin.from('vendas').select('id, anexos').eq('id', vendaId).eq('loja_id', lojaId).maybeSingle();
  if (error) {
    if (faltaMigration(error.message)) return 'sem_migration';
    throw error;
  }
  if (!data) return null;
  return { anexos: Array.isArray(data.anexos) ? (data.anexos as AnexoVenda[]) : [] };
}

export async function GET(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const { searchParams } = new URL(request.url);
    const lojaId = lojaEfetiva(acesso.usuario, searchParams.get('loja_id'));
    const vendaId = searchParams.get('vendaId') || '';
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    if (!UUID.test(vendaId)) return erro('Venda inválida.');

    const venda = await vendaDaLoja(vendaId, lojaId);
    if (venda === 'sem_migration') return erro(MIGRATION, 503, { migrationPendente: true });
    if (!venda) return erro('Venda não encontrada.', 404);

    const anexosBrutos = venda.anexos as unknown as Array<Record<string, unknown>>;
    const anexos = (
      await Promise.all(
        anexosBrutos.map(async (a) => {
          if (!a || typeof a !== 'object') return null;
          const tipo = String(a.tipo || '');
          // Ignora marcadores internos que não são fotos/assinaturas visualizáveis.
          if (tipo === 'aguardando_ativacao' || tipo === 'pedido_cancelamento') return null;

          const caminho = typeof a.caminho === 'string' ? a.caminho.trim() : '';
          const urlInline = typeof a.url === 'string' ? a.url.trim() : '';

          if (urlInline) {
            return {
              ...a,
              tipo,
              caminho,
              url: urlInline,
              em: (a.ativado_em as string) || (a.adicionado_em as string) || (a.em as string) || '',
              enviado_por: (a.cliente_nome as string) || (a.enviado_por as string) || (tipo === 'termo_assinado' ? 'Cliente' : 'Equipe'),
            };
          }

          if (tipo === 'termo_assinado') {
            let urlFinal: string | null = null;
            if (caminho) {
              const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(caminho, 3600);
              urlFinal = data?.signedUrl || null;
            }
            if (!urlFinal) return null;
            return {
              ...a,
              tipo: 'termo_assinado',
              caminho,
              url: urlFinal,
              em: (a.ativado_em as string) || (a.adicionado_em as string) || (a.em as string) || '',
              enviado_por: (a.cliente_nome as string) || (a.enviado_por as string) || 'Cliente',
            };
          }

          if (!caminho) return null;
          const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(caminho, 3600);
          return { ...a, url: data?.signedUrl || null };
        })
      )
    ).filter(Boolean);
    return NextResponse.json({ ok: true, anexos });
  } catch (err) {
    console.error('Erro ao listar anexos da venda:', err);
    return erro('Não foi possível abrir as fotos da venda.', 500);
  }
}

export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;

    const form = await request.formData();
    const lojaId = lojaEfetiva(usuario, String(form.get('loja_id') || '') || null);
    const vendaId = String(form.get('vendaId') || '');
    const tipo = String(form.get('tipo') || '') as TipoAnexo;
    const arquivo = form.get('arquivo');

    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    if (!UUID.test(vendaId)) return erro('Venda inválida.');
    if (tipo !== 'termo' && tipo !== 'comprovante' && tipo !== 'upgrade' && tipo !== 'aparelho') {
      return erro('Diga se a foto é do termo, do comprovante, do aparelho vendido ou do upgrade.');
    }
    if (!(arquivo instanceof File) || arquivo.size === 0) return erro('Nenhuma foto enviada.');
    if (arquivo.size > TAMANHO_MAXIMO_ANEXO) return erro('A foto passa de 8 MB. Tire outra com menos qualidade.');
    const extensao = extensaoDoAnexo(arquivo.type);
    if (!extensao) return erro('Envie uma foto (JPG, PNG, WEBP) ou um PDF.');

    const venda = await vendaDaLoja(vendaId, lojaId);
    if (venda === 'sem_migration') return erro(MIGRATION, 503, { migrationPendente: true });
    if (!venda) return erro('Venda não encontrada.', 404);

    const agora = new Date();
    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const dataUrl = `data:${arquivo.type};base64,${buffer.toString('base64')}`;
    const nomeArquivo = arquivo.name || `${tipo}.${extensao}`;

    // Guarda o arquivo diretamente em base64 em `vendas.anexos` (carregamento instantâneo no site
    // e envio imediato junto com a mensagem da venda no WhatsApp, sem depender de download no Storage).
    let caminho = '';
    const caminhoTentativa = caminhoDoAnexo(lojaId, vendaId, tipo, extensao, agora);
    try {
      const envio = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(caminhoTentativa, buffer, { contentType: arquivo.type, upsert: false });
      if (!envio.error) {
        caminho = caminhoTentativa;
      }
    } catch {
      // Storage opcional: a imagem já está salva em base64 no registro da venda.
    }

    const anexo: AnexoVenda = {
      tipo,
      caminho,
      url: dataUrl,
      nome: nomeArquivo,
      enviado_por: usuario.nome || usuario.email,
      em: agora.toISOString(),
    };
    const { data: vendaAtualizada, error } = await supabaseAdmin
      .from('vendas')
      .update({ anexos: [...venda.anexos, anexo] })
      .eq('id', vendaId)
      .eq('loja_id', lojaId)
      .select('*')
      .maybeSingle();
    if (error) {
      if (caminho) await supabaseAdmin.storage.from(BUCKET).remove([caminho]);
      throw error;
    }

    // Se esta venda já teve notificação enviada no grupo do WhatsApp (upload posterior
    // via Minha Área / Fechamento / Vendas), encaminha automaticamente a foto nova no grupo.
    const enviarNoGrupoDepois = String(form.get('aguardarNotificacaoVenda') || '') !== '1';
    if (enviarNoGrupoDepois && vendaAtualizada) {
      const chaveNotif = `notificacao_venda_grupo:${lojaId}:${vendaId}`;
      after(async () => {
        try {
          const { data: jaNotif } = await supabaseAdmin
            .from('whatsapp_antiflood_cache')
            .select('chave')
            .eq('chave', chaveNotif)
            .limit(1);
          if (Array.isArray(jaNotif) && jaNotif.length > 0) {
            await enviarAnexoVendaNoGrupoWhatsApp({
              supabase: supabaseAdmin,
              lojaId,
              venda: vendaAtualizada as VendaParaNotificacaoGrupo,
              anexo: { tipo, caminho: caminho || null, url: dataUrl, nome: nomeArquivo },
            });
          }
        } catch (errGrp) {
          console.warn('[vendas/anexos] Aviso ao encaminhar anexo ao grupo:', errGrp);
        }
      });
    }

    return NextResponse.json({ ok: true, anexo });
  } catch (err) {
    console.error('Erro ao guardar anexo da venda:', err);
    return erro('Não foi possível guardar a foto. Tente de novo.', 500);
  }
}
