'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Ban, Check, ChevronLeft, ChevronRight, Gift, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { cn } from '@/lib/utils';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { chaveVendedor, lerValorDigitado, mesAnterior, SEM_VENDEDOR } from '@/lib/financeiro/regras';
import {
  DIAS_DA_SEMANA,
  ROTULO_RECORRENCIA,
  custoFixoMensal,
  nomeNasVendas,
  resumoFolha,
  type Beneficio,
  type Colaborador,
  type RecorrenciaBeneficio,
  type Solicitacao,
} from '@/lib/contador/regras';
import type { Contador, DadosGestao } from '@/hooks/useContador';
import {
  AREA,
  BOTAO_PERIGO,
  BOTAO_PRIMARIO,
  BOTAO_SECUNDARIO,
  CAMPO,
  Kpi,
  LinhaCobranca,
  Modal,
  ModalNovoPedido,
  ModalPagar,
  ROTULO_CAMPO,
  Vazio,
  comAviso,
  dataBr,
  erroTexto,
  nomeDoMes,
} from './comum';

type Secao = 'visao' | 'cobrancas' | 'equipe' | 'comissoes';
type Filtro = 'abertas' | 'pagas' | 'encerradas' | 'todas';

const SECOES: Array<{ id: Secao; rotulo: string }> = [
  { id: 'visao', rotulo: 'Visão geral' },
  { id: 'cobrancas', rotulo: 'Pedidos e pagamentos' },
  { id: 'equipe', rotulo: 'Equipe e salários' },
  { id: 'comissoes', rotulo: 'Comissões' },
];

const BOTAO_PEQUENO = 'h-9 px-3';

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------

function ModalDecidir({ contador, s, nome, aprovar, hoje, onClose }: { contador: Contador; s: Solicitacao; nome: string; aprovar: boolean; hoje: string; onClose: () => void }) {
  const [resposta, setResposta] = useState('');
  const [vencimento, setVencimento] = useState(s.vencimento < hoje ? hoje : s.vencimento);
  const [salvando, setSalvando] = useState(false);
  const valor = numeroSeguro(s.valor);

  const confirmar = async () => {
    if (!aprovar && !resposta.trim()) return toast.error('Diga ao colaborador por que o pedido foi recusado.');
    setSalvando(true);
    const ok = await comAviso(
      () => contador.executar('decidir', { id: s.id, aprovar, resposta, vencimento }),
      aprovar ? (valor > 0 ? 'Aprovado. Entrou em contas a pagar no Financeiro.' : 'Pedido aprovado.') : 'Pedido recusado.'
    );
    setSalvando(false);
    if (ok) onClose();
  };

  return (
    <Modal titulo={aprovar ? 'Aprovar pedido' : 'Recusar pedido'} onClose={onClose}>
      <div className="space-y-3">
        <div className="rounded-2xl bg-slate-800/70 border border-slate-700 p-3">
          <p className="text-sm font-semibold">{s.titulo}</p>
          <p className="text-xs text-slate-400">{nome}</p>
          {s.descricao && <p className="text-xs text-slate-300 mt-1 break-words">Motivo: {s.descricao}</p>}
          {valor > 0 && <p className="text-2xl font-bold tabular-nums text-emerald-400 mt-1">{formatarReais(valor)}</p>}
        </div>
        {aprovar && valor > 0 && (
          <div>
            <label className={ROTULO_CAMPO}>Pagar em</label>
            <input type="date" className={CAMPO} value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
          </div>
        )}
        <div>
          <label className={ROTULO_CAMPO}>{aprovar ? 'Recado para o colaborador (opcional)' : 'Por que foi recusado'}</label>
          <textarea className={AREA} maxLength={500} value={resposta} onChange={(e) => setResposta(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={BOTAO_SECUNDARIO} onClick={onClose} disabled={salvando}>
            Voltar
          </button>
          <button className={aprovar ? BOTAO_PRIMARIO : BOTAO_PERIGO} onClick={confirmar} disabled={salvando}>
            {aprovar ? <Check className="w-4 h-4" /> : <Ban className="w-4 h-4" />} {aprovar ? 'Aprovar' : 'Recusar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ModalColaborador({ contador, dados, colaborador, onClose }: { contador: Contador; dados: DadosGestao; colaborador: Colaborador | null; onClose: () => void }) {
  const c = colaborador;
  const [form, setForm] = useState({
    nome: c?.nome || '',
    cargo: c?.cargo || 'vendedor',
    email: c?.email || '',
    vendedor_nome: c?.vendedor_nome || '',
    telefone: c?.telefone || '',
    chave_pix: c?.chave_pix || '',
    salario: c ? String(numeroSeguro(c.salario) || '') : '',
    dia_pagamento: String(c?.dia_pagamento || 5),
    adiantamento_percentual: c && numeroSeguro(c.adiantamento_percentual) > 0 ? String(numeroSeguro(c.adiantamento_percentual)) : '',
    adiantamento_dia: String(c?.adiantamento_dia || 20),
    meta_mensal: c && numeroSeguro(c.meta_mensal) > 0 ? String(numeroSeguro(c.meta_mensal)) : '',
    data_admissao: c?.data_admissao || '',
    observacao: c?.observacao || '',
  });
  const [salvando, setSalvando] = useState(false);
  const campo = (chave: keyof typeof form) => ({ value: form[chave], onChange: (e: { target: { value: string } }) => setForm({ ...form, [chave]: e.target.value }) });

  const usados = new Set(dados.colaboradores.filter((x) => x.id !== c?.id).map((x) => (x.email || '').toLowerCase()));
  const loginsLivres = dados.logins.filter((l) => l.email && !usados.has(l.email.toLowerCase()));
  const vendedoresNasVendas = dados.comissoes.map((x) => x.vendedor).filter((v) => v !== SEM_VENDEDOR);

  const importar = (id: string) => {
    const pessoa = dados.equipe.find((p) => p.id === id);
    if (!pessoa) return;
    setForm({ ...form, nome: pessoa.nome, cargo: pessoa.cargo || form.cargo, telefone: pessoa.telefone || '', email: pessoa.email || form.email });
  };

  const salvar = async () => {
    if (!form.nome.trim()) return toast.error('Informe o nome.');
    const salario = form.salario.trim() ? lerValorDigitado(form.salario) : 0;
    const meta = form.meta_mensal.trim() ? lerValorDigitado(form.meta_mensal) : 0;
    if (salario === null || meta === null) return toast.error('Confira os valores digitados.');
    setSalvando(true);
    const ok = await comAviso(
      () =>
        contador.executar('salvar_colaborador', {
          ...form,
          id: c?.id,
          salario,
          meta_mensal: meta,
          adiantamento_percentual: Number(form.adiantamento_percentual.replace(',', '.')) || 0,
          ativo: c ? c.ativo !== false : true,
        }),
      c ? 'Ficha atualizada.' : 'Colaborador cadastrado. Salário e benefícios já entram na folha deste mês.'
    );
    setSalvando(false);
    if (ok) onClose();
  };

  return (
    <Modal titulo={c ? `Ficha de ${c.nome}` : 'Novo colaborador'} onClose={onClose}>
      <div className="space-y-3">
        {!c && dados.equipe.length > 0 && (
          <div>
            <label className={ROTULO_CAMPO}>Aproveitar cadastro da aba Equipe</label>
            <select className={CAMPO} defaultValue="" onChange={(e) => importar(e.target.value)}>
              <option value="">Digitar do zero</option>
              {dados.equipe.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                  {p.cargo ? ` (${p.cargo})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Nome</label>
            <input className={CAMPO} maxLength={80} {...campo('nome')} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Cargo</label>
            <input className={CAMPO} maxLength={40} {...campo('cargo')} />
          </div>
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Login no sistema (e-mail)</label>
          <input className={CAMPO} list="contador-logins" placeholder="É por ele que a pessoa vê o próprio painel" {...campo('email')} />
          <datalist id="contador-logins">
            {loginsLivres.map((l) => (
              <option key={l.email} value={l.email}>
                {l.nome || l.email}
              </option>
            ))}
          </datalist>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Nome nas vendas</label>
            <input className={CAMPO} list="contador-vendedores" placeholder={form.nome || 'Igual ao nome'} {...campo('vendedor_nome')} />
            <datalist id="contador-vendedores">
              {vendedoresNasVendas.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Meta do mês (R$)</label>
            <input className={CAMPO} inputMode="decimal" placeholder="Sem meta" {...campo('meta_mensal')} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Salário (R$)</label>
            <input className={CAMPO} inputMode="decimal" placeholder="0,00" {...campo('salario')} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Dia do pagamento</label>
            <input className={CAMPO} type="number" min={1} max={31} {...campo('dia_pagamento')} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Vale (% do salário)</label>
            <input className={CAMPO} inputMode="decimal" placeholder="Sem vale" {...campo('adiantamento_percentual')} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Dia do vale</label>
            <input className={CAMPO} type="number" min={1} max={31} disabled={!form.adiantamento_percentual.trim()} {...campo('adiantamento_dia')} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Chave Pix</label>
            <input className={CAMPO} maxLength={120} {...campo('chave_pix')} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Admissão</label>
            <input className={CAMPO} type="date" {...campo('data_admissao')} />
          </div>
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Anotações (só o gestor vê)</label>
          <textarea className={cn(AREA, 'h-16')} maxLength={500} {...campo('observacao')} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={BOTAO_SECUNDARIO} onClick={onClose} disabled={salvando}>
            Voltar
          </button>
          <button className={BOTAO_PRIMARIO} onClick={salvar} disabled={salvando}>
            <Check className="w-4 h-4" /> Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ModalBeneficio({ contador, colaborador, hoje, onClose }: { contador: Contador; colaborador: Colaborador; hoje: string; onClose: () => void }) {
  const [form, setForm] = useState({ nome: '', valor: '', recorrencia: 'mensal' as RecorrenciaBeneficio, dia_semana: '5', dia_mes: '1', data_inicio: hoje });
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    const valor = lerValorDigitado(form.valor);
    if (!form.nome.trim()) return toast.error('Dê um nome ao benefício.');
    if (valor === null || valor <= 0) return toast.error('Informe o valor.');
    setSalvando(true);
    const ok = await comAviso(
      () =>
        contador.executar('salvar_beneficio', {
          colaborador_id: colaborador.id,
          nome: form.nome,
          valor,
          recorrencia: form.recorrencia,
          dia_semana: Number(form.dia_semana),
          dia_mes: Number(form.dia_mes),
          data_inicio: form.recorrencia === 'unica' || form.recorrencia === 'quinzenal' ? form.data_inicio : null,
        }),
      'Benefício cadastrado.'
    );
    setSalvando(false);
    if (ok) onClose();
  };

  return (
    <Modal titulo={`Benefício de ${colaborador.nome}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Benefício</label>
            <input className={CAMPO} list="contador-beneficios" maxLength={60} placeholder="Vale-transporte" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            <datalist id="contador-beneficios">
              {['Vale-transporte', 'Vale-refeição', 'Vale-alimentação', 'Ajuda de custo', 'Plano de saúde', 'Gasolina'].map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={ROTULO_CAMPO}>Valor (R$)</label>
            <input className={CAMPO} inputMode="decimal" placeholder="0,00" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Repete</label>
            <select className={CAMPO} value={form.recorrencia} onChange={(e) => setForm({ ...form, recorrencia: e.target.value as RecorrenciaBeneficio })}>
              {(Object.keys(ROTULO_RECORRENCIA) as RecorrenciaBeneficio[]).map((r) => (
                <option key={r} value={r}>
                  {ROTULO_RECORRENCIA[r]}
                </option>
              ))}
            </select>
          </div>
          {form.recorrencia === 'semanal' && (
            <div>
              <label className={ROTULO_CAMPO}>Dia da semana</label>
              <select className={CAMPO} value={form.dia_semana} onChange={(e) => setForm({ ...form, dia_semana: e.target.value })}>
                {DIAS_DA_SEMANA.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
          {form.recorrencia === 'mensal' && (
            <div>
              <label className={ROTULO_CAMPO}>Dia do mês</label>
              <input className={CAMPO} type="number" min={1} max={31} value={form.dia_mes} onChange={(e) => setForm({ ...form, dia_mes: e.target.value })} />
            </div>
          )}
          {(form.recorrencia === 'unica' || form.recorrencia === 'quinzenal') && (
            <div>
              <label className={ROTULO_CAMPO}>{form.recorrencia === 'unica' ? 'Data' : 'Primeira data'}</label>
              <input className={CAMPO} type="date" value={form.data_inicio} onChange={(e) => setForm({ ...form, data_inicio: e.target.value })} />
            </div>
          )}
        </div>
        <p className="text-[11px] text-slate-400">Cada vencimento vira uma conta a pagar no Financeiro, sem você precisar lançar.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button className={BOTAO_SECUNDARIO} onClick={onClose} disabled={salvando}>
            Voltar
          </button>
          <button className={BOTAO_PRIMARIO} onClick={salvar} disabled={salvando}>
            <Check className="w-4 h-4" /> Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

function quandoPaga(b: Beneficio): string {
  if (b.recorrencia === 'semanal') return `toda ${DIAS_DA_SEMANA[b.dia_semana ?? 5].toLowerCase()}`;
  if (b.recorrencia === 'mensal') return `todo dia ${b.dia_mes ?? 1}`;
  if (b.recorrencia === 'quinzenal') return `a cada 14 dias, desde ${dataBr(b.data_inicio)}`;
  return `em ${dataBr(b.data_inicio)}`;
}

export function PainelGestao({ contador, dados, mes, setMes }: { contador: Contador; dados: DadosGestao; mes: string; setMes: (mes: string) => void }) {
  const [secao, setSecao] = useState<Secao>('visao');
  const [filtro, setFiltro] = useState<Filtro>('abertas');
  const [filtroPessoa, setFiltroPessoa] = useState('');
  const [decidir, setDecidir] = useState<{ s: Solicitacao; aprovar: boolean } | null>(null);
  const [pagar, setPagar] = useState<Solicitacao | null>(null);
  const [fichaAberta, setFichaAberta] = useState<Colaborador | 'novo' | null>(null);
  const [beneficioDe, setBeneficioDe] = useState<Colaborador | null>(null);
  const [lancar, setLancar] = useState(false);
  const [fechando, setFechando] = useState(false);

  const { hoje, colaboradores, beneficios, solicitacoes, comissoes } = dados;
  const mesAtual = hoje.slice(0, 7);
  const ativos = useMemo(() => colaboradores.filter((c) => c.ativo !== false), [colaboradores]);
  const nomes = useMemo(() => new Map(colaboradores.map((c) => [c.id, c.nome])), [colaboradores]);
  const nomeDe = (s: Solicitacao) => nomes.get(s.colaborador_id) || 'Colaborador';
  const resumo = useMemo(() => resumoFolha(solicitacoes, mes, hoje), [solicitacoes, mes, hoje]);
  const comissaoPor = useMemo(() => new Map(comissoes.map((c) => [chaveVendedor(c.vendedor), c])), [comissoes]);

  const aguardando = useMemo(() => solicitacoes.filter((s) => s.status === 'pendente').sort((a, b) => (a.created_at || '').localeCompare(b.created_at || '')), [solicitacoes]);
  const aPagar = useMemo(() => solicitacoes.filter((s) => s.status === 'aprovado').sort((a, b) => a.vencimento.localeCompare(b.vencimento)), [solicitacoes]);
  const custoFixo = useMemo(() => ativos.reduce((t, c) => t + custoFixoMensal(c, beneficios), 0), [ativos, beneficios]);

  const lista = useMemo(() => {
    return solicitacoes
      .filter((s) => !filtroPessoa || s.colaborador_id === filtroPessoa)
      .filter((s) => {
        if (filtro === 'abertas') return s.status === 'pendente' || s.status === 'aprovado';
        if (filtro === 'pagas') return s.status === 'pago';
        if (filtro === 'encerradas') return s.status === 'recusado' || s.status === 'cancelado';
        return true;
      })
      .sort((a, b) => (filtro === 'abertas' ? a.vencimento.localeCompare(b.vencimento) : b.vencimento.localeCompare(a.vencimento)));
  }, [solicitacoes, filtro, filtroPessoa]);

  const cancelar = (s: Solicitacao) => {
    if (!window.confirm(`Cancelar "${s.titulo}" de ${nomeDe(s)}? A conta a pagar no Financeiro também é removida.`)) return;
    comAviso(() => contador.executar('cancelar', { id: s.id }), 'Cobrança cancelada.');
  };

  const acoesDe = (s: Solicitacao) => {
    if (s.status === 'pendente') {
      return (
        <>
          <button className={cn(BOTAO_PRIMARIO, BOTAO_PEQUENO)} onClick={() => setDecidir({ s, aprovar: true })}>
            <Check className="w-4 h-4" /> Aprovar
          </button>
          <button className={cn(BOTAO_PERIGO, BOTAO_PEQUENO)} onClick={() => setDecidir({ s, aprovar: false })}>
            Recusar
          </button>
        </>
      );
    }
    if (s.status === 'aprovado') {
      return (
        <>
          <button className={cn(BOTAO_PRIMARIO, BOTAO_PEQUENO)} onClick={() => setPagar(s)}>
            <Check className="w-4 h-4" /> {numeroSeguro(s.valor) > 0 ? 'Pagar' : 'Concluir'}
          </button>
          <button className={cn(BOTAO_SECUNDARIO, BOTAO_PEQUENO, 'px-2.5')} aria-label="Cancelar cobrança" title="Cancelar cobrança" onClick={() => cancelar(s)}>
            <X className="w-4 h-4" />
          </button>
        </>
      );
    }
    return null;
  };

  const removerColaborador = (c: Colaborador) => {
    if (!window.confirm(`Remover ${c.nome}? Se já houver pagamentos no histórico, a ficha é só desligada.`)) return;
    comAviso(async () => {
      const r = await contador.executar<{ desligado: boolean }>('remover_colaborador', { id: c.id });
      if (r.desligado) toast.info(`${c.nome} tem histórico: a ficha foi desligada, não apagada.`);
    }, 'Feito.');
  };

  const removerBeneficio = (b: Beneficio) => {
    if (!window.confirm(`Remover o benefício "${b.nome}"? As cobranças futuras dele são canceladas.`)) return;
    comAviso(() => contador.executar('remover_beneficio', { id: b.id }), 'Benefício removido.');
  };

  const fecharComissoes = async () => {
    setFechando(true);
    try {
      const r = await contador.executar<{ geradas: number }>('fechar_comissoes', { mes });
      if (r.geradas === 0) toast.info('Nada novo: as comissões desse mês já foram fechadas ou ninguém tem comissão a receber.');
      else toast.success(`${r.geradas} comissão(ões) lançada(s) em pagamentos a fazer.`);
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setFechando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="scroll-row pb-1">
          {SECOES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSecao(s.id)}
              className={cn(
                'h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                secao === s.id ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40' : 'bg-background/40 text-muted-foreground border-border hover:text-foreground'
              )}
            >
              {s.rotulo}
              {s.id === 'cobrancas' && aguardando.length > 0 && <span className="ml-2 px-1.5 py-0.5 rounded-full bg-violet-500 text-white text-[10px] font-bold">{aguardando.length}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 self-start lg:self-auto">
          <button onClick={() => setMes(mesAnterior(mes))} aria-label="Mês anterior" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="min-w-[10.5rem] text-center text-sm font-bold text-foreground">{nomeDoMes(mes)}</span>
          <button onClick={() => setMes(mesAnterior(mes, -1))} disabled={mes >= mesAtual} aria-label="Próximo mês" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {secao === 'visao' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Kpi titulo="Aguardando sua decisão" valor={String(resumo.aguardando.quantidade)} detalhe={resumo.aguardando.total > 0 ? formatarReais(resumo.aguardando.total) : 'Nenhum pedido novo'} tom="violeta" />
            <Kpi titulo="Pagar hoje ou atrasado" valor={formatarReais(resumo.vencidas.total)} detalhe={`${resumo.vencidas.quantidade} pagamento(s)`} tom={resumo.vencidas.quantidade > 0 ? 'vermelho' : 'verde'} />
            <Kpi titulo="Próximos 7 dias" valor={formatarReais(resumo.proximos7.total)} detalhe={`${resumo.proximos7.quantidade} pagamento(s)`} tom="ambar" />
            <Kpi titulo={`Equipe em ${nomeDoMes(mes).split(' ')[0].toLowerCase()}`} valor={formatarReais(resumo.previstoNoMes)} detalhe={`${formatarReais(resumo.pagoNoMes)} já pago · custo fixo ${formatarReais(custoFixo)}/mês`} tom="azul" />
          </div>

          {colaboradores.length === 0 && (
            <GlassCard className="rounded-2xl p-4 sm:p-6">
              <h3 className="font-bold text-foreground">Comece cadastrando a equipe</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Informe salário, dia de pagamento e benefícios de cada pessoa. A partir daí o salário e os benefícios aparecem sozinhos em pagamentos a fazer e no Financeiro, e cada vendedor passa a ter o próprio painel.
              </p>
              <button className={cn(BOTAO_PRIMARIO, 'mt-3 self-start')} onClick={() => setFichaAberta('novo')}>
                <UserPlus className="w-4 h-4" /> Cadastrar colaborador
              </button>
            </GlassCard>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <GlassCard className="rounded-2xl p-4 sm:p-6">
              <h3 className="font-bold text-foreground">Pedidos da equipe</h3>
              <p className="text-xs text-muted-foreground">O que os colaboradores pediram e está esperando você.</p>
              {aguardando.length === 0 ? <Vazio>Nenhum pedido aguardando resposta.</Vazio> : aguardando.map((s) => <LinhaCobranca key={s.id} s={s} hoje={hoje} nome={nomeDe(s)} acoes={acoesDe(s)} />)}
            </GlassCard>
            <GlassCard className="rounded-2xl p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-foreground">Pagamentos a fazer</h3>
                  <p className="text-xs text-muted-foreground">Salários, benefícios, comissões e pedidos aprovados, por data.</p>
                </div>
                {ativos.length > 0 && (
                  <button className={cn(BOTAO_SECUNDARIO, BOTAO_PEQUENO)} onClick={() => setLancar(true)}>
                    <Plus className="w-4 h-4" /> Lançar
                  </button>
                )}
              </div>
              {aPagar.length === 0 ? <Vazio>Nada a pagar para a equipe.</Vazio> : aPagar.slice(0, 12).map((s) => <LinhaCobranca key={s.id} s={s} hoje={hoje} nome={nomeDe(s)} acoes={acoesDe(s)} />)}
              {aPagar.length > 12 && (
                <button className={cn(BOTAO_SECUNDARIO, 'mt-3 self-start')} onClick={() => setSecao('cobrancas')}>
                  Ver os {aPagar.length} pagamentos
                </button>
              )}
            </GlassCard>
          </div>
        </>
      )}

      {secao === 'cobrancas' && (
        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <div className="scroll-row md:w-auto">
              {(
                [
                  ['abertas', 'Em aberto'],
                  ['pagas', 'Pagas'],
                  ['encerradas', 'Recusadas e canceladas'],
                  ['todas', 'Todas'],
                ] as Array<[Filtro, string]>
              ).map(([id, rotulo]) => (
                <button
                  key={id}
                  onClick={() => setFiltro(id)}
                  className={cn(
                    'h-9 px-3 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer',
                    filtro === id ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40' : 'text-muted-foreground border-border hover:text-foreground'
                  )}
                >
                  {rotulo}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 md:ml-auto">
              <select
                aria-label="Filtrar por colaborador"
                className="h-9 rounded-xl border border-border bg-background/60 px-2 text-xs text-foreground min-w-0"
                value={filtroPessoa}
                onChange={(e) => setFiltroPessoa(e.target.value)}
              >
                <option value="">Toda a equipe</option>
                {colaboradores.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
              {ativos.length > 0 && (
                <button className={cn(BOTAO_PRIMARIO, BOTAO_PEQUENO)} onClick={() => setLancar(true)}>
                  <Plus className="w-4 h-4" /> Lançar pagamento
                </button>
              )}
            </div>
          </div>
          <div className="mt-2">
            {lista.length === 0 ? <Vazio>Nada por aqui.</Vazio> : lista.slice(0, 200).map((s) => <LinhaCobranca key={s.id} s={s} hoje={hoje} nome={nomeDe(s)} acoes={acoesDe(s)} />)}
          </div>
        </GlassCard>
      )}

      {secao === 'equipe' && (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {ativos.length} pessoa(s) · custo fixo de <strong className="text-foreground">{formatarReais(custoFixo)}</strong> por mês
            </p>
            <button className={BOTAO_PRIMARIO} onClick={() => setFichaAberta('novo')}>
              <UserPlus className="w-4 h-4" /> Novo colaborador
            </button>
          </div>
          {colaboradores.length === 0 && (
            <GlassCard className="rounded-2xl">
              <Vazio>Nenhum colaborador cadastrado.</Vazio>
            </GlassCard>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {colaboradores.map((c) => {
              const dele = beneficios.filter((b) => b.colaborador_id === c.id);
              const custo = custoFixoMensal(c, beneficios);
              const vendas = comissaoPor.get(chaveVendedor(nomeNasVendas(c)));
              const custoTotal = custo + (vendas?.comissao || 0);
              const desligado = c.ativo === false;
              return (
                <GlassCard key={c.id} className={cn('rounded-2xl p-4 sm:p-5', desligado && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate">
                        {c.nome} {desligado && <span className="text-xs font-semibold text-muted-foreground">(desligado)</span>}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {c.cargo}
                        {c.email ? ` · ${c.email}` : ' · sem login ligado'}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button className={cn(BOTAO_SECUNDARIO, 'h-9 px-2.5')} aria-label={`Editar ${c.nome}`} title="Editar ficha" onClick={() => setFichaAberta(c)}>
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button className={cn(BOTAO_SECUNDARIO, 'h-9 px-2.5')} aria-label={`Remover ${c.nome}`} title="Remover" onClick={() => removerColaborador(c)}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 mt-3 text-sm">
                    <div>
                      <p className="text-[11px] text-muted-foreground">Salário</p>
                      <p className="font-semibold tabular-nums text-foreground">{formatarReais(numeroSeguro(c.salario))}</p>
                      <p className="text-[11px] text-muted-foreground">dia {c.dia_pagamento}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Vendeu no mês</p>
                      <p className="font-semibold tabular-nums text-foreground">{formatarReais(vendas?.faturamento || 0)}</p>
                      <p className="text-[11px] text-muted-foreground">{vendas?.quantidade || 0} venda(s)</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Custo no mês</p>
                      <p className="font-semibold tabular-nums text-foreground">{formatarReais(custoTotal)}</p>
                      <p className="text-[11px] text-muted-foreground">{custoTotal > 0 && vendas ? `vende ${(vendas.faturamento / custoTotal).toFixed(1).replace('.', ',')}× o que custa` : `comissão ${formatarReais(vendas?.comissao || 0)}`}</p>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-border/60">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-muted-foreground">Benefícios</p>
                      {!desligado && (
                        <button className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-500 hover:underline cursor-pointer" onClick={() => setBeneficioDe(c)}>
                          <Gift className="w-3.5 h-3.5" /> Adicionar
                        </button>
                      )}
                    </div>
                    {dele.length === 0 ? (
                      <p className="text-xs text-muted-foreground mt-1">Nenhum benefício.</p>
                    ) : (
                      dele.map((b) => (
                        <div key={b.id} className="flex items-center justify-between gap-2 text-sm mt-1.5">
                          <span className="min-w-0 text-foreground">
                            {b.nome} <span className="text-xs text-muted-foreground">({quandoPaga(b)})</span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="font-semibold tabular-nums text-foreground">{formatarReais(numeroSeguro(b.valor))}</span>
                            <button className="p-1.5 text-muted-foreground hover:text-red-500 cursor-pointer" aria-label={`Remover ${b.nome}`} onClick={() => removerBeneficio(b)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>
        </>
      )}

      {secao === 'comissoes' && (
        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <h3 className="font-bold text-foreground">Comissões — {nomeDoMes(mes)}</h3>
              <p className="text-xs text-muted-foreground">
                O percentual de cada vendedor é definido em Financeiro › Comissões. {mes >= mesAtual ? 'O mês ainda está aberto: volte um mês para fechar e lançar o pagamento.' : 'Fechar lança a comissão de cada um em pagamentos a fazer.'}
              </p>
            </div>
            {mes < mesAtual && (
              <button className={BOTAO_PRIMARIO} onClick={fecharComissoes} disabled={fechando}>
                <Check className="w-4 h-4" /> Fechar comissões do mês
              </button>
            )}
          </div>
          {comissoes.length === 0 ? (
            <Vazio>Nenhuma venda neste mês.</Vazio>
          ) : (
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3 font-medium">Vendedor</th>
                    <th className="py-2 pr-3 font-medium text-right">Vendas</th>
                    <th className="py-2 pr-3 font-medium text-right">Faturamento</th>
                    <th className="py-2 pr-3 font-medium text-right">%</th>
                    <th className="py-2 font-medium text-right">Comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {comissoes.map((c) => {
                    const temFicha = ativos.some((a) => chaveVendedor(nomeNasVendas(a)) === chaveVendedor(c.vendedor));
                    return (
                      <tr key={c.vendedor} className="border-b border-border/50 last:border-b-0">
                        <td className="py-2 pr-3 text-foreground">
                          {c.vendedor}
                          {!temFicha && c.vendedor !== SEM_VENDEDOR && <span className="block text-[11px] text-amber-600 dark:text-amber-400">Sem ficha: não entra no fechamento</span>}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-foreground">{c.quantidade}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-foreground">{formatarReais(c.faturamento)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">{c.percentual}%</td>
                        <td className="py-2 text-right tabular-nums font-semibold text-foreground">{formatarReais(c.comissao)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {decidir && <ModalDecidir contador={contador} s={decidir.s} nome={nomeDe(decidir.s)} aprovar={decidir.aprovar} hoje={hoje} onClose={() => setDecidir(null)} />}
      {pagar && <ModalPagar contador={contador} s={pagar} nome={nomeDe(pagar)} hoje={hoje} onClose={() => setPagar(null)} />}
      {fichaAberta && <ModalColaborador contador={contador} dados={dados} colaborador={fichaAberta === 'novo' ? null : fichaAberta} onClose={() => setFichaAberta(null)} />}
      {beneficioDe && <ModalBeneficio contador={contador} colaborador={beneficioDe} hoje={hoje} onClose={() => setBeneficioDe(null)} />}
      {lancar && <ModalNovoPedido contador={contador} hoje={hoje} colaboradores={ativos} onClose={() => setLancar(false)} />}
    </div>
  );
}
