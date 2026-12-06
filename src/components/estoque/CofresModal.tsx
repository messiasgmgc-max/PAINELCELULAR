'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, ArrowRightLeft, Camera, Check, Database, History, Pencil, Plus, Search, ShieldCheck, Trash2, Vault, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { cn, getAparelhoCodigo } from '@/lib/utils';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { estaNoEstoque } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import {
  SEM_COFRE,
  acharUnidadePorCodigo,
  cofreDaUnidade,
  cofreIdParaGravar,
  descricaoDaUnidade,
  foraDoLugar,
  nomeDoCofre,
  planejarTransferencia,
  resumoPorCofre,
  unidadesDoCofre,
  validarNomeCofre,
  validarRegraCofre,
  type Cofre,
  type UnidadeNoCofre,
} from '@/lib/estoque/cofres';
import { formatarReais } from '@/lib/dashboard/resumo';
import type { Aparelho } from '@/lib/db/types';
import type { FlashColor } from '@/components/conferencia/types';
import { ConferenciaScannerView } from '@/components/conferencia/ConferenciaScannerView';

type Aba = 'cofres' | 'transferir' | 'historico';

interface Movimento {
  id: string;
  aparelho_id: string | null;
  usuario_nome: string | null;
  created_at: string;
  valor_anterior: { cofre_id?: string | null } | null;
  valor_novo: { cofre_id?: string | null } | null;
  lote_id: string | null;
}

const BOTAO = 'inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap';
const BOTAO_PRIMARIO = cn(BOTAO, 'text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 font-bold');
const BOTAO_NEUTRO = cn(BOTAO, 'text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700');
const CAMPO = 'w-full h-10 rounded-xl border border-slate-700 bg-slate-800 px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500';

function tabelaFaltando(erro: { code?: string; message?: string } | null): boolean {
  const m = String(erro?.message || '').toLowerCase();
  return !!erro && (erro.code === '42P01' || erro.code === 'PGRST205' || erro.code === '42703' || m.includes('does not exist') || m.includes('could not find'));
}

function quando(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/**
 * Cofres do estoque: onde cada unidade está guardada, transferência de várias unidades
 * de uma vez (bipando ou digitando o final do IMEI), conferência de um cofre só e o
 * histórico de quem levou o quê para onde.
 */
export function CofresModal({
  aberto,
  aparelhos,
  onFechar,
  onAtualizado,
  onConferir,
  abaInicial,
  origemInicial,
  somenteUso = false,
  semConferir = false,
  semTransferir = false,
}: {
  aberto: boolean;
  aparelhos: Aparelho[];
  onFechar: () => void;
  onAtualizado: () => void | Promise<void>;
  /** `outras`: o resto do estoque, com o nome do cofre de cada unidade. */
  onConferir: (cofre: { id: string; nome: string }, unidades: Aparelho[], outras: Array<Aparelho & { cofreNome: string }>) => void;
  /** Aba em que a tela abre (Minha Área abre direto em Transferir). */
  abaInicial?: 'cofres' | 'transferir';
  /** Com abaInicial 'transferir': de qual cofre as unidades saem (ex.: SEM_COFRE). */
  origemInicial?: string;
  /** Vendedor: usa os cofres, mas não cria, edita nem desativa. */
  somenteUso?: boolean;
  semConferir?: boolean;
  semTransferir?: boolean;
}) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const [aba, setAba] = useState<Aba>('cofres');
  const [cofres, setCofres] = useState<Cofre[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [semMigration, setSemMigration] = useState(false);
  const [nomeNovo, setNomeNovo] = useState('');
  const [editando, setEditando] = useState<{ id: string; nome: string; de: string; ate: string } | null>(null);
  const [gravando, setGravando] = useState(false);

  // Transferência
  const [destino, setDestino] = useState<string>('');
  const [origem, setOrigem] = useState<string>('');
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [busca, setBusca] = useState('');
  const [comCamera, setComCamera] = useState(false);
  const [flash, setFlash] = useState<FlashColor>('none');

  const [movimentos, setMovimentos] = useState<Movimento[] | null>(null);

  const unidades = aparelhos as unknown as UnidadeNoCofre[];
  const porId = useMemo(() => new Map(unidades.map((a) => [a.id, a])), [unidades]);
  const ativos = useMemo(() => cofres.filter((c) => c.ativo !== false), [cofres]);
  const resumo = useMemo(() => resumoPorCofre(cofres, unidades), [cofres, unidades]);

  const carregarCofres = useCallback(async () => {
    if (!lojaId) return;
    setCarregando(true);
    const { data, error } = await supabase.from('estoque_cofres').select('*').eq('loja_id', lojaId).order('ordem').order('nome');
    if (error) {
      if (tabelaFaltando(error)) setSemMigration(true);
      else toast.error('Não foi possível carregar os cofres.');
    } else {
      setSemMigration(false);
      setCofres((data || []) as Cofre[]);
    }
    setCarregando(false);
  }, [lojaId]);

  const carregarHistorico = useCallback(async () => {
    if (!lojaId) return;
    const { data, error } = await supabase
      .from('movimentacoes_estoque')
      .select('id, aparelho_id, usuario_nome, created_at, valor_anterior, valor_novo, lote_id')
      .eq('loja_id', lojaId)
      .eq('origem', 'transferencia_cofre')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) toast.error('Não foi possível carregar o histórico.');
    setMovimentos((data || []) as Movimento[]);
  }, [lojaId]);

  useEffect(() => {
    if (aberto) carregarCofres();
  }, [aberto, carregarCofres]);

  useEffect(() => {
    if (!aberto || !abaInicial) return;
    const transferindo = abaInicial === 'transferir' && !semTransferir;
    setAba(transferindo ? 'transferir' : 'cofres');
    if (transferindo) setOrigem(origemInicial || '');
  }, [aberto, abaInicial, origemInicial, semTransferir]);

  useEffect(() => {
    if (aberto && aba === 'historico') carregarHistorico();
  }, [aberto, aba, carregarHistorico]);

  const escolhidas = useMemo(() => selecionados.map((id) => porId.get(id)).filter((a): a is UnidadeNoCofre => Boolean(a)), [selecionados, porId]);
  const plano = useMemo(() => planejarTransferencia(escolhidas, cofres, destino), [escolhidas, cofres, destino]);

  const achadosNaBusca = useMemo(() => {
    if (busca.trim().length < 2) return [];
    const base = (aparelhos as Aparelho[]).filter(
      (a) => estaNoEstoque(a as never) && !selecionados.includes(a.id) && (!origem || cofreDaUnidade(a, cofres) === origem)
    );
    return filtrarESortearAparelhos(base, busca).slice(0, 6);
  }, [aparelhos, busca, selecionados, origem, cofres]);

  if (!aberto) return null;

  const piscar = (cor: FlashColor) => {
    setFlash(cor);
    setTimeout(() => setFlash('none'), 450);
  };

  const adicionar = (unidade: UnidadeNoCofre) => {
    if (selecionados.includes(unidade.id)) {
      toast.info('Essa unidade já está na lista.');
      piscar('yellow');
      return;
    }
    setSelecionados((atual) => [unidade.id, ...atual]);
    setBusca('');
    piscar('green');
  };

  /** Código bipado ou digitado: entra direto quando só uma unidade bate. */
  const lerCodigo = (codigo: string) => {
    const leitura = acharUnidadePorCodigo(unidades, codigo);
    if (leitura.tipo === 'achou') adicionar(leitura.unidade);
    else if (leitura.tipo === 'varios') {
      setBusca(codigo);
      toast.info(`${leitura.candidatos.length} unidades com esse final. Toque na certa.`);
      piscar('yellow');
    } else {
      setBusca(codigo);
      piscar('red');
      if (filtrarESortearAparelhos((aparelhos as Aparelho[]).filter((a) => estaNoEstoque(a as never)), codigo).length === 0) {
        toast.error(`Nada no estoque com "${codigo}".`);
      }
    }
  };

  const criarCofre = async () => {
    const v = validarNomeCofre(nomeNovo, cofres);
    if (!v.ok) return toast.error(v.erro);
    if (!lojaId) return;
    setGravando(true);
    const { error } = await supabase.from('estoque_cofres').insert({ loja_id: lojaId, nome: v.nome, ordem: cofres.length + 1 });
    setGravando(false);
    if (error) return toast.error('Não foi possível criar o cofre.');
    setNomeNovo('');
    toast.success(`Cofre "${v.nome}" criado.`);
    carregarCofres();
  };

  const renomear = async () => {
    if (!editando || !lojaId) return;
    const v = validarNomeCofre(editando.nome, cofres, editando.id);
    if (!v.ok) return toast.error(v.erro);
    const regra = validarRegraCofre(editando.de, editando.ate);
    if (!regra.ok) return toast.error(regra.erro);
    const { error } = await supabase
      .from('estoque_cofres')
      .update({ nome: v.nome, iphone_de: regra.iphone_de, iphone_ate: regra.iphone_ate })
      .eq('id', editando.id)
      .eq('loja_id', lojaId);
    if (error) return toast.error('Não foi possível salvar o cofre.');
    setEditando(null);
    carregarCofres();
  };

  const desativar = async (id: string, nome: string, itens: number) => {
    if (itens > 0) return toast.error(`Ainda há ${itens} item(ns) nesse cofre. Transfira antes de desativar.`);
    if (!lojaId || !window.confirm(`Desativar o cofre "${nome}"? O histórico dele continua guardado.`)) return;
    const { error } = await supabase.from('estoque_cofres').update({ ativo: false }).eq('id', id).eq('loja_id', lojaId);
    if (error) return toast.error('Não foi possível desativar.');
    carregarCofres();
  };

  const abrirTransferencia = (de?: string) => {
    setOrigem(de || '');
    setDestino('');
    setSelecionados([]);
    setBusca('');
    setAba('transferir');
  };

  const transferir = async () => {
    if (!destino) return toast.error('Escolha para onde as unidades vão.');
    if (plano.mover.length === 0) return toast.error('Nenhuma unidade para mover.');
    setGravando(true);
    try {
      const nomeDestino = nomeDoCofre(cofres, cofreIdParaGravar(destino));
      const r = await aplicarMudancaEstoque(supabase, {
        ids: plano.mover,
        patch: { cofre_id: cofreIdParaGravar(destino) },
        tipo: 'edicao',
        origem: 'transferencia_cofre',
        lojaId,
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || usuario?.email || null,
        observacao: `Transferência de cofre para ${nomeDestino}`,
        // Quem foi vendido entre a leitura e o clique fica onde está.
        filtroElegivel: (estado) => estaNoEstoque(estado),
      });
      toast.success(`${r.afetados} item(ns) agora em ${nomeDestino}.`);
      if (!r.auditoriaRegistrada) toast.warning('A transferência foi feita, mas o histórico não foi gravado inteiro.');
      setSelecionados([]);
      await onAtualizado();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível transferir.');
    } finally {
      setGravando(false);
    }
  };

  const conferir = (id: string, nome: string) => {
    const doCofre = unidadesDoCofre(unidades, cofres, id);
    const ids = new Set(doCofre.map((a) => a.id));
    const outras = aparelhos
      .filter((a) => estaNoEstoque(a as never) && !ids.has(a.id))
      .map((a) => ({ ...a, cofreNome: nomeDoCofre(cofres, a.cofre_id) }));
    onConferir({ id, nome }, doCofre as unknown as Aparelho[], outras);
  };

  const adicionarTodosDaOrigem = () => {
    if (!origem) return;
    const ids = unidadesDoCofre(unidades, cofres, origem).map((a) => a.id);
    setSelecionados((atual) => [...new Set([...ids, ...atual])]);
  };

  const opcoesCofre = [...ativos.map((c) => ({ id: c.id, nome: c.nome })), { id: SEM_COFRE, nome: 'Sem cofre' }];

  return (
    <div className="fixed inset-0 z-[9998] flex items-start justify-center p-2 sm:p-4 pt-3 sm:pt-8 bg-black/85 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl text-white space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center border border-cyan-500/30">
              <Vault className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Cofres do estoque</h3>
              <p className="text-[11px] text-slate-400">Onde cada unidade está, quem levou e a conferência de cada cofre.</p>
            </div>
          </div>
          <button onClick={onFechar} aria-label="Fechar" className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {semMigration ? (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
            <Database className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold">Falta criar os cofres no banco</p>
              <p className="text-slate-300">
                Rode <code className="font-mono text-xs">supabase/migrations/20261207_estoque_cofres.sql</code> no SQL Editor do Supabase e abra de novo.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-2 overflow-x-auto">
              {(
                [
                  { id: 'cofres', rotulo: 'Cofres', icone: Vault },
                  { id: 'transferir', rotulo: 'Transferir', icone: ArrowRightLeft },
                  { id: 'historico', rotulo: 'Quem mexeu', icone: History },
                ] as const
              )
                .filter(({ id }) => !(id === 'transferir' && semTransferir))
                .map(({ id, rotulo, icone: Icone }) => (
                <button
                  key={id}
                  onClick={() => (id === 'transferir' ? abrirTransferencia() : setAba(id))}
                  className={cn(BOTAO, 'border', aba === id ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40' : 'text-slate-400 border-slate-700 hover:text-white')}
                >
                  <Icone className="w-4 h-4" /> {rotulo}
                </button>
              ))}
            </div>

            {aba === 'cofres' && (
              <div className="space-y-3">
                {carregando ? (
                  <p className="text-sm text-slate-400 py-6 text-center">Carregando...</p>
                ) : (
                  <>
                    {ativos.length === 0 && (
                      <p className="text-sm text-slate-300 rounded-2xl border border-slate-700 p-3">
                        Crie um cofre para cada lugar onde a loja guarda estoque (ex.: <b>Sala 1202</b>, <b>Sala 1406</b>). Depois use <b>Transferir</b> para dizer o que está em cada um.
                      </p>
                    )}
                    <ul className="space-y-2">
                      {resumo.map((l) => (
                        <li key={l.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                          <div className="min-w-0 flex-1">
                            {editando?.id === l.id ? (
                              <div className="space-y-2">
                                <input className={CAMPO} aria-label="Nome do cofre" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && renomear()} autoFocus />
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                                  <span>Guarda iPhones da linha</span>
                                  <input className={cn(CAMPO, 'w-16 text-center')} aria-label="Da linha" inputMode="numeric" placeholder="-" maxLength={2} value={editando.de} onChange={(e) => setEditando({ ...editando, de: e.target.value.replace(/\D/g, '') })} onKeyDown={(e) => e.key === 'Enter' && renomear()} />
                                  <span>até a</span>
                                  <input className={cn(CAMPO, 'w-16 text-center')} aria-label="Até a linha" inputMode="numeric" placeholder="-" maxLength={2} value={editando.ate} onChange={(e) => setEditando({ ...editando, ate: e.target.value.replace(/\D/g, '') })} onKeyDown={(e) => e.key === 'Enter' && renomear()} />
                                </div>
                                <p className="text-[11px] text-slate-400">
                                  Regra opcional, você decide. Vazio dos dois lados = sem regra: o cofre guarda qualquer coisa e nada é avisado como fora do lugar.
                                </p>
                                <div className="flex gap-2">
                                  <button className={BOTAO_PRIMARIO} onClick={renomear}>
                                    <Check className="w-4 h-4" /> Salvar
                                  </button>
                                  <button className={BOTAO_NEUTRO} onClick={() => setEditando(null)}>
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="font-bold truncate">
                                  {l.nome}
                                  {!l.ativo && <span className="ml-2 text-[10px] font-semibold text-slate-400">desativado</span>}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {l.unidades} unidade(s){l.itens !== l.unidades ? ` em ${l.itens} item(ns)` : ''}
                                  {l.venda > 0 ? ` · ${formatarReais(l.venda)} em preço de venda` : ''}
                                  {l.regra ? ` · guarda ${l.regra}` : ''}
                                </p>
                                {l.foraDoLugar > 0 && (
                                  <p className="text-[11px] font-semibold text-amber-400">{l.foraDoLugar} aparelho(s) aqui são de outro cofre, pela regra que a loja definiu</p>
                                )}
                              </>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {!semConferir && (
                              <button className={BOTAO_NEUTRO} disabled={l.itens === 0} onClick={() => conferir(l.id, l.nome)}>
                                <ShieldCheck className="w-4 h-4 text-cyan-400" /> Conferir
                              </button>
                            )}
                            {!semTransferir && (
                              <button className={BOTAO_NEUTRO} disabled={l.itens === 0} onClick={() => abrirTransferencia(l.id)}>
                                <ArrowRightLeft className="w-4 h-4 text-cyan-400" /> Tirar daqui
                              </button>
                            )}
                            {!somenteUso && l.id !== SEM_COFRE && l.ativo && (
                              <>
                                <button className={cn(BOTAO_NEUTRO, 'px-2.5')} aria-label={`Editar ${l.nome}`}
                                  onClick={() => {
                                    const c = cofres.find((x) => x.id === l.id);
                                    setEditando({ id: l.id, nome: l.nome, de: c?.iphone_de != null ? String(c.iphone_de) : '', ate: c?.iphone_ate != null ? String(c.iphone_ate) : '' });
                                  }}
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button className={cn(BOTAO_NEUTRO, 'px-2.5')} aria-label={`Desativar ${l.nome}`} onClick={() => desativar(l.id, l.nome, l.itens)}>
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <div className={cn('flex gap-2 pt-1', somenteUso && 'hidden')}>
                      <input className={CAMPO} placeholder="Nome do novo cofre (ex.: Sala 1202)" value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && criarCofre()} />
                      <button className={BOTAO_PRIMARIO} onClick={criarCofre} disabled={gravando}>
                        <Plus className="w-4 h-4" /> Criar cofre
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {aba === 'transferir' && (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1.5">1. Para onde você está levando?</p>
                  <div className="flex flex-wrap gap-2">
                    {opcoesCofre
                      .filter((c) => c.id !== origem)
                      .map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setDestino(c.id)}
                          className={cn(BOTAO, 'border h-11', destino === c.id ? 'bg-cyan-500 text-white border-cyan-400 font-bold' : 'text-slate-200 border-slate-700 bg-slate-800 hover:bg-slate-700')}
                        >
                          {c.nome}
                        </button>
                      ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-xs font-semibold text-slate-400">2. Bipe ou digite o final do IMEI de cada aparelho</p>
                    <button className="text-xs font-semibold text-cyan-400 inline-flex items-center gap-1 cursor-pointer" onClick={() => setComCamera((v) => !v)}>
                      <Camera className="w-3.5 h-3.5" /> {comCamera ? 'Fechar câmera' : 'Usar a câmera'}
                    </button>
                  </div>
                  {comCamera ? (
                    <ConferenciaScannerView onScan={lerCodigo} flashColor={flash} />
                  ) : (
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                      <input
                        className={cn(CAMPO, 'pl-9', flash === 'green' && 'border-emerald-500', flash === 'red' && 'border-red-500', flash === 'yellow' && 'border-amber-500')}
                        placeholder="IMEI, últimos 4 dígitos, código da etiqueta ou modelo"
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && busca.trim() && lerCodigo(busca.trim())}
                        autoFocus
                      />
                    </div>
                  )}
                  {achadosNaBusca.length > 0 && (
                    <ul className="mt-2 rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
                      {achadosNaBusca.map((a) => (
                        <li key={a.id}>
                          <button className="w-full text-left px-3 py-2 hover:bg-slate-800 cursor-pointer flex items-center justify-between gap-3" onClick={() => adicionar(a as never)}>
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold truncate">{descricaoDaUnidade(a as never)}</span>
                              <span className="block text-[11px] text-slate-400 truncate">{a.imei ? `IMEI ${a.imei}` : `Cód. ${getAparelhoCodigo(a)}`}</span>
                            </span>
                            <span className="text-[11px] text-slate-400 whitespace-nowrap">{nomeDoCofre(cofres, a.cofre_id)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {origem && (
                    <button className="mt-2 text-xs font-semibold text-cyan-400 cursor-pointer" onClick={adicionarTodosDaOrigem}>
                      + Adicionar tudo o que está em {nomeDoCofre(cofres, cofreIdParaGravar(origem))}
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-700">
                  <p className="px-3 py-2 text-xs font-semibold text-slate-400 border-b border-slate-800">
                    {escolhidas.length === 0 ? 'Nenhum aparelho na lista ainda' : `${escolhidas.length} na lista`}
                  </p>
                  <ul className="max-h-64 overflow-y-auto divide-y divide-slate-800">
                    {escolhidas.map((a) => {
                      const de = cofreDaUnidade(a, cofres);
                      const parado = Boolean(destino) && de === destino;
                      return (
                        <li key={a.id} className="px-3 py-2 flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{descricaoDaUnidade(a)}</p>
                            <p className={cn('text-[11px] truncate', parado ? 'text-amber-400' : 'text-slate-400')}>
                              {a.imei ? `IMEI ${a.imei} · ` : ''}
                              {parado ? 'já está nesse cofre' : `está em ${nomeDoCofre(cofres, cofreIdParaGravar(de))}`}
                              {!parado && destino && foraDoLugar({ ...a, cofre_id: cofreIdParaGravar(destino) }, cofres) ? (
                                <span className="text-amber-400"> · pela regra, esse modelo fica em {foraDoLugar({ ...a, cofre_id: cofreIdParaGravar(destino) }, cofres)?.nome}</span>
                              ) : null}
                            </p>
                          </div>
                          <button aria-label="Tirar da lista" className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer" onClick={() => setSelecionados((atual) => atual.filter((id) => id !== a.id))}>
                            <X className="w-4 h-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <button className={cn(BOTAO_PRIMARIO, 'w-full h-12 text-sm')} disabled={gravando || !destino || plano.mover.length === 0} onClick={transferir}>
                  <ArrowRight className="w-4 h-4" />
                  {gravando
                    ? 'Transferindo...'
                    : destino
                    ? `Levar ${plano.mover.length} para ${nomeDoCofre(cofres, cofreIdParaGravar(destino))}`
                    : 'Escolha o destino'}
                </button>
                <p className="text-[11px] text-slate-500">
                  A transferência fica registrada no seu nome ({usuario?.nome || usuario?.email || 'usuário'}). Lote de acessórios vai inteiro para o destino.
                </p>
              </div>
            )}

            {aba === 'historico' && (
              <div>
                {!movimentos ? (
                  <p className="text-sm text-slate-400 py-6 text-center">Carregando...</p>
                ) : movimentos.length === 0 ? (
                  <p className="text-sm text-slate-400 py-6 text-center">Nenhuma transferência registrada ainda.</p>
                ) : (
                  <ul className="divide-y divide-slate-800 max-h-[60vh] overflow-y-auto">
                    {movimentos.map((m) => {
                      const a = m.aparelho_id ? porId.get(m.aparelho_id) : undefined;
                      return (
                        <li key={m.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{a ? descricaoDaUnidade(a) : 'Aparelho'}</p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {a?.imei ? `IMEI ${a.imei} · ` : ''}
                              {nomeDoCofre(cofres, m.valor_anterior?.cofre_id)} <ArrowRight className="inline w-3 h-3" /> {nomeDoCofre(cofres, m.valor_novo?.cofre_id)}
                              {a && !estaNoEstoque(a) ? ' · já saiu do estoque' : ''}
                            </p>
                          </div>
                          <p className="text-xs text-slate-300 whitespace-nowrap">
                            <b>{m.usuario_nome || 'Sem nome'}</b> · {quando(m.created_at)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
