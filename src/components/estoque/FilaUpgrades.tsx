'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabaseClient';
import { ModalAnexosVenda } from '@/components/vendas/ModalAnexosVenda';

const campos = {
  modelo: 'Modelo', imei: 'IMEI', marca: 'Marca', capacidade: 'Capacidade', cor: 'Cor',
  saude_bateria: 'Bateria (%)', custo: 'Custo (R$)', preco: 'Venda (R$)', precoAtacado: 'Atacado (R$)',
  observacoes: 'Observações',
};
const encerramentos = { devolvido: 'Devolvido', saiu: 'Saiu no mesmo dia', excluido: 'Excluir da fila' };
type Dados = Record<string, string>;
type Registro = {
  id: string; venda_id: string; estado: string; criado_em: string; versao: number; dados: Dados;
  historico: { em: string; nome: string; acao: string; motivo?: string; dados: Dados }[];
};

async function requisicao(url: string, body?: object) {
  const { data } = await supabase.auth.getSession();
  const resposta = await fetch('/api/estoque/upgrades' + url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + data.session?.access_token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  });
  const json = await resposta.json();
  if (!resposta.ok) throw new Error(json.error || 'Não foi possível consultar a fila.');
  return json;
}

export function FilaUpgrades({ loja, atualizar }: { loja: string; atualizar: () => void }) {
  const [aberta, abrir] = useState(false);
  const [historico, alternar] = useState(false);
  const [pagina, paginar] = useState(0);
  const [lista, listar] = useState<Registro[]>([]);
  const [total, contar] = useState<number>();
  const [erro, informar] = useState('');
  const [revisao, revisar] = useState(0);
  const [ocupado, ocupar] = useState(false);
  const [anexos, mostrar] = useState('');
  const recarregar = useCallback(() => revisar(x => x + 1), []);
  useEffect(() => {
    let ativo = true;
    listar([]); contar(undefined); informar('');
    requisicao(`?loja=${loja}&historico=${Number(historico)}&pagina=${pagina}`)
      .then(r => {
        if (!ativo) return;
        if (!r.lista.length && pagina) paginar(pagina - 1);
        listar(r.lista); contar(r.total);
      })
      .catch(e => { if (ativo) informar(e.message); });
    return () => { ativo = false; };
  }, [loja, historico, pagina, revisao, aberta]);

  async function decidir(item: Registro, acao: string, form: HTMLFormElement) {
    if (ocupado) return;
    const dados = Object.fromEntries(new FormData(form));
    let motivo = '';
    if (acao in encerramentos) {
      motivo = window.prompt('Motivo do encerramento sem entrada no estoque (obrigatório)')?.trim() || '';
      if (!motivo) return;
    }
    if (acao === 'aprovado' && !window.confirm(`Conferiu o IMEI ${dados.imei}? Autorizar a entrada de ${dados.modelo} no estoque?`)) return;
    ocupar(true);
    try {
      const r = await requisicao('', { loja, id: item.id, versao: item.versao, dados, acao, motivo });
      toast.success(acao === 'aprovado' ? 'Entrada registrada no estoque.' : 'Histórico atualizado.');
      if (!r.aviso) toast.warning('Entrada salva. Falhou o aviso ao grupo de estoque.');
      recarregar();
      if (acao === 'aprovado') atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar.');
    } finally { ocupar(false); }
  }

  const botao = 'rounded-xl border border-slate-400/40 px-3 py-2 text-sm font-semibold disabled:opacity-50';
  return <section className="rounded-2xl border border-cyan-500/30 p-3 space-y-3 text-slate-800 dark:text-slate-100">
    <button type="button" aria-expanded={aberta} className="w-full text-left font-semibold" onClick={() => { abrir(!aberta); alternar(false); paginar(0); }}>
      {aberta ? '▾' : '▸'} Upgrades para conferir {!historico && total !== undefined && `(${total})`}
    </button>
    {aberta && <>
      <div className="flex flex-wrap gap-2">
        <button className={botao} onClick={() => { alternar(!historico); paginar(0); }}>{historico ? 'Ver pendentes' : 'Ver encerrados'}</button>
        <button className={botao} onClick={recarregar}>Atualizar</button>
      </div>
      <p className="text-sm">{erro || (total === undefined ? 'Carregando…' : historico ? `${total} encerrados` : `${total} pendentes, fora do estoque disponível`)}</p>
      {lista.map(item => <details key={item.id + item.versao} className="rounded-xl bg-slate-500/10 p-3">
        <summary className="cursor-pointer text-sm">
          <strong>{item.dados.modelo} {item.dados.capacidade} · {item.estado}</strong> · IMEI {item.dados.imei || 'a conferir'}
          <span className="block opacity-80">Venda #{item.venda_id.slice(-6).toUpperCase()} · {new Date(item.criado_em).toLocaleString('pt-BR')}</span>
        </summary>
        <button className={botao + ' my-2'} onClick={() => mostrar(item.venda_id)}>Fotos e anexos da venda</button>
        {!historico && <form onSubmit={e => e.preventDefault()}>
          <fieldset disabled={ocupado} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(campos).map(([campo, label]) => <label key={campo} className="text-xs">{label}
              <input className="input-glass mt-1 w-full" name={campo} defaultValue={item.dados[campo] ?? (campo === 'precoAtacado' ? item.dados.preco_atacado : '')}
                inputMode={campo === 'imei' ? 'numeric' : 'text'} />
            </label>)}
            <label className="text-xs">Condição
              <select className="input-glass mt-1 w-full" name="condicao" defaultValue={item.dados.condicao === 'lacrado' ? 'novo' : item.dados.condicao}>
                <option value="seminovo">Seminovo</option><option value="novo">Novo lacrado</option>
              </select>
            </label>
            <div className="col-span-full flex flex-wrap gap-2">
              {Object.entries({editar:'Salvar correções', aprovado:'Autorizar entrada', ...encerramentos}).map(([acao, texto]) =>
                <button key={acao} type="button" className={botao + (acao === 'aprovado' ? ' bg-emerald-700 text-white' : '')}
                  onClick={e => decidir(item, acao, e.currentTarget.form!)}>{texto}</button>)}
            </div>
          </fieldset>
        </form>}
        <h4 className="font-semibold mt-3 text-sm">Histórico</h4>
        {item.historico.map((h,i) => <details key={i} className="text-xs py-1 break-words">
          <summary className="cursor-pointer">{new Date(h.em).toLocaleString('pt-BR')} · {h.nome || 'Sistema'} · {h.acao} {h.motivo}</summary>
          {Object.entries({...campos, condicao:'Condição'}).map(([k,label]) => <p key={k}>{label} · {h.dados[k] ?? '—'}</p>)}
        </details>)}
      </details>)}
      <div className="flex gap-2">
        {pagina > 0 && <button className={botao} onClick={() => paginar(pagina-1)}>Anterior</button>}
        {(total || 0) > (pagina+1)*20 && <button className={botao} onClick={() => paginar(pagina+1)}>Próxima</button>}
      </div>
    </>}
    {anexos && <ModalAnexosVenda vendaId={anexos} onClose={() => mostrar('')} />}
  </section>;
}
