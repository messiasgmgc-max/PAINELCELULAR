'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useContador } from '@/hooks/useContador';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, CAMPO, Modal, nomeDoMes } from '@/components/contador/comum';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { chaveVendedor, lerValorDigitado } from '@/lib/financeiro/regras';
import { nomeNasVendas } from '@/lib/contador/regras';

/**
 * Metas do mês de toda a equipe numa tela só: o dono digita quanto cada pessoa precisa vender
 * e vê quanto ela já vendeu. A meta vale para o mês corrente e os seguintes, até ser trocada.
 */
export function MetasDaEquipe({ mes, onFechar, onSalvo }: { mes: string; onFechar: () => void; onSalvo?: () => void }) {
  const contador = useContador(mes);
  const dados = contador.dados?.papel === 'gestao' ? contador.dados : null;
  const fichas = useMemo(() => (dados?.colaboradores || []).filter((c) => c.ativo !== false), [dados]);
  const vendido = useMemo(() => new Map((dados?.comissoes || []).map((c) => [chaveVendedor(c.vendedor), c.faturamento])), [dados]);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setTextos(Object.fromEntries(fichas.map((c) => [c.id, numeroSeguro(c.meta_mensal) > 0 ? String(numeroSeguro(c.meta_mensal)).replace('.', ',') : ''])));
  }, [fichas]);

  const totalMetas = fichas.reduce((t, c) => t + (lerValorDigitado(textos[c.id] || '') || 0), 0);

  const salvar = async () => {
    const metas = fichas.map((c) => ({ id: c.id, meta: textos[c.id]?.trim() ? lerValorDigitado(textos[c.id]) : 0 }));
    if (metas.some((m) => m.meta === null || (m.meta as number) < 0)) return toast.error('Confira os valores: use só números, ex.: 50000.');
    setSalvando(true);
    try {
      await contador.executar('definir_metas', { metas });
      toast.success('Metas salvas.');
      onSalvo?.();
      onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar as metas.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo={`Metas da equipe · ${nomeDoMes(mes)}`} onClose={onFechar}>
      <p className="text-xs text-slate-400">Quanto cada pessoa precisa vender no mês. Deixe vazio para quem não tem meta. A meta continua valendo nos próximos meses até você trocar.</p>
      {contador.loading && fichas.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Carregando a equipe...</p>
      ) : fichas.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">Nenhuma ficha de colaborador ainda. Cadastre em Contador › Equipe e salários.</p>
      ) : (
        <>
          <ul className="space-y-2">
            {fichas.map((c) => {
              const ja = vendido.get(chaveVendedor(nomeNasVendas(c))) || 0;
              const meta = lerValorDigitado(textos[c.id] || '') || 0;
              return (
                <li key={c.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate">{c.nome}</p>
                    <p className="text-[11px] text-slate-400">
                      Vendeu {formatarReais(ja)} no mês{meta > 0 ? ` · ${Math.round((ja / meta) * 100)}% da meta` : ''}
                    </p>
                  </div>
                  <div className="relative w-36 shrink-0">
                    <span className="absolute left-3 top-2.5 text-xs text-slate-500">R$</span>
                    <input
                      className={`${CAMPO} pl-9 text-right`}
                      inputMode="decimal"
                      placeholder="Sem meta"
                      aria-label={`Meta de ${c.nome}`}
                      value={textos[c.id] || ''}
                      onChange={(e) => setTextos({ ...textos, [c.id]: e.target.value })}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-300">
            Soma das metas: <b>{formatarReais(totalMetas)}</b>
          </p>
          <div className="flex gap-2">
            <button className={`${BOTAO_PRIMARIO} flex-1`} disabled={salvando} onClick={salvar}>
              {salvando ? 'Salvando...' : 'Salvar metas'}
            </button>
            <button className={BOTAO_SECUNDARIO} onClick={onFechar}>
              Cancelar
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
