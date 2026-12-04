'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { gerarPixCopiaECola } from '@/lib/pix/brcode';
import { qrCodeDataUrl } from '@/components/PixQrModal';
import { AlertTriangle, Ban, Bell, BellOff, Check, ChevronDown, Database, MessageCircle, Plus, Printer, RotateCcw, Send, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCrediario, type NovoContrato, type VendaSemCarne } from '@/hooks/useCrediario';
import { GlassCard } from '@/components/GlassCard';
import { ModalPortal } from '@/components/ModalPortal';
import { checkIsStoreAdmin, cn } from '@/lib/utils';
import { formatarReais } from '@/lib/dashboard/resumo';
import { FORMAS_PAGAMENTO_CONTA, lerValorDigitado, somarDias } from '@/lib/financeiro/regras';
import {
  carneHtml,
  linkWhatsapp,
  mensagemCobranca,
  resumoCarteira,
  resumoContrato,
  simularCrediario,
  situacaoParcela,
  tipoCobranca,
  valorAtualizado,
  type ContratoCrediario,
  type ParcelaCrediario,
  type SituacaoParcela,
} from '@/lib/crediario/regras';

type Dados = ReturnType<typeof useCrediario>;
type Filtro = 'ativos' | 'atrasados' | 'quitados' | 'todos';

const ROTULO_FORMA: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  transferencia: 'Transferência',
};

const ROTULO_SITUACAO: Record<SituacaoParcela, { texto: string; classe: string }> = {
  paga: { texto: 'Paga', classe: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  vencida: { texto: 'Vencida', classe: 'bg-red-500/15 text-red-500 border-red-500/30' },
  vence_hoje: { texto: 'Vence hoje', classe: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  a_vencer: { texto: 'A vencer', classe: 'bg-slate-500/15 text-muted-foreground border-slate-500/30' },
};

const BOTAO_PRIMARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const BOTAO_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border border-border bg-background/60 hover:bg-muted text-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const BOTAO_MINI = 'inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap';
const CAMPO =
  'w-full h-10 rounded-xl border border-slate-700 bg-slate-800 px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500';
const ROTULO_CAMPO = 'block text-xs font-semibold text-slate-400 mb-1';
const BOTAO_CANCELAR = 'h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer';

function dataBr(dia?: string | null): string {
  if (!dia) return '—';
  const [a, m, d] = dia.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

function erroTexto(err: unknown): string {
  return err instanceof Error ? err.message : ((err as { message?: string })?.message ?? 'Não foi possível concluir.');
}

function Modal({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-start justify-center p-2 sm:p-4 pt-3 sm:pt-8 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
        <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl text-white space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="font-bold text-base sm:text-lg">{titulo}</h3>
            <button onClick={onClose} aria-label="Fechar" className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </ModalPortal>
  );
}

function Kpi({ titulo, valor, detalhe, cor }: { titulo: string; valor: string; detalhe?: string; cor: string }) {
  return (
    <GlassCard className={cn('p-4 border-l-4 rounded-2xl', cor)}>
      <p className="text-xs sm:text-sm text-muted-foreground">{titulo}</p>
      <p className="text-xl sm:text-2xl font-bold tabular-nums text-foreground">{valor}</p>
      {detalhe && <p className="text-[11px] text-muted-foreground mt-0.5">{detalhe}</p>}
    </GlassCard>
  );
}

/** QR Code do Pix de cada parcela em aberto, com o valor da parcela. Sem chave Pix, devolve vazio. */
async function qrDoCarne(contrato: ContratoCrediario, parcelas: ParcelaCrediario[], loja: { nome: string; chavePix?: string | null }) {
  const qr: Record<number, string> = {};
  if (!loja.chavePix) return qr;
  try {
    for (const p of parcelas) {
      if (p.ativo === false || p.pago_em) continue;
      const copiaECola = gerarPixCopiaECola({
        chave: loja.chavePix,
        valor: Number(p.valor),
        nome: loja.nome,
        identificador: `CARNE${String(contrato.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}P${p.numero}`,
      });
      if (copiaECola) qr[p.numero] = await qrCodeDataUrl(copiaECola, 240);
    }
  } catch {
    // Sem QR o carnê sai do mesmo jeito.
  }
  return qr;
}

function imprimirCarne(html: string, janelaAberta?: Window | null) {
  const janela = janelaAberta === undefined ? window.open('', '_blank') : janelaAberta;
  if (!janela) {
    toast.error('O navegador bloqueou a janela do carnê. Libere pop-ups para este site.');
    return;
  }
  janela.document.write(html);
  janela.document.close();
  janela.focus();
  setTimeout(() => janela.print(), 300);
}

export function CrediarioTab() {
  const { usuario } = useAuth();
  const podeCobrar = checkIsStoreAdmin(usuario);
  const dados = useCrediario();

  const [filtro, setFiltro] = useState<Filtro>('ativos');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const [novo, setNovo] = useState<{ venda?: VendaSemCarne } | null>(null);
  const [baixa, setBaixa] = useState<{ parcela: ParcelaCrediario; contrato: ContratoCrediario; pagoEm: string; valor: string; forma: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const parcelasPorContrato = useMemo(() => {
    const mapa = new Map<string, ParcelaCrediario[]>();
    for (const p of dados.parcelas) {
      const lista = mapa.get(p.contrato_id) || [];
      lista.push(p);
      mapa.set(p.contrato_id, lista);
    }
    for (const lista of mapa.values()) lista.sort((a, b) => a.numero - b.numero);
    return mapa;
  }, [dados.parcelas]);

  const carteira = useMemo(() => resumoCarteira(dados.contratos, dados.parcelas, dados.hoje), [dados.contratos, dados.parcelas, dados.hoje]);

  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return dados.contratos
      .map((c) => ({ c, parcelas: parcelasPorContrato.get(c.id) || [], r: resumoContrato(parcelasPorContrato.get(c.id) || [], dados.hoje) }))
      .filter(({ c, r }) => {
        if (filtro === 'ativos' && c.status !== 'ativo') return false;
        if (filtro === 'atrasados' && !(c.status === 'ativo' && r.vencidas > 0)) return false;
        if (filtro === 'quitados' && c.status !== 'quitado') return false;
        if (!termo) return true;
        return [c.cliente_nome, c.cliente_telefone, c.cliente_documento, c.descricao].some((x) => (x || '').toLowerCase().includes(termo));
      })
      .sort((a, b) => b.r.maiorAtraso - a.r.maiorAtraso || (a.r.proxima?.vencimento || '9').localeCompare(b.r.proxima?.vencimento || '9'));
  }, [dados.contratos, dados.hoje, parcelasPorContrato, filtro, busca]);

  const vencidasParaCobrar = useMemo(() => {
    const ativos = new Map(dados.contratos.filter((c) => c.status === 'ativo' && c.cliente_telefone.trim()).map((c) => [c.id, c]));
    return dados.parcelas.filter((p) => !p.pago_em && p.vencimento < dados.hoje && ativos.has(p.contrato_id) && p.ultima_cobranca_em !== dados.hoje);
  }, [dados.contratos, dados.parcelas, dados.hoje]);

  const executar = async (acao: () => Promise<unknown>, sucesso: string) => {
    setOcupado(true);
    try {
      await acao();
      toast.success(sucesso);
      return true;
    } catch (err) {
      toast.error(erroTexto(err));
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const enviar = async (ids: string[]) => {
    setOcupado(true);
    try {
      const r = await dados.cobrarPeloWhatsapp(ids);
      if (r.enviados > 0) toast.success(`${r.enviados} cobrança(s) enviada(s) pelo WhatsApp da loja.`);
      if (r.falhas > 0) {
        const primeira = r.resultados.find((x) => !x.enviado);
        toast.error(`${r.falhas} não enviada(s). ${primeira ? `${primeira.cliente || 'Cliente'}: ${primeira.erro}` : ''}`, { duration: 9000 });
      }
    } catch (err) {
      toast.error(erroTexto(err), { duration: 9000 });
    } finally {
      setOcupado(false);
    }
  };

  const textoDaCobranca = (p: ParcelaCrediario, c: ContratoCrediario) => {
    const tipo = tipoCobranca(p, dados.hoje);
    if (!tipo) return null;
    return mensagemCobranca({
      tipo,
      clienteNome: c.cliente_nome,
      nomeLoja: dados.loja.nome,
      numero: p.numero,
      totalParcelas: c.parcelas,
      valor: Number(p.valor),
      vencimento: p.vencimento,
      encargos: valorAtualizado(p, c, dados.hoje),
      chavePix: dados.loja.chavePix,
    });
  };

  const confirmarBaixa = async () => {
    if (!baixa) return;
    const valor = lerValorDigitado(baixa.valor);
    if (valor === null || valor <= 0) return toast.error('Informe o valor recebido.');
    if (!baixa.pagoEm) return toast.error('Informe a data.');
    const ok = await executar(() => dados.receberParcela(baixa.parcela, { pagoEm: baixa.pagoEm, valorPago: valor, forma: baixa.forma }), 'Parcela recebida.');
    if (ok) setBaixa(null);
  };

  if (dados.migrationPendente) {
    return (
      <div className="panel-shell">
        <GlassCard className="rounded-2xl border border-amber-500/40">
          <div className="flex items-start gap-3">
            <Database className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-foreground">Falta criar as tabelas do Crediário</p>
              <p className="text-sm text-muted-foreground">
                Rode o arquivo <code className="font-mono text-xs">supabase/migrations/20261204_crediario.sql</code> no SQL Editor do Supabase e recarregue esta aba.
              </p>
              <button onClick={dados.recarregar} className={cn(BOTAO_SECUNDARIO, 'mt-2')}>
                <RotateCcw className="w-4 h-4" /> Tentar de novo
              </button>
            </div>
          </div>
        </GlassCard>
      </div>
    );
  }

  if (dados.error) {
    return (
      <div className="panel-shell">
        <GlassCard className="rounded-2xl border border-red-500/40">
          <div className="flex items-center gap-3 text-red-500">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p className="text-sm">{dados.error}</p>
            <button onClick={dados.recarregar} className={cn(BOTAO_SECUNDARIO, 'ml-auto')}>
              Tentar de novo
            </button>
          </div>
        </GlassCard>
      </div>
    );
  }

  if (dados.loading && dados.contratos.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-[30vh]">
        <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="panel-shell space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Kpi titulo="A receber" valor={formatarReais(carteira.aReceber)} detalhe={`${dados.contratos.filter((c) => c.status === 'ativo').length} carnê(s) ativo(s)`} cor="border-l-cyan-500" />
        <Kpi
          titulo="Em atraso"
          valor={formatarReais(carteira.vencido)}
          detalhe={carteira.clientesEmAtraso ? `${carteira.clientesEmAtraso} cliente(s)` : 'Ninguém em atraso'}
          cor={carteira.vencido > 0 ? 'border-l-red-500' : 'border-l-emerald-500'}
        />
        <Kpi titulo="Vence em 7 dias" valor={formatarReais(carteira.vence7Dias)} cor="border-l-amber-500" />
        <Kpi titulo="Recebido no mês" valor={formatarReais(carteira.recebidoNoMes)} cor="border-l-emerald-500" />
      </div>

      {dados.vendasSemCarne.length > 0 && (
        <GlassCard className="rounded-2xl border border-cyan-500/40 p-4">
          <p className="font-bold text-sm text-foreground mb-2">Vendas no crediário aguardando carnê</p>
          <ul className="space-y-2">
            {dados.vendasSemCarne.map((v) => (
              <li key={v.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <span className="min-w-0 text-foreground break-words">
                  {v.clienteNome || 'Cliente não informado'} · {formatarReais(v.valorCrediario)}
                  <span className="text-xs text-muted-foreground"> · {v.descricao || 'Venda'} · {dataBr(v.dataPagamento)}</span>
                </span>
                <button onClick={() => setNovo({ venda: v })} className={cn(BOTAO_MINI, 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30 hover:bg-cyan-500/25 self-start')}>
                  <Plus className="w-3.5 h-3.5" /> Gerar carnê
                </button>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}

      <div className="flex flex-col lg:flex-row gap-2">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className="input-glass h-10 py-0 lg:w-44" aria-label="Filtrar carnês">
          <option value="ativos">Ativos</option>
          <option value="atrasados">Em atraso</option>
          <option value="quitados">Quitados</option>
          <option value="todos">Todos</option>
        </select>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por cliente, telefone, CPF ou produto" className="input-glass h-10 flex-1" />
        {podeCobrar && vencidasParaCobrar.length > 0 && (
          <button
            onClick={() => {
              const lote = vencidasParaCobrar.slice(0, 50);
              if (window.confirm(`Enviar ${lote.length} cobrança(s) de parcelas vencidas pelo WhatsApp da loja?`)) enviar(lote.map((p) => p.id));
            }}
            disabled={ocupado}
            className={BOTAO_SECUNDARIO}
          >
            <Send className="w-4 h-4 text-emerald-500" /> Cobrar atrasados ({Math.min(50, vencidasParaCobrar.length)})
          </button>
        )}
        <button onClick={() => setNovo({})} className={BOTAO_PRIMARIO}>
          <Plus className="w-4 h-4" /> Novo crediário
        </button>
      </div>

      <GlassCard className="rounded-2xl p-0">
        {linhas.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-10 px-4">
            {dados.contratos.length === 0
              ? 'Nenhum carnê ainda. Crie um crediário para parcelar a venda na própria loja, imprimir o carnê e cobrar pelo WhatsApp.'
              : 'Nenhum carnê neste filtro.'}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {linhas.map(({ c, parcelas, r }) => {
              const expandido = aberto === c.id;
              return (
                <li key={c.id} className={cn(c.status === 'cancelado' && 'opacity-60')}>
                  <button
                    onClick={() => setAberto(expandido ? null : c.id)}
                    aria-expanded={expandido}
                    className="w-full flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 px-4 py-3 text-left hover:bg-muted/40 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-foreground break-words">{c.cliente_nome}</span>
                        {c.status === 'cancelado' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-slate-500/15 text-muted-foreground border-slate-500/30">Cancelado</span>
                        ) : c.status === 'quitado' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-emerald-500/15 text-emerald-500 border-emerald-500/30">Quitado</span>
                        ) : r.vencidas > 0 ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-red-500/15 text-red-500 border-red-500/30">
                            {r.vencidas} vencida(s) · {r.maiorAtraso} dia(s)
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-cyan-500/15 text-cyan-500 border-cyan-500/30">Em dia</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {c.descricao || 'Compra na loja'} · {r.pagas}/{r.total} pagas
                        {r.proxima ? ` · próxima ${dataBr(r.proxima.vencimento)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      <div className="sm:text-right">
                        <p className="font-bold tabular-nums text-sm text-foreground">{formatarReais(r.saldoDevedor)}</p>
                        <p className="text-[11px] text-muted-foreground">saldo de {formatarReais(Number(c.valor_total))}</p>
                      </div>
                      <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', expandido && 'rotate-180')} />
                    </div>
                  </button>

                  {expandido && (
                    <div className="px-4 pb-4 space-y-3">
                      <ul className="rounded-xl border border-border/60 divide-y divide-border/60">
                        {parcelas.map((p) => {
                          const situacao = situacaoParcela(p, dados.hoje);
                          const enc = valorAtualizado(p, c, dados.hoje);
                          const texto = c.status === 'ativo' ? textoDaCobranca(p, c) : null;
                          const link = texto ? linkWhatsapp(c.cliente_telefone, texto) : null;
                          return (
                            <li key={p.id} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap text-sm">
                                  <span className="font-semibold text-foreground tabular-nums">
                                    {p.numero}/{r.total} · {formatarReais(Number(p.valor))}
                                  </span>
                                  <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full border', ROTULO_SITUACAO[situacao].classe)}>{ROTULO_SITUACAO[situacao].texto}</span>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  Vence {dataBr(p.vencimento)}
                                  {situacao === 'paga'
                                    ? ` · paga em ${dataBr(p.pago_em)} · ${formatarReais(Number(p.valor_pago ?? p.valor))}${p.forma_pagamento ? ` (${ROTULO_FORMA[p.forma_pagamento] || p.forma_pagamento})` : ''}`
                                    : enc.diasAtraso > 0
                                      ? ` · ${enc.diasAtraso} dia(s) de atraso · atualizado ${formatarReais(enc.total)}`
                                      : ''}
                                  {p.ultima_cobranca_em ? ` · cobrada em ${dataBr(p.ultima_cobranca_em)}` : ''}
                                </p>
                              </div>
                              {c.status !== 'cancelado' && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {situacao === 'paga' ? (
                                    <button
                                      onClick={() => executar(() => dados.desfazerRecebimento(p), 'Recebimento desfeito.')}
                                      disabled={ocupado}
                                      className={cn(BOTAO_MINI, 'border-border text-muted-foreground hover:text-foreground')}
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" /> Desfazer
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        onClick={() => setBaixa({ parcela: p, contrato: c, pagoEm: dados.hoje, valor: enc.total.toFixed(2).replace('.', ','), forma: 'pix' })}
                                        className={cn(BOTAO_MINI, 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/25')}
                                      >
                                        <Check className="w-3.5 h-3.5" /> Receber
                                      </button>
                                      {podeCobrar && c.cliente_telefone.trim() && (
                                        <button onClick={() => enviar([p.id])} disabled={ocupado} title="Enviar pelo WhatsApp conectado da loja" className={cn(BOTAO_MINI, 'border-border text-foreground hover:bg-muted')}>
                                          <Send className="w-3.5 h-3.5" /> Cobrar
                                        </button>
                                      )}
                                      {link && (
                                        <a href={link} target="_blank" rel="noopener noreferrer" title="Abrir a conversa no seu WhatsApp com a mensagem pronta" className={cn(BOTAO_MINI, 'border-border text-foreground hover:bg-muted')}>
                                          <MessageCircle className="w-3.5 h-3.5" /> Abrir conversa
                                        </a>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          {c.cliente_telefone || 'Sem telefone'}
                          {c.cliente_documento ? ` · ${c.cliente_documento}` : ''}
                          {Number(c.entrada) > 0 ? ` · entrada ${formatarReais(Number(c.entrada))}` : ''}
                          {Number(c.taxa_mensal) > 0 ? ` · ${Number(c.taxa_mensal).toLocaleString('pt-BR')}% a.m.` : ' · sem juros'}
                          {c.criado_por ? ` · por ${c.criado_por}` : ''}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            onClick={async () => {
                              // A janela abre no clique; o QR é gerado depois, senão o navegador bloqueia o pop-up.
                              const janela = window.open('', '_blank');
                              imprimirCarne(carneHtml(c, parcelas, dados.loja, await qrDoCarne(c, parcelas, dados.loja)), janela);
                            }}
                            className={cn(BOTAO_MINI, 'border-border text-foreground hover:bg-muted')}>
                            <Printer className="w-3.5 h-3.5" /> Carnê
                          </button>
                          {c.status === 'ativo' && (
                            <>
                              <button
                                onClick={() =>
                                  executar(
                                    () => dados.definirCobrancaAutomatica(c, !c.cobranca_automatica),
                                    c.cobranca_automatica ? 'Cobrança automática desligada para este carnê.' : 'Cobrança automática ligada para este carnê.'
                                  )
                                }
                                disabled={ocupado}
                                className={cn(BOTAO_MINI, 'border-border hover:bg-muted', c.cobranca_automatica ? 'text-emerald-500' : 'text-muted-foreground')}
                              >
                                {c.cobranca_automatica ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                                Automática {c.cobranca_automatica ? 'ligada' : 'desligada'}
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(`Cancelar o crediário de ${c.cliente_nome}? As parcelas em aberto somem; as já recebidas ficam no histórico.`)) {
                                    executar(() => dados.cancelarContrato(c), 'Crediário cancelado.');
                                  }
                                }}
                                disabled={ocupado}
                                className={cn(BOTAO_MINI, 'border-border text-red-500 hover:bg-red-500/10')}
                              >
                                <Ban className="w-3.5 h-3.5" /> Cancelar
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {novo && <NovoCrediarioModal dados={dados} venda={novo.venda} onClose={() => setNovo(null)} />}

      {baixa && (
        <Modal titulo="Receber parcela" onClose={() => setBaixa(null)}>
          <div className="space-y-3">
            <p className="text-sm text-slate-300">
              {baixa.contrato.cliente_nome} · parcela {baixa.parcela.numero}/{baixa.contrato.parcelas} · vence {dataBr(baixa.parcela.vencimento)}
            </p>
            {(() => {
              const enc = valorAtualizado(baixa.parcela, baixa.contrato, baixa.pagoEm || dados.hoje);
              return enc.diasAtraso > 0 ? (
                <div className="rounded-xl bg-slate-800/70 border border-slate-700 p-3 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {formatarReais(Number(baixa.parcela.valor))} + multa {formatarReais(enc.multa)} + juros {formatarReais(enc.juros)} ({enc.diasAtraso} dia(s)) ={' '}
                    <strong className="text-white">{formatarReais(enc.total)}</strong>
                  </span>
                  <button
                    onClick={() => setBaixa({ ...baixa, valor: Number(baixa.parcela.valor).toFixed(2).replace('.', ',') })}
                    className="text-cyan-400 hover:underline cursor-pointer"
                  >
                    Receber sem encargos
                  </button>
                </div>
              ) : null;
            })()}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO_CAMPO}>Valor recebido (R$)</label>
                <input autoFocus inputMode="decimal" value={baixa.valor} onChange={(e) => setBaixa({ ...baixa, valor: e.target.value })} className={CAMPO} />
              </div>
              <div>
                <label className={ROTULO_CAMPO}>Data</label>
                <input type="date" value={baixa.pagoEm} max={dados.hoje} onChange={(e) => setBaixa({ ...baixa, pagoEm: e.target.value })} className={CAMPO} />
              </div>
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Forma</label>
              <select value={baixa.forma} onChange={(e) => setBaixa({ ...baixa, forma: e.target.value })} className={CAMPO}>
                {FORMAS_PAGAMENTO_CONTA.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_FORMA[f]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setBaixa(null)} className={BOTAO_CANCELAR}>
                Cancelar
              </button>
              <button onClick={confirmarBaixa} disabled={ocupado} className={BOTAO_PRIMARIO}>
                {ocupado ? 'Salvando...' : 'Confirmar recebimento'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Novo crediário
// ---------------------------------------------------------------------------

function NovoCrediarioModal({ dados, venda, onClose }: { dados: Dados; venda?: VendaSemCarne; onClose: () => void }) {
  const clienteDaVenda = venda?.clienteId ? dados.clientes.find((c) => c.id === venda.clienteId) : undefined;
  const [clienteId, setClienteId] = useState(clienteDaVenda?.id || '');
  const [nome, setNome] = useState(clienteDaVenda?.nome || venda?.clienteNome || '');
  const [telefone, setTelefone] = useState(clienteDaVenda?.telefone || '');
  const [documento, setDocumento] = useState(clienteDaVenda?.cpf || '');
  const [descricao, setDescricao] = useState(venda?.descricao || '');
  const [valorCompra, setValorCompra] = useState(venda ? venda.valorCrediario.toFixed(2).replace('.', ',') : '');
  const [entrada, setEntrada] = useState('');
  const [taxa, setTaxa] = useState('');
  const [parcelas, setParcelas] = useState('6');
  const [primeiroVencimento, setPrimeiroVencimento] = useState(somarDias(dados.hoje, 30));
  const [automatica, setAutomatica] = useState(true);
  const [observacao, setObservacao] = useState('');
  const [salvando, setSalvando] = useState(false);

  const escolherCliente = (id: string) => {
    setClienteId(id);
    const c = dados.clientes.find((x) => x.id === id);
    if (c) {
      setNome(c.nome);
      setTelefone(c.telefone);
      setDocumento(c.cpf);
    }
  };

  const valorTotal = lerValorDigitado(valorCompra) || 0;
  const valorEntrada = lerValorDigitado(entrada) || 0;
  const taxaMensal = lerValorDigitado(taxa) || 0;
  const financiado = Math.max(0, Math.round((valorTotal - valorEntrada) * 100) / 100);
  const simulacao = useMemo(
    () => simularCrediario({ valorFinanciado: financiado, taxaMensal, parcelas: Number(parcelas) || 1, primeiroVencimento: primeiroVencimento || dados.hoje }),
    [financiado, taxaMensal, parcelas, primeiroVencimento, dados.hoje]
  );

  const salvar = async (imprimir: boolean) => {
    const nomeLimpo = nome.trim().replace(/\s+/g, ' ');
    if (!nomeLimpo) return toast.error('Informe o cliente.');
    if (valorTotal <= 0) return toast.error('Informe o valor da compra.');
    if (valorEntrada >= valorTotal) return toast.error('A entrada precisa ser menor que o valor da compra.');
    if (taxaMensal > 30) return toast.error('Taxa de juros acima de 30% ao mês.');
    if (!primeiroVencimento) return toast.error('Informe o primeiro vencimento.');

    const novo: NovoContrato = {
      vendaId: venda?.id || null,
      clienteId: clienteId || null,
      clienteNome: nomeLimpo,
      clienteTelefone: telefone.trim(),
      clienteDocumento: documento.trim(),
      descricao: descricao.trim(),
      valorFinanciado: financiado,
      entrada: valorEntrada,
      taxaMensal,
      parcelas: Number(parcelas) || 1,
      primeiroVencimento,
      cobrancaAutomatica: automatica,
      observacao: observacao.trim(),
    };
    // A janela do carnê abre já no clique: depois do salvamento o navegador trataria como pop-up e bloquearia.
    const janela = imprimir ? window.open('', '_blank') : undefined;
    setSalvando(true);
    try {
      const criado = await dados.criarContrato(novo);
      toast.success(`Crediário criado: ${criado.parcelas.length}x de ${formatarReais(Number(criado.parcelas[0]?.valor || 0))}.`);
      if (imprimir) imprimirCarne(carneHtml(criado.contrato, criado.parcelas, dados.loja, await qrDoCarne(criado.contrato, criado.parcelas, dados.loja)), janela);
      onClose();
    } catch (err) {
      janela?.close();
      toast.error(erroTexto(err));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo={venda ? 'Gerar carnê da venda' : 'Novo crediário'} onClose={onClose}>
      <div className="space-y-3">
        {dados.clientes.length > 0 && (
          <div>
            <label className={ROTULO_CAMPO}>Cliente cadastrado</label>
            <select value={clienteId} onChange={(e) => escolherCliente(e.target.value)} className={CAMPO}>
              <option value="">Digitar os dados abaixo</option>
              {dados.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                  {c.telefone ? ` · ${c.telefone}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={ROTULO_CAMPO}>Nome do cliente</label>
          <input value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>WhatsApp</label>
            <input inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(31) 99999-0000" className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>CPF</label>
            <input value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Opcional" className={CAMPO} />
          </div>
        </div>
        {!telefone.trim() && <p className="text-xs text-amber-400">Sem WhatsApp não dá para cobrar este cliente pelo sistema.</p>}
        <div>
          <label className={ROTULO_CAMPO}>Produto / referência</label>
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: iPhone 13 128GB" className={CAMPO} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Valor no crediário (R$)</label>
            <input inputMode="decimal" value={valorCompra} onChange={(e) => setValorCompra(e.target.value)} placeholder="0,00" className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Entrada (R$)</label>
            <input inputMode="decimal" value={entrada} onChange={(e) => setEntrada(e.target.value)} placeholder="0,00" className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Juros (% ao mês)</label>
            <input inputMode="decimal" value={taxa} onChange={(e) => setTaxa(e.target.value)} placeholder="0" className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Parcelas</label>
            <select value={parcelas} onChange={(e) => setParcelas(e.target.value)} className={CAMPO}>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}x
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="sm:w-1/2">
          <label className={ROTULO_CAMPO}>1º vencimento</label>
          <input type="date" value={primeiroVencimento} onChange={(e) => setPrimeiroVencimento(e.target.value)} className={CAMPO} />
        </div>

        <div className="rounded-xl bg-slate-800/70 border border-slate-700 p-3 text-sm">
          {simulacao.parcelas.length === 0 ? (
            <p className="text-slate-400 text-xs">Informe o valor para ver as parcelas.</p>
          ) : (
            <>
              <p className="font-bold tabular-nums">
                {simulacao.parcelas.length}x de {formatarReais(simulacao.valorParcela)} · total {formatarReais(simulacao.total)}
              </p>
              <p className="text-xs text-slate-400">
                Parcelado {formatarReais(financiado)}
                {simulacao.juros > 0 ? ` + juros ${formatarReais(simulacao.juros)}` : ' sem juros'} · de {dataBr(simulacao.parcelas[0].vencimento)} a{' '}
                {dataBr(simulacao.parcelas[simulacao.parcelas.length - 1].vencimento)}
              </p>
            </>
          )}
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
          <input type="checkbox" checked={automatica} onChange={(e) => setAutomatica(e.target.checked)} className="w-4 h-4 mt-0.5 accent-cyan-500" />
          <span>
            Cobrar automaticamente pelo WhatsApp da loja
            <span className="block text-xs text-slate-500">Lembrete 3 dias antes, no dia do vencimento e em atraso (1, 3 e 7 dias, depois toda semana).</span>
          </span>
        </label>
        <div>
          <label className={ROTULO_CAMPO}>Observação</label>
          <input value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Opcional" className={CAMPO} />
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button onClick={onClose} className={BOTAO_CANCELAR}>
            Cancelar
          </button>
          <button onClick={() => salvar(false)} disabled={salvando} className={cn(BOTAO_SECUNDARIO, 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700')}>
            Salvar
          </button>
          <button onClick={() => salvar(true)} disabled={salvando} className={BOTAO_PRIMARIO}>
            <Printer className="w-4 h-4" /> {salvando ? 'Salvando...' : 'Salvar e imprimir carnê'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
