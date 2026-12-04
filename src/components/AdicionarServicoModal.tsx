"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Wrench, X } from "lucide-react";
import { Aparelho } from "@/lib/db/types";
import { getAparelhoCodigo, parseMonetaryValue } from "@/lib/utils";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/hooks/useAuth";
import { estaNoEstoque } from "@/lib/estoque/ciclo";
import type { PatchCiclo } from "@/lib/estoque/ciclo";
import { aplicarMudancaEstoque } from "@/lib/estoque/movimentacoes";
import {
  anotarServico,
  aplicarServico,
  custoEfetivo,
  listarServicos,
  precoAtacadoDe,
  temCustoRegistrado,
} from "@/lib/estoque/precificacao";
import { ModalPortal } from "@/components/ModalPortal";
import { Button } from "@/components/ui/button";

interface AdicionarServicoModalProps {
  isOpen: boolean;
  onClose: () => void;
  aparelho: Aparelho | null;
  onSuccess: () => Promise<void> | void;
}

function brl(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function dataBr(dia: string): string {
  const [a, m, d] = dia.slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : dia;
}

const CAMPO = "w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:border-cyan-500 outline-none";
const ROTULO = "text-xs font-semibold text-slate-300 block mb-1";

/** Serviço feito num aparelho do estoque (tela, bateria, tampa...). Soma no custo quando há custo registrado. */
export function AdicionarServicoModal({ isOpen, onClose, aparelho, onSuccess }: AdicionarServicoModalProps) {
  const { usuario } = useAuth();
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(() => new Date().toISOString().split("T")[0]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDescricao("");
      setValor("");
      setData(new Date().toISOString().split("T")[0]);
    }
  }, [isOpen]);

  if (!isOpen || !aparelho) return null;

  const valorNum = parseMonetaryValue(valor);
  const comCusto = temCustoRegistrado(aparelho);
  const efeito = aplicarServico(aparelho, valorNum);
  const historico = listarServicos(aparelho.observacoes);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descricao.trim()) {
      toast.error("Diga qual serviço foi feito.");
      return;
    }
    if (!(valorNum > 0)) {
      toast.error("Informe o valor do serviço.");
      return;
    }

    setSalvando(true);
    try {
      const patch: Record<string, unknown> = {
        observacoes: anotarServico(aparelho.observacoes, {
          data,
          descricao: descricao.trim(),
          valor: valorNum,
          somouNoCusto: efeito.somaNoCusto,
        }),
      };
      if (efeito.somaNoCusto) {
        patch.custo = efeito.custo;
        patch.preco = efeito.preco;
        patch.precoAtacado = efeito.precoAtacado;
      }

      const resultado = await aplicarMudancaEstoque(supabase, {
        ids: [aparelho.id],
        patch: patch as PatchCiclo,
        tipo: "edicao",
        origem: "manutencao",
        lojaId: (aparelho as any).loja_id || aparelho.lojaId || usuario?.lojaId || null,
        usuarioId: usuario?.id ?? null,
        usuarioNome: usuario?.nome ?? null,
        observacao: `Serviço: ${descricao.trim()} (${brl(valorNum)})${efeito.somaNoCusto ? "" : " - não somou no custo"}`,
        // Aparelho vendido ou baixado não recebe serviço.
        filtroElegivel: (estado) => estado.status === "manutencao" || estaNoEstoque(estado),
      });

      if (resultado.afetados === 0) {
        toast.error(`${aparelho.modelo} não está mais no estoque. Nada foi alterado.`);
      } else if (efeito.somaNoCusto) {
        toast.success(`Serviço registrado. Custo de ${aparelho.modelo} agora é ${brl(efeito.custo)}.`);
      } else {
        toast.success("Serviço anotado no histórico do aparelho. O custo não mudou.");
      }
      await onSuccess();
      onClose();
    } catch (err: any) {
      console.error("Erro ao registrar serviço:", err);
      toast.error(`Não foi possível registrar o serviço: ${err?.message || "falha desconhecida"}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-4 sm:p-6 shadow-2xl space-y-4 text-white max-h-[92dvh] overflow-y-auto my-auto">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
                <Wrench className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base sm:text-lg">Adicionar serviço ao aparelho</h3>
                <p className="text-xs text-slate-400">Troca de tela, bateria, tampa, limpeza...</p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={salvando} className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sm">
                {aparelho.marca} {aparelho.modelo} {aparelho.capacidade || ""} {aparelho.cor || ""}
              </span>
              <span className="font-mono text-cyan-400 font-bold bg-cyan-950/60 border border-cyan-500/30 px-2 py-0.5 rounded-lg shrink-0">
                ID: {getAparelhoCodigo(aparelho)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/60 tabular-nums">
              <div>
                <p className="text-slate-500">Custo{comCusto ? "" : " (= atacado)"}</p>
                <p className="font-bold text-slate-200">{brl(custoEfetivo(aparelho))}</p>
              </div>
              <div>
                <p className="text-slate-500">Atacado</p>
                <p className="font-bold text-slate-200">{brl(precoAtacadoDe(aparelho))}</p>
              </div>
              <div>
                <p className="text-slate-500">Venda</p>
                <p className="font-bold text-slate-200">{brl(Number(aparelho.preco) || 0)}</p>
              </div>
            </div>
          </div>

          <form onSubmit={confirmar} className="space-y-3">
            <div>
              <label className={ROTULO}>Serviço feito *</label>
              <input type="text" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: troca de tela" className={CAMPO} autoFocus />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO}>Valor do serviço (R$) *</label>
                <input type="text" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" className={CAMPO} />
              </div>
              <div>
                <label className={ROTULO}>Data</label>
                <input type="date" value={data} onChange={(e) => setData(e.target.value)} className={CAMPO} required />
              </div>
            </div>

            {comCusto ? (
              valorNum > 0 && (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-1 tabular-nums">
                  <p className="font-bold text-emerald-400">O serviço soma no custo e os preços sobem junto:</p>
                  <p className="text-slate-300">Custo: {brl(custoEfetivo(aparelho))} → <span className="font-bold text-white">{brl(efeito.custo)}</span></p>
                  <p className="text-slate-300">Atacado: {brl(precoAtacadoDe(aparelho))} → <span className="font-bold text-white">{brl(efeito.precoAtacado)}</span></p>
                  <p className="text-slate-300">Venda: {brl(Number(aparelho.preco) || 0)} → <span className="font-bold text-white">{brl(efeito.preco)}</span></p>
                </div>
              )
            ) : (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                Este aparelho não tem custo registrado: o custo dele é o próprio preço de atacado, e não pode passar disso. O serviço fica anotado no
                histórico, mas <span className="font-bold">não soma no custo</span>. Para somar, registre o custo do aparelho em Editar.
              </div>
            )}

            {historico.length > 0 && (
              <div className="text-xs space-y-1">
                <p className="font-semibold text-slate-400">Serviços já feitos</p>
                {historico.map((s, i) => (
                  <p key={i} className="flex justify-between gap-2 text-slate-300 tabular-nums">
                    <span className="truncate">
                      {dataBr(s.data)} · {s.descricao}
                      {!s.somouNoCusto && <span className="text-slate-500"> (só anotado)</span>}
                    </span>
                    <span className="shrink-0">{brl(s.valor)}</span>
                  </p>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <Button type="button" variant="outline" onClick={onClose} disabled={salvando} className="rounded-xl border-slate-700 text-slate-300">
                Cancelar
              </Button>
              <Button type="submit" disabled={salvando} className="rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold gap-1.5">
                <Plus className="w-4 h-4" /> {salvando ? "Salvando..." : "Registrar serviço"}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
}
