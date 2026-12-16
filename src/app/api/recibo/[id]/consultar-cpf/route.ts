import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  formatarCpf,
  somenteDigitos,
  statusAtivacaoGarantia,
  validarCpf,
} from '@/lib/recibo/ativacaoGarantia';
import { idReciboValido } from '@/lib/recibo/publico';

export const dynamic = 'force-dynamic';

/**
 * Consulta cliente recorrente por CPF exato durante o auto-cadastro no link de garantia.
 * Só funciona enquanto a venda ainda está aguardando ativação (`podeAtivar === true`).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const { id } = await params;
    if (!idReciboValido(id)) {
      return NextResponse.json({ encontrado: false }, { status: 404, headers });
    }

    const body = await request.json().catch(() => null);
    const cpfDigitos = somenteDigitos(body?.cpf);
    if (!validarCpf(cpfDigitos)) {
      return NextResponse.json({ encontrado: false }, { status: 200, headers });
    }

    const { data: venda } = await supabaseAdmin
      .from('vendas')
      .select('id, loja_id, clienteId, clienteNome, tipoEntrega, descricao, status, anexos')
      .eq('id', id)
      .maybeSingle();

    if (!venda || !venda.loja_id) {
      return NextResponse.json({ encontrado: false }, { status: 404, headers });
    }

    let clienteAtual: Record<string, unknown> | null = null;
    if (venda.clienteId) {
      const { data } = await supabaseAdmin
        .from('clientes')
        .select('nome, cpf, telefone, email')
        .eq('id', venda.clienteId)
        .eq('loja_id', venda.loja_id)
        .maybeSingle();
      clienteAtual = data;
    }

    const ativacao = statusAtivacaoGarantia(venda as Record<string, unknown>, clienteAtual);
    if (!ativacao.podeAtivar) {
      return NextResponse.json({ encontrado: false }, { status: 200, headers });
    }

    const cpfFormatado = formatarCpf(cpfDigitos);
    const { data: encontrados } = await supabaseAdmin
      .from('clientes')
      .select('nome, telefone, email, cpf')
      .eq('loja_id', venda.loja_id)
      .in('cpf', [cpfFormatado, cpfDigitos])
      .limit(1);

    const cliente = encontrados?.[0];
    if (!cliente) {
      return NextResponse.json({ encontrado: false }, { status: 200, headers });
    }

    return NextResponse.json(
      {
        encontrado: true,
        nome: cliente.nome || '',
        telefone: cliente.telefone || '',
        email: cliente.email && cliente.email !== 'sem@email.com' ? cliente.email : '',
      },
      { headers }
    );
  } catch (err) {
    console.error('[recibo/consultar-cpf]', err);
    return NextResponse.json({ encontrado: false }, { status: 200, headers });
  }
}
