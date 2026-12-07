import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { lojaEfetiva } from '@/lib/auth/acesso';
import { TAMANHO_MAXIMO_ANEXO, extensaoDoAnexo } from '@/lib/vendas/vendaSimples';
import { numeroDaSaida, type EventoSaida, type FotoSaida } from '@/lib/atacado/saidas';
import { registrarLog } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Foto de uma saída de atacado (aparelhos na mão do lojista, comprovante). Bucket privado `vendas-anexos`. */

const BUCKET = 'vendas-anexos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function erro(mensagem: string, status = 400) {
  return NextResponse.json({ ok: false, error: mensagem }, { status });
}

export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const form = await request.formData();
    const lojaId = lojaEfetiva(usuario, null);
    const id = String(form.get('id') || '');
    const arquivo = form.get('arquivo');

    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    if (!UUID.test(id)) return erro('Saída inválida.');
    if (!(arquivo instanceof File) || arquivo.size === 0) return erro('Nenhuma foto enviada.');
    if (arquivo.size > TAMANHO_MAXIMO_ANEXO) return erro('A foto passa de 8 MB. Tire outra com menos qualidade.');
    const extensao = extensaoDoAnexo(arquivo.type);
    if (!extensao) return erro('Envie uma foto (JPG, PNG, WEBP) ou um PDF.');

    const { data: saida, error } = await supabaseAdmin.from('saidas_atacado').select('id, fotos, eventos, lojista_nome').eq('id', id).eq('loja_id', lojaId).maybeSingle();
    if (error) throw error;
    if (!saida) return erro('Saída não encontrada.', 404);

    const agora = new Date();
    const quem = usuario.nome || usuario.email;
    const caminho = `${lojaId}/atacado/${id}/foto-${agora.getTime()}.${extensao}`;
    const envio = await supabaseAdmin.storage.from(BUCKET).upload(caminho, Buffer.from(await arquivo.arrayBuffer()), { contentType: arquivo.type, upsert: false });
    if (envio.error) throw envio.error;

    const foto: FotoSaida = { caminho, enviado_por: quem, em: agora.toISOString() };
    const fotos = [...(Array.isArray(saida.fotos) ? (saida.fotos as FotoSaida[]) : []), foto];
    const eventos = [...(Array.isArray(saida.eventos) ? (saida.eventos as EventoSaida[]) : []), { tipo: 'foto', por: quem, em: foto.em, detalhe: 'Foto anexada' } satisfies EventoSaida];
    const { error: erroUpdate } = await supabaseAdmin.from('saidas_atacado').update({ fotos, eventos }).eq('id', id).eq('loja_id', lojaId);
    if (erroUpdate) {
      await supabaseAdmin.storage.from(BUCKET).remove([caminho]);
      throw erroUpdate;
    }
    await registrarLog({
      loja_id: lojaId,
      usuario_id: usuario.id,
      usuario_email: usuario.email,
      usuario_nome: usuario.nome,
      tipo_evento: 'estoque',
      acao: 'Foto da saída de atacado',
      detalhes: `Saída #${numeroDaSaida(id)} (${saida.lojista_nome}): foto anexada`,
    });
    return NextResponse.json({ ok: true, foto, total: fotos.length });
  } catch (err) {
    console.error('Erro ao guardar foto da saída de atacado:', err);
    return erro('Não foi possível guardar a foto. Tente de novo.', 500);
  }
}
