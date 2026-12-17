'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';

type Atendimento = {
  ativo: boolean;
  consultasEstoque: boolean;
  historico?: { id: string; fluxo: string; resultado: string; criado_em: string }[];
  integrado: boolean;
  conversas: { id: string; venda_id: string; final_telefone: string; pausa: boolean }[];
};

async function api(body?: { ativo: boolean } | { consultasEstoque: boolean } | { id: string; pausa: boolean }) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const r = await fetch('/api/whatsapp/atendimento', {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || 'Falha ao consultar atendimento.');
  return json;
}

export function AtendimentoWhatsapp() {
  const [estado, setEstado] = useState<Atendimento>();
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async (alteracao?: Parameters<typeof api>[0]) => {
    setOcupado(true);
    setErro('');
    try {
      if (alteracao) await api(alteracao);
      setEstado(await api());
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao consultar atendimento.');
    } finally { setOcupado(false); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  return <section className="space-y-3 rounded-xl border p-4">
    <h3 className="font-bold">Atendimento no WhatsApp</h3>
    <p className="text-sm text-muted-foreground">Responde dúvidas sobre o link de preenchimento da notinha nas 48 horas após o envio. Pause uma conversa para alguém da equipe assumir.</p>
    {erro && <p role="alert" className="text-sm text-red-400">{erro}</p>}
    {estado && <label className="flex gap-2 text-sm">
      <input type="checkbox" checked={estado.ativo} disabled={ocupado || !estado.integrado}
        onChange={e => carregar({ ativo: e.target.checked })} />
      Respostas automáticas no pós-venda
    </label>}
    {estado && <label className="flex gap-2 text-sm">
      <input type="checkbox" checked={estado.consultasEstoque} disabled={ocupado || !estado.integrado}
        onChange={e => carregar({ consultasEstoque: e.target.checked })} />
      Consultas inteligentes no grupo de estoque
    </label>}
    {estado && !estado.integrado && <p className="text-sm">Integração com n8n indisponível.</p>}
    <button type="button" className="text-sm text-blue-400 underline" disabled={ocupado} onClick={() => carregar()}>Atualizar conversas</button>
    {estado?.conversas.map(c => <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-2 text-sm">
      <span>WhatsApp final {c.final_telefone} · venda #{c.venda_id.slice(-6).toUpperCase()} · {c.pausa ? 'Equipe assume' : estado.ativo ? 'Automático' : 'Automação desligada'}</span>
      <button type="button" className="rounded border px-3 py-1" disabled={ocupado}
        onClick={() => carregar({ id: c.id, pausa: !c.pausa })}>{c.pausa ? 'Retomar automação' : 'Assumir conversa'}</button>
    </div>)}
    {estado && <details className="border-t pt-3 text-sm">
      <summary>Histórico das ações do n8n</summary>
      {!estado.historico?.length ? <p className="mt-2">Nenhuma ação registrada.</p> : <ul className="mt-2 space-y-1">
        {estado.historico.map(h => <li key={h.id}>{new Date(h.criado_em).toLocaleString('pt-BR')} · {h.fluxo === 'estoque' ? 'Estoque' : 'Pós-venda'} · {{
          enviado: 'Resposta enviada', silenciado: 'Sem resposta', humano: 'Passou para a equipe',
          falha_n8n: 'Falha no processamento', falha_envio: 'Falha no envio', sem_envio: 'Envio interrompido',
        }[h.resultado] || h.resultado}</li>)}
      </ul>}
    </details>}
  </section>;
}
