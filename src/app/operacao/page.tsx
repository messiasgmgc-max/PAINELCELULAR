'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { conciliar, dataLocal, lerExtrato, type Pagamento } from '@/lib/operacao';

type Estoque = { loja: string; lojaId: string; modelo: string; disponiveis: number; parados: number; vendas: number };
type Sugestao = { modelo: string; de: string; para: string; quantidade: number };
type Aparelho = { id: string; modelo: string; capacidade: string; cor: string; imei: string; condicao: string; status: string; dataCadastro: string };
type Historico = {
  aparelhos: Aparelho[]; limitado?: boolean; aparelho?: Aparelho;
  movimentos?: { id: string; tipo: string; origem: string; created_at: string; observacao?: string }[];
  ordens?: { id: string; numeroOS: string; status: string; dataEntrada: string }[];
  upgrades?: { id: string; venda_id: string; estado: string; criado_em: string }[];
  vendas?: { id: string; data: string; status: string; anexos: number }[];
};
type Aba = 'pix-cartao' | 'estoque' | 'imei';
const abas: Record<Aba, string> = { 'pix-cartao': 'Conciliação', estoque: 'Giro de estoque', imei: 'Histórico por IMEI' };
const dinheiro = (valor: number) => (valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesAtual = () => dataLocal(new Date().toISOString()).slice(0, 7);

async function consultar<T>(params: Record<string, string>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const resposta = await fetch('/api/operacao?' + new URLSearchParams(params), {
    cache: 'no-store',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  const json = await resposta.json();
  if (!resposta.ok) throw new Error(json.erro || json.error || 'Falha na consulta.');
  return json;
}

export default function OperacaoPage() {
  const [aba, setAba] = useState<Aba>('pix-cartao');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [mes, setMes] = useState(mesAtual);
  const [arquivo, setArquivo] = useState<File>();
  const [resultado, setResultado] = useState<ReturnType<typeof conciliar>>();
  const [rede, setRede] = useState(false);
  const [estoque, setEstoque] = useState<{ linhas: Estoque[]; sugestoes: Sugestao[] }>();
  const [imei, setImei] = useState('');
  const [imeiPesquisado, setImeiPesquisado] = useState('');
  const [historico, setHistorico] = useState<Historico>();

  useEffect(() => {
    const inicial = new URLSearchParams(window.location.search).get('aba');
    if (inicial === 'estoque' || inicial === 'imei') setAba(inicial);
  }, []);

  async function executar(acao: () => Promise<void>) {
    setCarregando(true);
    setErro('');
    try { await acao(); }
    catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível consultar.'); }
    finally { setCarregando(false); }
  }
  function reconciliar(e: FormEvent) {
    e.preventDefault();
    void executar(async () => {
      setResultado(undefined);
      if (!arquivo || arquivo.size > 2_000_000) throw new Error('Selecione um CSV de até 2 MB.');
      const extrato = lerExtrato(await arquivo.text());
      if (!extrato.length || extrato.some(l => !l.data.startsWith(mes + '-'))) throw new Error('O extrato deve conter transações do mês escolhido. Use a data da transação.');
      const { pagamentos } = await consultar<{ pagamentos: Pagamento[] }>({ area: aba, mes });
      setResultado(conciliar(pagamentos, extrato));
    });
  }
  function buscarImei(aparelho?: string) {
    void executar(async () => {
      const codigo = aparelho ? imeiPesquisado : imei.trim();
      setHistorico(undefined);
      setImeiPesquisado(codigo);
      setHistorico(await consultar<Historico>({ area: 'imei', imei: codigo, aparelho: aparelho || '' }));
    });
  }

  return <main className="mx-auto min-h-screen max-w-6xl space-y-6 p-5 sm:p-10">
    <Link href="/" className="text-sm text-blue-400 hover:underline">Voltar ao painel</Link>
    <h1 className="text-3xl font-bold">Operação da loja</h1>
    <nav className="flex flex-wrap gap-2" aria-label="Ferramentas da operação">
      {(Object.keys(abas) as Aba[]).map(chave => <button key={chave} type="button" disabled={carregando}
        aria-pressed={aba === chave} onClick={() => { setAba(chave); setErro(''); }}
        className={'rounded-lg border px-4 py-2 text-sm ' + (aba === chave ? 'bg-blue-700 text-white' : '')}>{abas[chave]}</button>)}
    </nav>
    {erro && <p role="alert" className="rounded-lg border border-red-500 p-3">{erro}</p>}
    {carregando && <p role="status">Consultando…</p>}

    {aba === 'pix-cartao' && <section className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-bold">Conciliação de Pix e cartão</h2>
      <p className="text-sm">Compare o extrato com os pagamentos do painel por data da transação, forma e valor bruto. O extrato é processado no navegador. Resultados ambíguos ficam para revisão.</p>
      <a className="text-blue-400 underline" download="modelo-extrato.csv"
        href={'data:text/csv;charset=utf-8,' + encodeURIComponent('data;forma;bruto;taxa;liquido\n' + mes + '-01;pix;100,00;0,00;100,00\n' + mes + '-01;cartao;150,00;4,50;145,50\n')}>Baixar modelo CSV</a>
      <form onSubmit={reconciliar} className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1 text-sm">Mês<input className="rounded border bg-background p-2" type="month" required value={mes} onChange={e => setMes(e.target.value)} /></label>
        <label className="grid gap-1 text-sm">Extrato CSV<input type="file" required accept=".csv,text/csv" onChange={e => setArquivo(e.target.files?.[0])} /></label>
        <button disabled={carregando} className="rounded-lg bg-blue-700 px-4 py-2 text-white">Conferir extrato</button>
      </form>
      {resultado && <>
        <p className="text-sm font-semibold">{resultado.linhas.filter(l => l.venda).length} correspondências únicas · {resultado.linhas.filter(l => l.diferencaTaxa).length} taxas divergentes · {resultado.semExtrato.length} pagamentos do painel sem correspondência única</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm [&_td]:p-2 [&_th]:p-2">
          <thead><tr><th>Data</th><th>Forma</th><th>Bruto</th><th>Taxa</th><th>Líquido</th><th>Resultado</th></tr></thead>
          <tbody>{resultado.linhas.map(l => <tr key={l.linha} className="border-t"><td>{l.data}</td><td>{l.forma}</td><td>{dinheiro(l.bruto)}</td><td>{dinheiro(l.taxa)}</td><td>{dinheiro(l.liquido)}</td><td>{l.status}{Boolean(l.diferencaTaxa) && ' (' + dinheiro(l.diferencaTaxa!) + ')'}{l.venda && ' · #' + l.venda.split(':')[0].slice(-6).toUpperCase()}</td></tr>)}</tbody>
        </table></div>
        {!!resultado.semExtrato.length && <details><summary>Ver pagamentos do painel para revisão</summary>
          <ul className="space-y-1 text-sm">{resultado.semExtrato.map(p => <li key={p.id}>#{p.id.split(':')[0].slice(-6).toUpperCase()} · {p.data} · {p.forma} · {dinheiro(p.bruto)}</li>)}</ul>
        </details>}
      </>}
    </section>}

    {aba === 'estoque' && <section className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-bold">Giro de estoque</h2>
      <p className="text-sm">Compare vendas dos últimos 30 dias e aparelhos cadastrados há mais de 30 dias que continuam disponíveis.</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rede} onChange={e => setRede(e.target.checked)} /> Comparar lojas (administrador da plataforma)</label>
      <button disabled={carregando} className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={() => executar(async () => {
        setEstoque(undefined);
        setEstoque(await consultar({ area: 'estoque', rede: rede ? '1' : '0' }));
      })}>Consultar giro</button>
      {estoque && <>
        {!!estoque.sugestoes.length && <div className="rounded-lg border p-3"><h3 className="font-bold">Sugestões de transferência</h3>
          <ul>{estoque.sugestoes.map(s => <li key={[s.modelo, s.de, s.para].join(':')}>{s.quantidade} × {s.modelo} · {s.de} → {s.para}</li>)}</ul></div>}
        {!estoque.linhas.length ? <p>Sem dados no período.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm [&_td]:p-2 [&_th]:p-2">
          <thead><tr><th>Loja</th><th>Aparelho</th><th>Disponíveis</th><th>Parados</th><th>Vendas em 30 dias</th></tr></thead>
          <tbody>{estoque.linhas.map(l => <tr key={l.lojaId + l.modelo} className="border-t"><td>{l.loja}</td><td>{l.modelo}</td><td>{l.disponiveis}</td><td>{l.parados}</td><td>{l.vendas}</td></tr>)}</tbody>
        </table></div>}
      </>}
    </section>}

    {aba === 'imei' && <section className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-bold">Histórico por IMEI</h2>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); buscarImei(); }}>
        <input aria-label="IMEI ou quatro dígitos finais" className="rounded border bg-background p-2" inputMode="numeric" maxLength={15} value={imei} onChange={e => setImei(e.target.value.replace(/\D/g, ''))} />
        <button disabled={carregando} className="rounded-lg bg-blue-700 px-4 py-2 text-white">Buscar aparelho</button>
      </form>
      {historico?.limitado && <p>Mais de 50 resultados. Busque pelo IMEI completo para restringir.</p>}
      {historico && !historico.aparelhos.length && <p>Nenhum aparelho encontrado nesta loja.</p>}
      {historico && !historico.aparelho && historico.aparelhos.map(a => <button key={a.id} disabled={carregando} onClick={() => buscarImei(a.id)} className="block rounded border px-3 py-2">
        {a.modelo} {a.capacidade} {a.cor} · {a.imei} · {a.status} · {dataLocal(a.dataCadastro)}
      </button>)}
      {historico?.aparelho && <>
        <h3 className="font-bold">{historico.aparelho.modelo} {historico.aparelho.capacidade} {historico.aparelho.cor} · {historico.aparelho.condicao} · {historico.aparelho.status}</h3>
        <h4 className="font-semibold">Movimentações</h4>
        <ul className="space-y-1 text-sm">{historico.movimentos?.map(m => <li key={m.id}>{dataLocal(m.created_at)} · {m.tipo} · {m.origem}{m.observacao && ' · ' + m.observacao}</li>)}</ul>
        <h4 className="font-semibold">Vendas e anexos</h4>
        <ul className="space-y-1 text-sm">{historico.vendas?.map(v => <li key={v.id}><Link className="text-blue-400 underline" href={'/recibo/' + v.id}>#{v.id.slice(-6).toUpperCase()}</Link> · {dataLocal(v.data)} · {v.status} · {v.anexos} anexo(s)</li>)}</ul>
        {!!historico.upgrades?.length && <><h4 className="font-semibold">Trocas e upgrades</h4>
          <ul className="space-y-1 text-sm">{historico.upgrades.map(u => <li key={u.id}>{dataLocal(u.criado_em)} · {u.estado} · venda #{u.venda_id.slice(-6).toUpperCase()}</li>)}</ul></>}
        <h4 className="font-semibold">Assistência</h4>
        <ul className="space-y-1 text-sm">{historico.ordens?.map(o => <li key={o.id}>OS {o.numeroOS} · {dataLocal(o.dataEntrada)} · {o.status}</li>)}</ul>
      </>}
    </section>}
  </main>;
}
