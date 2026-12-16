'use client';
import {useEffect, useState} from 'react';
import {supabase} from '@/lib/supabaseClient';
import {toast} from 'sonner';

type Opcoes = {
  lojas: {id:string;nome:string}[];
  alvo:string; bots:string[]; instancia?:string; master:boolean;
  vinculos:{finalidade:string;nome:string;instancia:string;jid:string}[];
  opcoes:{jid:string;nome:string}[];
};
const canais = {vendas:'Vendas e anexos',estoque:'Estoque e upgrades',entradas:'Entradas',atacado:'Atacado'};
async function consultar(params:URLSearchParams, method='GET') {
  const {data} = await supabase.auth.getSession();
  const r = await fetch('/api/whatsapp/grupos?' + params, {method, cache:'no-store',
    headers:{Authorization:'Bearer ' + data.session?.access_token}});
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || 'Falha ao carregar grupos.');
  return json;
}

export function GruposLoja() {
  const [aberto, abrir] = useState(false);
  const [loja, selecionar] = useState('');
  const [bot, conectar] = useState('');
  const [dados, mostrar] = useState<Opcoes>();
  const [erro, informar] = useState('');
  const [versao, atualizar] = useState(0);
  useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    mostrar(undefined); informar('');
    consultar(new URLSearchParams({loja,bot})).then(r => {if (ativo) mostrar(r);})
      .catch(e => {if (ativo) informar(e.message);});
    return () => {ativo=false;};
  },[loja,bot,versao,aberto]);
  async function salvar(canal:string,jid:string,remover=false) {
    if (!dados || !jid) return;
    const nome = dados.lojas.find(l=>l.id===dados.alvo)?.nome;
    const grupo = dados.opcoes.find(g=>g.jid===jid)?.nome || jid;
    if (!confirm(`${remover?'Desvincular':'Vincular'} o grupo “${grupo}” de ${nome} para ${canal}?`)) return;
    try {
      await consultar(new URLSearchParams({loja:dados.alvo,bot:dados.instancia || '',canal,jid}),remover?'DELETE':'POST');
      toast.success('Configuração atualizada.');
      atualizar(v=>v+1);
    } catch(e) {toast.error((e as Error).message);}
  }
  const campo='w-full min-w-0 bg-slate-900 text-white border border-slate-600 rounded-xl p-2';
  return <details className="mt-4 rounded-2xl border border-slate-500/40 p-4 text-sm" onToggle={e=>abrir(e.currentTarget.open)}>
    <summary className="font-bold cursor-pointer">Grupos do WhatsApp por loja</summary>
    <p>O responsável cadastrado pode enviar no próprio grupo <code>!config entradas</code>, <code>!config vendas</code>, <code>!config estoque</code> ou <code>!config atacado</code>. Para desvincular, use <code>!config off</code>.</p>
    <p className="my-3">Grupos sem vínculo não recebem avisos. Entradas usam o grupo de estoque da mesma loja quando não há grupo específico.</p>
    {erro || (!dados ? 'Carregando…' : <div className="grid gap-3">
      <label>Loja<select className={campo} value={dados.alvo} onChange={e=>{selecionar(e.target.value);conectar('');}}>
        {dados.lojas.map(l=><option key={l.id} value={l.id}>{l.nome}</option>)}
      </select></label>
      {dados.bots.length ? <label>Instância conectada<select className={campo} value={dados.instancia} onChange={e=>conectar(e.target.value)}>
        {dados.bots.map(b=><option key={b}>{b}</option>)}
      </select></label> : <p>Conecte o WhatsApp próprio ou solicite o vínculo do bot compartilhado ao administrador da plataforma.</p>}
      {Object.entries(canais).map(([id,titulo])=>{
        const v=dados.vinculos.find(v=>v.finalidade===id);
        return <div key={id} className="min-w-0"><strong>{titulo}</strong>
          {v ? <p>{v.nome} · {v.instancia} {(dados.master || v.instancia==='loja-'+dados.alvo) &&
            <button type="button" className="underline ml-2" onClick={()=>salvar(id,v.jid,true)}>Desvincular</button>}</p>
          : <select aria-label={titulo} className={campo} value="" onChange={e=>salvar(id,e.target.value)}>
            <option value="">Sem vínculo</option>
            {dados.opcoes.map(g=><option key={g.jid} value={g.jid}>{g.nome} · {g.jid.split('@')[0].slice(-6)}</option>)}
          </select>}
        </div>;
      })}
    </div>)}
  </details>;
}
