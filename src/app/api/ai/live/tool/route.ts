import { NextResponse } from 'next/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin } from '@/integrations/supabase/server';

export const runtime = 'nodejs';

type ToolPayload = {
  name?: string;
  args?: Record<string, any>;
};

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const { usuario } = acesso;
  const lojaId = usuario.lojaId;

  let body: ToolPayload;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Payload JSON inválido.' }, { status: 400 });
  }

  const name = String(body?.name || '').trim();
  const args = body?.args && typeof body.args === 'object' ? body.args : {};

  if (!name) {
    return NextResponse.json({ error: 'Nome da tool é obrigatório.' }, { status: 400 });
  }

  try {
    if (name === 'consultar_os') {
      const limite = Math.min(Math.max(Number(args.limite) || 5, 1), 10);
      let query = supabaseAdmin
        .from('ordens_servico')
        .select('id, numero_os, cliente_nome, aparelho, problema, status, valor_total, created_at')
        .order('created_at', { ascending: false })
        .limit(limite);

      if (lojaId) {
        query = query.eq('loja_id', lojaId);
      }

      if (args.status) {
        query = query.ilike('status', `%${String(args.status).trim()}%`);
      }

      if (args.busca) {
        const termo = String(args.busca).trim();
        query = query.or(
          `numero_os.ilike.%${termo}%,cliente_nome.ilike.%${termo}%,aparelho.ilike.%${termo}%`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;

      return NextResponse.json({
        ok: true,
        result: {
          total: data?.length ?? 0,
          ordens: data ?? [],
        },
      });
    }

    if (name === 'consultar_aparelhos') {
      const limite = Math.min(Math.max(Number(args.limite) || 5, 1), 10);
      let query = supabaseAdmin
        .from('aparelhos')
        .select('id, modelo, marca, imei, cor, capacidade, preco_venda, status, created_at')
        .order('created_at', { ascending: false })
        .limit(limite);

      if (lojaId) {
        query = query.eq('loja_id', lojaId);
      }

      if (args.status) {
        query = query.ilike('status', `%${String(args.status).trim()}%`);
      }

      if (args.busca) {
        const termo = String(args.busca).trim();
        query = query.or(
          `modelo.ilike.%${termo}%,marca.ilike.%${termo}%,imei.ilike.%${termo}%`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;

      return NextResponse.json({
        ok: true,
        result: {
          total: data?.length ?? 0,
          aparelhos: data ?? [],
        },
      });
    }

    if (name === 'atualizar_status_os') {
      const osId = String(args.os_id || '').trim();
      const novoStatus = String(args.novo_status || '').trim();

      if (!osId || !novoStatus) {
        return NextResponse.json(
          { ok: false, error: 'os_id e novo_status são obrigatórios.' },
          { status: 400 },
        );
      }

      let buscaQuery = supabaseAdmin
        .from('ordens_servico')
        .select('id, numero_os, status, loja_id')
        .or(`id.eq.${osId},numero_os.eq.${osId}`)
        .limit(1);

      if (lojaId) {
        buscaQuery = buscaQuery.eq('loja_id', lojaId);
      }

      const { data: encontrada, error: erroBusca } = await buscaQuery.maybeSingle();
      if (erroBusca) throw erroBusca;

      if (!encontrada) {
        return NextResponse.json({
          ok: false,
          error: `Ordem de serviço "${osId}" não encontrada para esta loja.`,
        });
      }

      const updatePayload: Record<string, any> = {
        status: novoStatus,
        updated_at: new Date().toISOString(),
      };
      if (args.observacao) {
        updatePayload.observacoes = String(args.observacao).trim();
      }

      let updateQuery = supabaseAdmin
        .from('ordens_servico')
        .update(updatePayload)
        .eq('id', encontrada.id);

      if (lojaId) {
        updateQuery = updateQuery.eq('loja_id', lojaId);
      }

      const { data: atualizada, error: erroUpdate } = await updateQuery
        .select('id, numero_os, cliente_nome, status')
        .single();

      if (erroUpdate) throw erroUpdate;

      return NextResponse.json({
        ok: true,
        result: {
          mensagem: `OS ${atualizada.numero_os || atualizada.id} atualizada para "${atualizada.status}".`,
          ordem: atualizada,
        },
      });
    }

    return NextResponse.json(
      { ok: false, error: `Tool "${name}" não reconhecida.` },
      { status: 400 },
    );
  } catch (err: any) {
    console.error(`[AI Live Tool] Erro ao executar ${name}:`, err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro interno ao executar ferramenta.' },
      { status: 500 },
    );
  }
}
