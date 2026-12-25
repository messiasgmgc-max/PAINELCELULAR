'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, ArrowRightLeft, PackageOpen, PackagePlus, Search, Settings2, ShieldCheck } from 'lucide-react';
import { EntradaAparelho } from './EntradaAparelho';
import { NovaSaidaAtacado } from '@/components/atacado/SaidaAtacado';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useContador } from '@/hooks/useContador';
import { ModalPortal } from '@/components/ModalPortal';
import { CofresModal } from '@/components/estoque/CofresModal';
import { ConferenciaEstoqueModal } from '@/components/ConferenciaEstoqueModal';
import { Modal, CAMPO } from '@/components/contador/comum';
import { cn, formatarSaudeBateria } from '@/lib/utils';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { SEM_COFRE, descricaoDaUnidade, nomeDoCofre, type Cofre, type UnidadeNoCofre } from '@/lib/estoque/cofres';
import { formatarReais } from '@/lib/dashboard/resumo';
import type { Aparelho } from '@/lib/db/types';
import {
  ACOES_MINHA_AREA,
  ROTULO_ACAO,
  alternarAcao,
  lerBloqueios,
  podeUsar,
  salvarBloqueios,
  type AcaoMinhaArea,
  type Bloqueios,
} from '@/lib/minhaArea/permissoes';

const ICONE: Record<AcaoMinhaArea, typeof Search> = { transferir: ArrowRightLeft, conferir: ShieldCheck, consultar: Search, entrada: PackagePlus, atacado: PackageOpen };
const DETALHE: Record<AcaoMinhaArea, string> = {
  transferir: 'Bipe os aparelhos e diga para onde vão',
  conferir: 'Conte o que está em um cofre',
  consultar: 'Preço, bateria e onde está',
  entrada: 'Cadastre o celular que chegou',
  atacado: 'Lojista levou: bipe, diga quem e tire a foto',
};

type Aberto = AcaoMinhaArea | 'permissoes' | 'guardar' | null;

/**
 * Atalhos do estoque na Minha Área: o vendedor leva aparelhos de um cofre para outro, confere
 * um cofre e consulta o estoque sem sair do painel dele. O dono escolhe quem pode o quê.
 */
export function AcoesRapidas({ colaboradorId, gestor, mes }: { colaboradorId: string | null; gestor: boolean; mes: string }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const [bloqueios, setBloqueios] = useState<Bloqueios>({});
  const [aberto, setAberto] = useState<Aberto>(null);

  const carregar = useCallback(async () => {
    if (!lojaId) return;
    const { data } = await supabase.from('lojas').select('configuracoes').eq('id', lojaId).maybeSingle();
    setBloqueios(lerBloqueios(data?.configuracoes));
  }, [lojaId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const [versaoTransferencias, setVersaoTransferencias] = useState(0);
  const fechar = () => {
    setAberto(null);
    setVersaoTransferencias((v) => v + 1);
  };

  const liberadas = ACOES_MINHA_AREA.filter((a) => podeUsar(bloqueios, colaboradorId, a, gestor));
  if (liberadas.length === 0 && !gestor) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-foreground">Estoque</h3>
        {gestor && (
          <button className="text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer" onClick={() => setAberto('permissoes')}>
            <Settings2 className="w-3.5 h-3.5" /> Quem pode usar
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 sm:gap-2.5">
        {liberadas.map((acao) => {
          const Icone = ICONE[acao];
          return (
            <button
              key={acao}
              onClick={() => setAberto(acao)}
              className="rounded-2xl border border-white/10 bg-slate-900/60 hover:bg-slate-800/80 hover:border-cyan-500/40 active:scale-[0.98] transition-all p-3 flex items-start gap-2.5 text-left cursor-pointer backdrop-blur-xl"
            >
              <span className="w-9 h-9 shrink-0 rounded-xl bg-cyan-500/15 border border-cyan-500/20 text-cyan-400 flex items-center justify-center">
                <Icone className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block font-bold text-[12.5px] sm:text-sm text-foreground leading-tight">{ROTULO_ACAO[acao]}</span>
                <span className="block text-[10.5px] sm:text-xs text-muted-foreground leading-tight mt-0.5 line-clamp-2">{DETALHE[acao]}</span>
              </span>
            </button>
          );
        })}
      </div>

      {aberto === 'entrada' && <EntradaAparelho onFechar={fechar} />}
      {aberto === 'atacado' && <NovaSaidaAtacado onFechar={fechar} />}
      {podeUsar(bloqueios, colaboradorId, 'transferir', gestor) && <SemCofre versao={versaoTransferencias} onGuardar={() => setAberto('guardar')} />}
      {aberto && aberto !== 'permissoes' && aberto !== 'entrada' && aberto !== 'atacado' && <EstoqueAberto acao={aberto === 'guardar' ? 'transferir' : aberto} origem={aberto === 'guardar' ? SEM_COFRE : undefined} gestor={gestor} podeConferir={podeUsar(bloqueios, colaboradorId, 'conferir', gestor)} podeTransferir={podeUsar(bloqueios, colaboradorId, 'transferir', gestor)} onFechar={fechar} />}
      <MinhasTransferenciasHoje versao={versaoTransferencias} />
      {aberto === 'permissoes' && lojaId && (
        <Permissoes
          lojaId={lojaId}
          mes={mes}
          bloqueios={bloqueios}
          onMudou={setBloqueios}
          onFechar={() => setAberto(null)}
        />
      )}
    </div>
  );
}

/** Celulares no estoque que ainda não foram guardados em nenhum cofre (ex.: recebidos em troca). */
function SemCofre({ versao, onGuardar }: { versao: number; onGuardar: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const [quantos, setQuantos] = useState(0);

  useEffect(() => {
    if (!lojaId) return;
    let vivo = true;
    (async () => {
      // Só faz sentido em loja que usa cofres.
      const { count } = await supabase.from('estoque_cofres').select('id', { count: 'exact', head: true }).eq('loja_id', lojaId);
      if (!count) return;
      const { data } = await supabase
        .from('aparelhos')
        .select('id, ativo, status, condicao, categoria, data_saida, motivo_saida, quantidade')
        .eq('loja_id', lojaId)
        .is('cofre_id', null)
        .neq('ativo', false)
        .limit(2000);
      const soltos = ((data || []) as Array<EstadoCicloAparelho & { categoria?: string | null }>).filter((a) => (!a.categoria || a.categoria === 'aparelho') && estaNoEstoque(a));
      if (vivo) setQuantos(soltos.length);
    })();
    return () => {
      vivo = false;
    };
  }, [lojaId, versao]);

  if (quantos === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <p className="text-sm text-foreground">
        <b>{quantos}</b> {quantos === 1 ? 'aparelho está' : 'aparelhos estão'} no estoque sem cofre. Ninguém sabe onde {quantos === 1 ? 'ele está' : 'eles estão'}.
      </p>
      <button className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline self-start sm:self-auto cursor-pointer whitespace-nowrap" onClick={onGuardar}>
        Guardar agora
      </button>
    </div>
  );
}

interface Levada {
  id: string;
  aparelho: string;
  de: string;
  para: string;
  hora: string;
}

/** O que quem está logado levou de um cofre para outro hoje. Some quando não levou nada. */
function MinhasTransferenciasHoje({ versao }: { versao: number }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const usuarioId = usuario?.id || null;
  const [levadas, setLevadas] = useState<Levada[]>([]);
  const [aberta, setAberta] = useState(false);

  useEffect(() => {
    if (!lojaId || !usuarioId) return;
    let vivo = true;
    (async () => {
      const inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      const { data: movimentos } = await supabase
        .from('movimentacoes_estoque')
        .select('id, aparelho_id, created_at, valor_anterior, valor_novo')
        .eq('loja_id', lojaId)
        .eq('origem', 'transferencia_cofre')
        .eq('usuario_id', usuarioId)
        .gte('created_at', inicio.toISOString())
        .order('created_at', { ascending: false })
        .limit(200);
      const lista = (movimentos || []) as Array<{ id: string; aparelho_id: string | null; created_at: string; valor_anterior: { cofre_id?: string | null } | null; valor_novo: { cofre_id?: string | null } | null }>;
      if (lista.length === 0) {
        if (vivo) setLevadas([]);
        return;
      }
      const ids = [...new Set(lista.map((m) => m.aparelho_id).filter((id): id is string => Boolean(id)))];
      const [{ data: aparelhos }, { data: cofres }] = await Promise.all([
        supabase.from('aparelhos').select('id, modelo, capacidade, cor, imei').in('id', ids),
        supabase.from('estoque_cofres').select('id, nome').eq('loja_id', lojaId),
      ]);
      const porId = new Map(((aparelhos || []) as UnidadeNoCofre[]).map((a) => [a.id, a]));
      const listaCofres = (cofres || []) as Cofre[];
      if (!vivo) return;
      setLevadas(
        lista.map((m) => {
          const a = m.aparelho_id ? porId.get(m.aparelho_id) : undefined;
          const imei = String(a?.imei || '').slice(-4);
          return {
            id: m.id,
            aparelho: a ? `${descricaoDaUnidade(a)}${imei ? ` · final ${imei}` : ''}` : 'Aparelho',
            de: nomeDoCofre(listaCofres, m.valor_anterior?.cofre_id),
            para: nomeDoCofre(listaCofres, m.valor_novo?.cofre_id),
            hora: new Date(m.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          };
        })
      );
    })();
    return () => {
      vivo = false;
    };
  }, [lojaId, usuarioId, versao]);

  if (levadas.length === 0) return null;

  return (
    <div className="rounded-2xl border border-border bg-card/60 p-3">
      <button className="w-full flex items-center justify-between gap-3 text-left cursor-pointer" onClick={() => setAberta(!aberta)}>
        <span className="text-sm text-foreground">
          Hoje você levou <b>{levadas.length}</b> {levadas.length === 1 ? 'item' : 'itens'} de um cofre para outro
        </span>
        <span className="text-xs font-semibold text-cyan-500">{aberta ? 'Esconder' : 'Ver'}</span>
      </button>
      {aberta && (
        <ul className="mt-2 divide-y divide-border/60">
          {levadas.map((l) => (
            <li key={l.id} className="py-2 text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-foreground">{l.aparelho}</span>
              <span className="text-muted-foreground inline-flex items-center gap-1">
                {l.de} <ArrowRight className="w-3 h-3" /> {l.para} · {l.hora}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Só carrega o estoque quando o vendedor abre uma das ações. */
function EstoqueAberto({ acao, origem, gestor, podeConferir, podeTransferir, onFechar }: { acao: Exclude<AcaoMinhaArea, 'entrada' | 'atacado'>; origem?: string; gestor: boolean; podeConferir: boolean; podeTransferir: boolean; onFechar: () => void }) {
  const { usuario } = useAuth();
  const { aparelhos, loading, fetchAparelhos } = useAparelhos();
  const [conferencia, setConferencia] = useState<{ id: string; nome: string; unidades: Aparelho[]; outras: Aparelho[] } | null>(null);

  if (acao === 'consultar') return <ConsultaEstoque aparelhos={aparelhos} carregando={loading} onFechar={onFechar} />;

  return (
    <ModalPortal>
      <CofresModal
        aberto={!conferencia}
        aparelhos={aparelhos}
        onFechar={onFechar}
        onAtualizado={fetchAparelhos}
        onConferir={(cofre, unidades, outras) => setConferencia({ ...cofre, unidades, outras })}
        abaInicial={acao === 'transferir' ? 'transferir' : 'cofres'}
        origemInicial={origem}
        somenteUso={!gestor}
        semConferir={!podeConferir}
        semTransferir={!podeTransferir}
      />
      {conferencia && (
        <ConferenciaEstoqueModal
          key={conferencia.id}
          isOpen
          onClose={() => setConferencia(null)}
          aparelhosEstoque={conferencia.unidades as never}
          lojaId={usuario?.lojaId || null}
          onEstoqueAtualizado={fetchAparelhos}
          escopo={{ id: conferencia.id, nome: conferencia.nome }}
          foraDoEscopo={conferencia.outras as never}
        />
      )}
    </ModalPortal>
  );
}

function ConsultaEstoque({ aparelhos, carregando, onFechar }: { aparelhos: Aparelho[]; carregando: boolean; onFechar: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const [busca, setBusca] = useState('');
  const [cofres, setCofres] = useState<Cofre[]>([]);

  useEffect(() => {
    if (!lojaId) return;
    supabase
      .from('estoque_cofres')
      .select('id, nome, ativo')
      .eq('loja_id', lojaId)
      .then(({ data }) => setCofres((data || []) as Cofre[]));
  }, [lojaId]);

  const noEstoque = useMemo(() => aparelhos.filter((a) => estaNoEstoque(a as unknown as EstadoCicloAparelho)), [aparelhos]);
  const achados = useMemo(() => (busca.trim().length < 2 ? [] : filtrarESortearAparelhos(noEstoque, busca).slice(0, 30)), [noEstoque, busca]);

  return (
    <Modal titulo="Consultar estoque" onClose={onFechar}>
      <input className={CAMPO} autoFocus placeholder="Modelo, cor, capacidade ou final do IMEI" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {carregando && aparelhos.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Carregando o estoque...</p>
      ) : busca.trim().length < 2 ? (
        <p className="text-sm text-slate-400 text-center py-4">{noEstoque.length} item(ns) no estoque. Digite para procurar.</p>
      ) : achados.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Nada no estoque com &quot;{busca.trim()}&quot;.</p>
      ) : (
        <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          {achados.map((a) => {
            const bateria = formatarSaudeBateria(a);
            const imei = String(a.imei || a.numeroSerie || '').trim();
            const quantidade = Math.floor(Number(a.quantidade)) || 1;
            const preco = Number(a.preco) || 0;
            return (
              <li key={a.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{descricaoDaUnidade(a as unknown as UnidadeNoCofre)}</p>
                  <p className="text-[11px] text-slate-400">
                    {[bateria ? `Bateria ${bateria}` : '', imei ? `IMEI final ${imei.slice(-4)}` : '', quantidade > 1 ? `${quantidade} unidades` : ''].filter(Boolean).join(' · ') || 'Sem detalhes'}
                  </p>
                  <p className="text-[11px] font-semibold text-cyan-400">{cofres.length > 0 ? `Está em: ${nomeDoCofre(cofres, a.cofre_id)}` : ''}</p>
                </div>
                <p className={cn('shrink-0 font-bold tabular-nums text-sm', preco > 0 ? 'text-emerald-400' : 'text-amber-400')}>{preco > 0 ? formatarReais(preco) : 'Sem preço'}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

function Permissoes({ lojaId, mes, bloqueios, onMudou, onFechar }: { lojaId: string; mes: string; bloqueios: Bloqueios; onMudou: (b: Bloqueios) => void; onFechar: () => void }) {
  const { dados, loading: carregando } = useContador(mes);
  const [gravando, setGravando] = useState(false);
  const fichas = dados?.papel === 'gestao' ? dados.colaboradores.filter((c) => c.ativo !== false) : [];

  const mudar = async (colaboradorId: string, acao: AcaoMinhaArea, liberado: boolean) => {
    const novos = alternarAcao(bloqueios, colaboradorId, acao, liberado);
    setGravando(true);
    try {
      // Relê antes de gravar: configuracoes guarda outras chaves que não podem sumir.
      const { data, error } = await supabase.from('lojas').select('configuracoes').eq('id', lojaId).maybeSingle();
      if (error) throw error;
      const { error: erroUpdate } = await supabase.from('lojas').update({ configuracoes: salvarBloqueios(data?.configuracoes, novos) }).eq('id', lojaId);
      if (erroUpdate) throw erroUpdate;
      onMudou(novos);
    } catch {
      toast.error('Não foi possível salvar. Tente de novo.');
    } finally {
      setGravando(false);
    }
  };

  return (
    <Modal titulo="Quem pode mexer no estoque pela Minha Área" onClose={onFechar}>
      <p className="text-xs text-slate-400">Todo mundo começa podendo tudo. Desmarque o que cada pessoa não deve fazer. Dono e gerente podem sempre.</p>
      {carregando && fichas.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Carregando a equipe...</p>
      ) : fichas.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Nenhuma ficha de colaborador ainda. Cadastre em Contador › Equipe e salários.</p>
      ) : (
        <ul className="space-y-2">
          {fichas.map((c) => (
            <li key={c.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 space-y-2">
              <p className="font-bold text-sm">{c.nome}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {ACOES_MINHA_AREA.map((acao) => (
                  <label key={acao} className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-cyan-500" disabled={gravando} checked={podeUsar(bloqueios, c.id, acao)} onChange={(e) => mudar(c.id, acao, e.target.checked)} />
                    {ROTULO_ACAO[acao]}
                  </label>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
