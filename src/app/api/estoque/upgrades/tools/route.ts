import { after, NextResponse } from 'next/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { compararUpgradeUsb } from '@/lib/estoque/upgradeUsb';
import { avisarUpgrade } from '@/lib/whatsapp/notificarSaidaEstoque';

const headers = { 'Cache-Control': 'private, no-store' };
const erro = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export async function GET(request: Request) {
  const acesso = await exigirAcesso(request, { papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const loja = acesso.usuario.lojaId;
  if (!loja) return erro('Conta sem loja vinculada.', 403);
  const pagina = new URL(request.url).searchParams.get('pagina') || '0';
  if (!/^\d{1,4}$/.test(pagina)) return erro('Página inválida.', 400);
  const inicio = Number(pagina) * 25;
  const { data, error } = await supabaseAdmin.from('fila_upgrades')
    .select('id, venda_id, dados, versao').eq('loja_id', loja).eq('estado', 'pendente')
    .order('criado_em', { ascending: false }).order('id').range(inicio, inicio + 25);
  if (error) return erro('Não foi possível carregar a fila de upgrades.', 503);
  const fila = data || [];
  return NextResponse.json({
    lista: fila.slice(0, 25).map(item => ({
      id: item.id, venda: String(item.venda_id).replace(/-/g, '').slice(-6).toUpperCase(), versao: item.versao,
      modelo: String(item.dados?.modelo || ''), capacidade: String(item.dados?.capacidade || ''),
      cor: String(item.dados?.cor || ''), bateria: String(item.dados?.saude_bateria || ''),
      imeiFinal: String(item.dados?.imei || '').replace(/\D/g, '').slice(-4),
    })),
    temMais: fila.length > 25,
  }, { headers });
}

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request, { papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const usuario = acesso.usuario;
  const loja = usuario.lojaId;
  if (!loja) return erro('Conta sem loja vinculada.', 403);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !uuid.test(body.id) || !Number.isSafeInteger(body.versao) || !body.leitura || typeof body.leitura !== 'object' || Array.isArray(body.leitura)) {
    return erro('Selecione um upgrade e conecte o aparelho.', 400);
  }

  const { data: item, error } = await supabaseAdmin.from('fila_upgrades').select('dados, estado, versao')
    .eq('loja_id', loja).eq('id', body.id).maybeSingle();
  if (error) return erro('Não foi possível consultar o upgrade.', 503);
  if (!item || item.estado !== 'pendente' || item.versao !== body.versao) {
    return erro('O upgrade já foi alterado ou encerrado. Atualize a fila.', 409);
  }

  const comparacao = compararUpgradeUsb(item.dados || {}, body.leitura);
  if ('erro' in comparacao) return erro(comparacao.erro, 409);
  if (comparacao.bateriaDivergente && body.confirmarBateria !== true) {
    return NextResponse.json({ revisarBateria: comparacao.bateriaDivergente }, { headers });
  }

  const { error: erroCadastro } = await supabaseAdmin.rpc('conferir_upgrade', {
    p_loja: loja, p_id: body.id, p_versao: body.versao, p_acao: 'aprovado',
    p_dados: comparacao.dados,
    p_motivo: comparacao.bateriaDivergente ? `Conferência USB: ${comparacao.bateriaDivergente}` : 'Conferência pelo Phone Center Tools (USB)',
    p_usuario: usuario.id, p_nome: usuario.nome || usuario.email,
  });
  if (erroCadastro) return erro(erroCadastro.code === 'P0001' ? erroCadastro.message : 'Não foi possível concluir a entrada no estoque.', 409);
  after(async () => { await avisarUpgrade(supabaseAdmin, loja, body.id, true).catch(console.warn); });
  return NextResponse.json({ cadastrado: true }, { headers });
}
