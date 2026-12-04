'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Ban, ChevronDown, Database, Lock, Pencil, Plus, RotateCcw, Trash2, Truck, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCompras, type Compra, type DadosFornecedor, type Fornecedor, type NovaCompra } from '@/hooks/useCompras';
import { GlassCard } from '@/components/GlassCard';
import { ModalPortal } from '@/components/ModalPortal';
import { canViewFinancials, cn } from '@/lib/utils';
import { formatarReais } from '@/lib/dashboard/resumo';
import { FORMAS_PAGAMENTO_CONTA, hojeNaLoja, lerValorDigitado, somarDias } from '@/lib/financeiro/regras';
import {
  ITEM_VAZIO,
  gerarParcelas,
  lerIdentificadores,
  resumoPorFornecedor,
  totaisCompra,
  type ItemCompraForm,
  type TipoItemCompra,
} from '@/lib/compras/regras';

type Secao = 'compras' | 'fornecedores';
type Dados = ReturnType<typeof useCompras>;

const ROTULO_FORMA: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  transferencia: 'Transferência',
};

const ROTULO_TIPO: Record<TipoItemCompra, string> = { aparelho: 'Aparelho', acessorio: 'Acessório', peca: 'Peça' };

const BOTAO_PRIMARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const BOTAO_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border border-border bg-background/60 hover:bg-muted text-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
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

function Modal({ titulo, onClose, largo, children }: { titulo: string; onClose: () => void; largo?: boolean; children: ReactNode }) {
  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-start justify-center p-2 sm:p-4 pt-3 sm:pt-8 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
        <div className={cn('w-full bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl text-white space-y-4', largo ? 'max-w-3xl' : 'max-w-lg')}>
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

export function ComprasTab() {
  const { usuario } = useAuth();
  const [secao, setSecao] = useState<Secao>('compras');
  const dados = useCompras();

  if (!canViewFinancials(usuario)) {
    return (
      <div className="panel-shell">
        <GlassCard className="rounded-2xl text-center">
          <Lock className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="font-semibold text-foreground">Compras restritas</p>
          <p className="text-sm text-muted-foreground">Só o dono e os gerentes da loja registram compras.</p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="panel-shell space-y-4">
      <div className="scroll-row pb-1">
        {(['compras', 'fornecedores'] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSecao(s)}
            className={cn(
              'h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              secao === s ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40' : 'bg-background/40 text-muted-foreground border-border hover:text-foreground'
            )}
          >
            {s === 'compras' ? 'Compras' : 'Fornecedores'}
          </button>
        ))}
      </div>

      {dados.migrationPendente ? (
        <GlassCard className="rounded-2xl border border-amber-500/40">
          <div className="flex items-start gap-3">
            <Database className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-foreground">Falta criar as tabelas de Compras</p>
              <p className="text-sm text-muted-foreground">
                No SQL Editor do Supabase, rode <code className="font-mono text-xs">20261204_financeiro.sql</code> e depois{' '}
                <code className="font-mono text-xs">20261204_compras_fornecedores.sql</code> (pasta supabase/migrations) e recarregue esta aba.
              </p>
              <button onClick={dados.recarregar} className={cn(BOTAO_SECUNDARIO, 'mt-2')}>
                <RotateCcw className="w-4 h-4" /> Tentar de novo
              </button>
            </div>
          </div>
        </GlassCard>
      ) : dados.error ? (
        <GlassCard className="rounded-2xl border border-red-500/40">
          <div className="flex items-center gap-3 text-red-500">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p className="text-sm">{dados.error}</p>
            <button onClick={dados.recarregar} className={cn(BOTAO_SECUNDARIO, 'ml-auto')}>
              Tentar de novo
            </button>
          </div>
        </GlassCard>
      ) : dados.loading && dados.compras.length === 0 && dados.fornecedores.length === 0 ? (
        <div className="flex items-center justify-center min-h-[30vh]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
        </div>
      ) : secao === 'compras' ? (
        <SecaoCompras dados={dados} />
      ) : (
        <SecaoFornecedores dados={dados} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Compras
// ---------------------------------------------------------------------------

function SecaoCompras({ dados }: { dados: Dados }) {
  const hoje = hojeNaLoja();
  const mes = hoje.slice(0, 7);
  const [busca, setBusca] = useState('');
  const [nova, setNova] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);

  const emAbertoPorCompra = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of dados.contas) {
      if (!c.compra_id || c.ativo === false || c.pago_em) continue;
      mapa.set(c.compra_id, (mapa.get(c.compra_id) || 0) + Number(c.valor || 0));
    }
    return mapa;
  }, [dados.contas]);

  const validas = useMemo(() => dados.compras.filter((c) => c.status !== 'cancelada'), [dados.compras]);
  const compradoNoMes = validas.filter((c) => c.data_compra.startsWith(mes)).reduce((t, c) => t + Number(c.valor_total || 0), 0);
  const aPagar = [...emAbertoPorCompra.values()].reduce((t, v) => t + v, 0);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return dados.compras;
    return dados.compras.filter(
      (c) =>
        c.fornecedor_nome.toLowerCase().includes(termo) ||
        c.numero_nota.toLowerCase().includes(termo) ||
        (c.itens || []).some((i) => (i.descricao || '').toLowerCase().includes(termo) || (i.identificadores || []).some((id) => (id.imei || id.numeroSerie || '').includes(termo)))
    );
  }, [dados.compras, busca]);

  const cancelar = async (compra: Compra) => {
    const temPeca = (compra.itens || []).some((i) => i.tipo === 'peca');
    const aviso =
      `Cancelar a compra de ${compra.fornecedor_nome} (${formatarReais(Number(compra.valor_total))})?\n\n` +
      '• Os itens que ainda estão no estoque serão baixados.\n• As parcelas em aberto saem de Contas a pagar.\n• O que já foi vendido ou pago não muda.' +
      (temPeca ? '\n• O estoque de peças NÃO é ajustado: corrija na aba Peças.' : '');
    if (!window.confirm(aviso)) return;
    setCancelando(true);
    try {
      const r = await dados.cancelarCompra(compra);
      toast.success(
        `Compra cancelada. ${r.baixados} item(ns) baixado(s) do estoque${r.jaForaDoEstoque ? `; ${r.jaForaDoEstoque} já tinha(m) saído e ficou(aram) como estava(m)` : ''}${r.pecasEstornadas ? `; ${r.pecasEstornadas} peça(s) com o estoque devolvido` : ''}.`
      );
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setCancelando(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <Kpi titulo="Comprado no mês" valor={formatarReais(compradoNoMes)} detalhe={`${validas.filter((c) => c.data_compra.startsWith(mes)).length} compra(s)`} cor="border-l-cyan-500" />
        <Kpi titulo="A pagar a fornecedores" valor={formatarReais(aPagar)} detalhe="Parcelas em aberto" cor="border-l-amber-500" />
        <Kpi titulo="Fornecedores" valor={String(dados.fornecedores.length)} cor="border-l-emerald-500" />
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por fornecedor, nota, produto ou IMEI" className="input-glass h-10 flex-1" />
        <button onClick={() => setNova(true)} className={BOTAO_PRIMARIO}>
          <Plus className="w-4 h-4" /> Nova compra
        </button>
      </div>

      <GlassCard className="rounded-2xl p-0">
        {lista.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-10 px-4">
            {dados.compras.length === 0
              ? 'Registre a compra do fornecedor: os aparelhos entram no estoque com o custo certo e as parcelas vão para Contas a pagar.'
              : 'Nenhuma compra encontrada.'}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {lista.map((c) => {
              const cancelada = c.status === 'cancelada';
              const emAberto = emAbertoPorCompra.get(c.id) || 0;
              const expandida = aberta === c.id;
              const quantidade = (c.itens || []).reduce((t, i) => t + (Number(i.quantidade) || 0), 0);
              return (
                <li key={c.id} className={cn(cancelada && 'opacity-60')}>
                  <button
                    onClick={() => setAberta(expandida ? null : c.id)}
                    aria-expanded={expandida}
                    className="w-full flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 px-4 py-3 text-left hover:bg-muted/40 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-foreground break-words">{c.fornecedor_nome || 'Sem fornecedor'}</span>
                        {cancelada ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-red-500/15 text-red-500 border-red-500/30">Cancelada</span>
                        ) : emAberto > 0 ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-500/15 text-amber-500 border-amber-500/30">
                            {formatarReais(emAberto)} em aberto
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-emerald-500/15 text-emerald-500 border-emerald-500/30">Paga</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {dataBr(c.data_compra)}
                        {c.numero_nota ? ` · NF ${c.numero_nota}` : ''} · {quantidade} item(ns) · {c.parcelas > 1 ? `${c.parcelas}x` : 'parcela única'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      <span className="font-bold tabular-nums text-sm text-foreground">{formatarReais(Number(c.valor_total))}</span>
                      <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', expandida && 'rotate-180')} />
                    </div>
                  </button>
                  {expandida && (
                    <div className="px-4 pb-4 space-y-3">
                      <div className="overflow-x-auto rounded-xl border border-border/60">
                        <table className="w-full text-sm min-w-[32rem]">
                          <thead>
                            <tr className="text-xs text-muted-foreground text-left">
                              <th className="px-3 py-2 font-medium">Item</th>
                              <th className="px-3 py-2 font-medium text-right">Qtd.</th>
                              <th className="px-3 py-2 font-medium text-right">Custo</th>
                              <th className="px-3 py-2 font-medium text-right">Custo final</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(c.itens || []).map((i, idx) => (
                              <tr key={idx} className="border-t border-border/60 align-top">
                                <td className="px-3 py-2 text-foreground">
                                  <span className="text-[10px] text-muted-foreground mr-1.5">{ROTULO_TIPO[i.tipo] || i.tipo}</span>
                                  {i.descricao || i.modelo || 'Peça cadastrada'}
                                  {(i.identificadores || []).length > 0 && (
                                    <p className="text-[11px] text-muted-foreground font-mono break-all mt-0.5">
                                      {i.identificadores.map((id) => id.imei || id.numeroSerie).join(' · ')}
                                    </p>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{i.quantidade}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatarReais(Number(i.custoUnitario))}</td>
                                <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatarReais(Number(i.custoFinal))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          Produtos {formatarReais(Number(c.valor_produtos))} · frete {formatarReais(Number(c.frete))} · desconto {formatarReais(Number(c.desconto))}
                          {c.criado_por ? ` · lançada por ${c.criado_por}` : ''}
                          {c.observacao ? ` · ${c.observacao}` : ''}
                        </p>
                        {!cancelada && (
                          <button onClick={() => cancelar(c)} disabled={cancelando} className={cn(BOTAO_SECUNDARIO, 'h-8 px-3 text-xs text-red-500 self-start')}>
                            <Ban className="w-3.5 h-3.5" /> {cancelando ? 'Cancelando...' : 'Cancelar compra'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {nova && <NovaCompraModal dados={dados} hoje={hoje} onClose={() => setNova(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nova compra
// ---------------------------------------------------------------------------

function NovaCompraModal({ dados, hoje, onClose }: { dados: Dados; hoje: string; onClose: () => void }) {
  const [fornecedorId, setFornecedorId] = useState(dados.fornecedores[0]?.id || '');
  const [fornecedorNovo, setFornecedorNovo] = useState('');
  const [numeroNota, setNumeroNota] = useState('');
  const [dataCompra, setDataCompra] = useState(hoje);
  const [itens, setItens] = useState<ItemCompraForm[]>([{ ...ITEM_VAZIO }]);
  const [frete, setFrete] = useState('');
  const [desconto, setDesconto] = useState('');
  const [pagoAVista, setPagoAVista] = useState(true);
  const [forma, setForma] = useState('pix');
  const [parcelas, setParcelas] = useState('1');
  const [primeiroVencimento, setPrimeiroVencimento] = useState(somarDias(hoje, 30));
  const [observacao, setObservacao] = useState('');
  const [salvando, setSalvando] = useState(false);

  const mudarItem = (indice: number, parcial: Partial<ItemCompraForm>) =>
    setItens((atual) => atual.map((item, i) => (i === indice ? { ...item, ...parcial } : item)));

  const quantidadeDe = (item: ItemCompraForm) => {
    const lidos = item.tipo === 'aparelho' ? lerIdentificadores(item.identificadores).identificadores.length : 0;
    return lidos > 0 ? lidos : Math.max(0, Math.trunc(Number(item.quantidade)) || 0);
  };

  const totais = useMemo(
    () =>
      totaisCompra(
        itens.map((i) => ({ quantidade: quantidadeDe(i), custoUnitario: lerValorDigitado(i.custoUnitario) || 0 })),
        lerValorDigitado(frete) || 0,
        lerValorDigitado(desconto) || 0
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itens, frete, desconto]
  );
  const previaParcelas = useMemo(
    () => (pagoAVista ? [] : gerarParcelas(totais.total, Number(parcelas) || 1, primeiroVencimento || hoje)),
    [pagoAVista, totais.total, parcelas, primeiroVencimento, hoje]
  );

  const salvar = async () => {
    const valorFrete = frete.trim() === '' ? 0 : lerValorDigitado(frete);
    const valorDesconto = desconto.trim() === '' ? 0 : lerValorDigitado(desconto);
    if (valorFrete === null) return toast.error('Frete inválido.');
    if (valorDesconto === null) return toast.error('Desconto inválido.');
    if (!pagoAVista && !primeiroVencimento) return toast.error('Informe o vencimento da primeira parcela.');

    const nova: NovaCompra = {
      fornecedorId,
      fornecedorNovo,
      numeroNota,
      dataCompra,
      itens,
      frete: valorFrete,
      desconto: valorDesconto,
      pagoAVista,
      formaPagamento: forma,
      parcelas: Number(parcelas) || 1,
      primeiroVencimento,
      observacao,
    };
    setSalvando(true);
    try {
      const r = await dados.registrarCompra(nova);
      const partes = [
        r.entradasNoEstoque ? `${r.entradasNoEstoque} entrada(s) no estoque` : '',
        r.pecasAtualizadas ? `${r.pecasAtualizadas} peça(s) atualizada(s)` : '',
        r.contasLancadas ? `${r.contasLancadas} conta(s) em Contas a pagar` : '',
      ].filter(Boolean);
      toast.success(`Compra registrada: ${partes.join(', ')}.`);
      if (!r.auditoriaRegistrada) toast.warning('A compra entrou, mas a trilha de auditoria do estoque ficou incompleta. Avise o suporte.');
      onClose();
    } catch (err) {
      toast.error(erroTexto(err), { duration: 9000 });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo="Nova compra" onClose={onClose} largo>
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Fornecedor</label>
            <select value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} className={CAMPO}>
              <option value="">+ Novo fornecedor</option>
              {dados.fornecedores.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </select>
          </div>
          {!fornecedorId && (
            <div>
              <label className={ROTULO_CAMPO}>Nome do novo fornecedor</label>
              <input autoFocus value={fornecedorNovo} onChange={(e) => setFornecedorNovo(e.target.value)} placeholder="Ex.: Distribuidora Paulista" className={CAMPO} />
            </div>
          )}
          <div>
            <label className={ROTULO_CAMPO}>Nº da nota (opcional)</label>
            <input value={numeroNota} onChange={(e) => setNumeroNota(e.target.value)} className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Data da compra</label>
            <input type="date" value={dataCompra} max={hoje} onChange={(e) => setDataCompra(e.target.value)} className={CAMPO} />
          </div>
        </div>

        <div className="space-y-3">
          {itens.map((item, indice) => {
            const ehAparelho = item.tipo === 'aparelho';
            const leitura = ehAparelho ? lerIdentificadores(item.identificadores) : null;
            const comIdentificador = !!leitura && leitura.identificadores.length > 0;
            return (
              <div key={indice} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex rounded-xl border border-slate-700 overflow-hidden">
                    {(['aparelho', 'acessorio', 'peca'] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => mudarItem(indice, { tipo: t, pecaId: '' })}
                        className={cn('h-8 px-3 text-xs font-semibold cursor-pointer', item.tipo === t ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white')}
                      >
                        {ROTULO_TIPO[t]}
                      </button>
                    ))}
                  </div>
                  {itens.length > 1 && (
                    <button
                      onClick={() => setItens((atual) => atual.filter((_, i) => i !== indice))}
                      aria-label={`Remover item ${indice + 1}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {item.tipo === 'peca' && dados.pecas.length > 0 && (
                  <div>
                    <label className={ROTULO_CAMPO}>Peça</label>
                    <select value={item.pecaId} onChange={(e) => mudarItem(indice, { pecaId: e.target.value })} className={CAMPO}>
                      <option value="">+ Nova peça</option>
                      {dados.pecas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome} (estoque {p.estoque})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {!(item.tipo === 'peca' && item.pecaId) && (
                  <div className={cn('grid gap-3', ehAparelho ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2')}>
                    {item.tipo !== 'peca' && (
                      <div>
                        <label className={ROTULO_CAMPO}>Marca</label>
                        <input value={item.marca} onChange={(e) => mudarItem(indice, { marca: e.target.value })} placeholder={ehAparelho ? 'Apple' : 'Opcional'} className={CAMPO} />
                      </div>
                    )}
                    <div className={cn(item.tipo === 'peca' && 'col-span-2')}>
                      <label className={ROTULO_CAMPO}>{ehAparelho ? 'Modelo' : 'Nome'}</label>
                      <input
                        value={item.modelo}
                        onChange={(e) => mudarItem(indice, { modelo: e.target.value })}
                        placeholder={ehAparelho ? 'iPhone 13' : item.tipo === 'acessorio' ? 'Capinha silicone' : 'Tela iPhone 11'}
                        className={CAMPO}
                      />
                    </div>
                    {ehAparelho && (
                      <>
                        <div>
                          <label className={ROTULO_CAMPO}>Capacidade</label>
                          <input value={item.capacidade} onChange={(e) => mudarItem(indice, { capacidade: e.target.value })} placeholder="128GB" className={CAMPO} />
                        </div>
                        <div>
                          <label className={ROTULO_CAMPO}>Condição</label>
                          <select value={item.condicao} onChange={(e) => mudarItem(indice, { condicao: e.target.value })} className={CAMPO}>
                            <option value="novo">Novo</option>
                            <option value="seminovo">Seminovo</option>
                            <option value="usado">Usado</option>
                          </select>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {ehAparelho && (
                  <div>
                    <label className={ROTULO_CAMPO}>IMEIs ou seriais, um por linha (pode bipar)</label>
                    <textarea
                      value={item.identificadores}
                      onChange={(e) => mudarItem(indice, { identificadores: e.target.value })}
                      rows={3}
                      placeholder="Deixe vazio para entrar só pela quantidade"
                      className={cn(CAMPO, 'h-auto py-2 font-mono text-xs resize-y')}
                    />
                    {leitura && (leitura.invalidos.length > 0 || leitura.repetidos.length > 0) && (
                      <p className="text-xs text-red-400 mt-1">
                        {leitura.invalidos.length > 0 && `Inválido ou incompleto: ${leitura.invalidos.slice(0, 3).join(', ')}. `}
                        {leitura.repetidos.length > 0 && `Repetido: ${leitura.repetidos.slice(0, 3).join(', ')}.`}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className={ROTULO_CAMPO}>Quantidade</label>
                    <input
                      inputMode="numeric"
                      value={comIdentificador ? String(leitura!.identificadores.length) : item.quantidade}
                      disabled={comIdentificador}
                      onChange={(e) => mudarItem(indice, { quantidade: e.target.value.replace(/\D/g, '') })}
                      className={cn(CAMPO, comIdentificador && 'opacity-60')}
                    />
                  </div>
                  <div>
                    <label className={ROTULO_CAMPO}>Custo unitário (R$)</label>
                    <input inputMode="decimal" value={item.custoUnitario} onChange={(e) => mudarItem(indice, { custoUnitario: e.target.value })} placeholder="0,00" className={CAMPO} />
                  </div>
                  <div>
                    <label className={ROTULO_CAMPO}>Preço de venda (R$)</label>
                    <input inputMode="decimal" value={item.precoVenda} onChange={(e) => mudarItem(indice, { precoVenda: e.target.value })} placeholder="Opcional" className={CAMPO} />
                  </div>
                </div>
              </div>
            );
          })}
          <button onClick={() => setItens((atual) => [...atual, { ...ITEM_VAZIO }])} className="inline-flex items-center gap-2 text-sm font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer">
            <Plus className="w-4 h-4" /> Adicionar item
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Frete (R$)</label>
            <input inputMode="decimal" value={frete} onChange={(e) => setFrete(e.target.value)} placeholder="0,00" className={CAMPO} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Desconto (R$)</label>
            <input inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder="0,00" className={CAMPO} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 space-y-3">
          <div className="flex rounded-xl border border-slate-700 overflow-hidden w-fit">
            <button onClick={() => setPagoAVista(true)} className={cn('h-9 px-4 text-xs font-semibold cursor-pointer', pagoAVista ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white')}>
              Já paguei
            </button>
            <button onClick={() => setPagoAVista(false)} className={cn('h-9 px-4 text-xs font-semibold cursor-pointer', !pagoAVista ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-white')}>
              A prazo
            </button>
          </div>
          {pagoAVista ? (
            <div className="sm:w-1/2">
              <label className={ROTULO_CAMPO}>Forma de pagamento</label>
              <select value={forma} onChange={(e) => setForma(e.target.value)} className={CAMPO}>
                {FORMAS_PAGAMENTO_CONTA.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_FORMA[f]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={ROTULO_CAMPO}>Parcelas</label>
                  <select value={parcelas} onChange={(e) => setParcelas(e.target.value)} className={CAMPO}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}x
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={ROTULO_CAMPO}>1º vencimento</label>
                  <input type="date" value={primeiroVencimento} onChange={(e) => setPrimeiroVencimento(e.target.value)} className={CAMPO} />
                </div>
              </div>
              {previaParcelas.length > 0 && (
                <p className="text-xs text-slate-400">
                  {previaParcelas.map((p) => `${dataBr(p.vencimento)} ${formatarReais(p.valor)}`).join(' · ')}
                </p>
              )}
            </>
          )}
        </div>

        <div>
          <label className={ROTULO_CAMPO}>Observação</label>
          <input value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Opcional" className={CAMPO} />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-800">
          <div className="text-sm">
            <p className="text-slate-400 text-xs">
              {totais.quantidade} item(ns) · produtos {formatarReais(totais.valorProdutos)}
              {totais.frete > 0 ? ` + frete ${formatarReais(totais.frete)}` : ''}
              {totais.desconto > 0 ? ` − desconto ${formatarReais(totais.desconto)}` : ''}
            </p>
            <p className="font-bold text-lg tabular-nums">Total {formatarReais(totais.total)}</p>
            {(totais.frete > 0 || totais.desconto > 0) && <p className="text-[11px] text-slate-500">Frete e desconto são rateados no custo de cada item.</p>}
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={BOTAO_CANCELAR}>
              Cancelar
            </button>
            <button onClick={salvar} disabled={salvando} className={BOTAO_PRIMARIO}>
              {salvando ? 'Registrando...' : 'Registrar compra'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Fornecedores
// ---------------------------------------------------------------------------

const FORNECEDOR_VAZIO: DadosFornecedor = { nome: '', documento: '', telefone: '', email: '', observacao: '' };

function SecaoFornecedores({ dados }: { dados: Dados }) {
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState<(DadosFornecedor & { id?: string }) | null>(null);
  const [salvando, setSalvando] = useState(false);
  const resumo = useMemo(() => resumoPorFornecedor(dados.compras, dados.contas), [dados.compras, dados.contas]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return dados.fornecedores.filter((f) => !termo || [f.nome, f.documento, f.telefone].some((c) => (c || '').toLowerCase().includes(termo)));
  }, [dados.fornecedores, busca]);

  const salvar = async () => {
    if (!form) return;
    const nome = form.nome.trim().replace(/\s+/g, ' ');
    if (!nome) return toast.error('Informe o nome do fornecedor.');
    if (dados.fornecedores.some((f) => f.id !== form.id && f.nome.trim().toLowerCase() === nome.toLowerCase())) {
      return toast.error('Já existe um fornecedor com esse nome.');
    }
    setSalvando(true);
    try {
      await dados.salvarFornecedor(
        { nome, documento: form.documento.trim(), telefone: form.telefone.trim(), email: form.email.trim(), observacao: form.observacao.trim() },
        form.id
      );
      toast.success(form.id ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.');
      setForm(null);
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setSalvando(false);
    }
  };

  const excluir = async (f: Fornecedor) => {
    if (!window.confirm(`Excluir ${f.nome}? As compras já registradas continuam no histórico.`)) return;
    try {
      await dados.excluirFornecedor(f.id);
      toast.success('Fornecedor excluído.');
    } catch (err) {
      toast.error(erroTexto(err));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, CNPJ ou telefone" className="input-glass h-10 flex-1" />
        <button onClick={() => setForm({ ...FORNECEDOR_VAZIO })} className={BOTAO_PRIMARIO}>
          <Plus className="w-4 h-4" /> Novo fornecedor
        </button>
      </div>

      <GlassCard className="rounded-2xl p-0">
        {lista.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-10 px-4">
            {dados.fornecedores.length === 0 ? 'Nenhum fornecedor cadastrado. Você também pode cadastrar na hora, ao registrar uma compra.' : 'Nenhum fornecedor encontrado.'}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {lista.map((f) => {
              const r = resumo.get(f.id);
              return (
                <li key={f.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 items-center justify-center shrink-0 hidden sm:flex">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-foreground break-words">{f.nome}</p>
                    <p className="text-xs text-muted-foreground">
                      {[f.documento, f.telefone, f.email].filter(Boolean).join(' · ') || 'Sem contato cadastrado'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-bold tabular-nums text-foreground">{formatarReais(r?.totalComprado || 0)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {r ? `${r.compras} compra(s) · última ${dataBr(r.ultimaCompra)}` : 'Sem compras'}
                        {r && r.emAberto > 0 ? <span className="text-amber-500"> · deve {formatarReais(r.emAberto)}</span> : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setForm({ id: f.id, nome: f.nome, documento: f.documento || '', telefone: f.telefone || '', email: f.email || '', observacao: f.observacao || '' })}
                        aria-label={`Editar ${f.nome}`}
                        className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => excluir(f)}
                        aria-label={`Excluir ${f.nome}`}
                        className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {form && (
        <Modal titulo={form.id ? 'Editar fornecedor' : 'Novo fornecedor'} onClose={() => setForm(null)}>
          <div className="space-y-3">
            <div>
              <label className={ROTULO_CAMPO}>Nome</label>
              <input autoFocus value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} className={CAMPO} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO_CAMPO}>CNPJ / CPF</label>
                <input value={form.documento} onChange={(e) => setForm({ ...form, documento: e.target.value })} placeholder="Opcional" className={CAMPO} />
              </div>
              <div>
                <label className={ROTULO_CAMPO}>Telefone / WhatsApp</label>
                <input inputMode="tel" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} placeholder="Opcional" className={CAMPO} />
              </div>
            </div>
            <div>
              <label className={ROTULO_CAMPO}>E-mail</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Opcional" className={CAMPO} />
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Observação</label>
              <input value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} placeholder="Prazo, condições, contato..." className={CAMPO} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setForm(null)} className={BOTAO_CANCELAR}>
                Cancelar
              </button>
              <button onClick={salvar} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
