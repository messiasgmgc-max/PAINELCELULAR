'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Plus, Search, Trash2, UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useClientes } from '@/hooks/useClientes';
import type { Aparelho } from '@/lib/db/types';
import { cn, getAparelhoCodigo } from '@/lib/utils';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import { formatarReais } from '@/lib/dashboard/resumo';
import { lerValorDigitado } from '@/lib/financeiro/regras';
import { METODO_TROCA, ehTroca } from '@/lib/pdv/pagamentos';
import { registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { ROTULO_ORIGEM_VENDA, itemDoEstoque, unidadesDisponiveis, type OrigemVenda } from '@/lib/vendas/vendaSimples';
import { extrairAtivacaoDosAnexos, somenteDigitos, validarCpf, validarEmail } from '@/lib/recibo/ativacaoGarantia';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { devolverUnidadesDaVenda } from '@/lib/vendas/devolverDaVenda';
import { registrarLog } from '@/lib/logger';
import {
  formDaVenda,
  planejarEdicao,
  totalDaEdicao,
  totalDoItemEditado,
  validarEdicao,
  valorDaTroca,
  vendaNoCrediario,
  type FormEdicaoVenda,
  type ItemEdicao,
  type PagamentoEdicao,
} from '@/lib/vendas/edicaoVenda';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, CAMPO, Modal, ROTULO_CAMPO } from '@/components/contador/comum';

const FORMAS: Array<{ id: string; rotulo: string }> = [
  { id: 'pix', rotulo: 'PIX' },
  { id: 'dinheiro', rotulo: 'Dinheiro' },
  { id: 'cartao_credito', rotulo: 'Cartão de crédito' },
  { id: 'cartao_debito', rotulo: 'Cartão de débito' },
  { id: 'boleto', rotulo: 'Boleto' },
  { id: METODO_TROCA, rotulo: 'Troca (aparelho que entrou)' },
];

const TITULO = 'text-xs font-bold uppercase tracking-wide text-cyan-400 pt-1';
const BOTAO_MODAL = 'inline-flex items-center justify-center gap-2 h-10 px-3 rounded-xl text-xs sm:text-sm font-semibold border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer whitespace-nowrap disabled:opacity-50';
let contador = 0;
const novoId = () => `ed-${Date.now()}-${++contador}`;
const comoTexto = (valor: number) => (valor ? String(valor).replace('.', ',') : '');

interface AparelhoDaTroca {
  id: string | null;
  modelo: string;
  capacidade: string;
  cor: string;
  imei: string;
  bateria: string;
  /** Só para troca nova: cadastrar o aparelho no estoque. */
  entrarNoEstoque: boolean;
}

const TROCA_VAZIA: AparelhoDaTroca = { id: null, modelo: '', capacidade: '', cor: '', imei: '', bateria: '', entrarNoEstoque: true };

/**
 * Edição completa de uma venda: dia e hora, vendedor, cliente, itens, valores, formas de
 * pagamento e a troca. O que sai da venda volta ao estoque; o que entra é baixado.
 */
export function EditarVenda({ vendaId, gestor, editarNotinha = false, onFechar, onSalva }: { vendaId: string; gestor: boolean; editarNotinha?: boolean; onFechar: () => void; onSalva?: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const { aparelhos, fetchAparelhos } = useAparelhos();
  const { clientes } = useClientes();
  const [original, setOriginal] = useState<Record<string, unknown> | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [form, setForm] = useState<FormEdicaoVenda | null>(null);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [vendedores, setVendedores] = useState<string[]>([]);
  const [busca, setBusca] = useState('');
  const [buscaCliente, setBuscaCliente] = useState('');
  const [trocandoCliente, setTrocandoCliente] = useState(false);
  const [avulso, setAvulso] = useState<{ descricao: string; valor: string } | null>(null);
  const [troca, setTroca] = useState<AparelhoDaTroca>(TROCA_VAZIA);
  const [trocaOriginal, setTrocaOriginal] = useState<AparelhoDaTroca>(TROCA_VAZIA);
  const [salvando, setSalvando] = useState(false);
  const [contatoEditado, setContatoEditado] = useState<{ clienteId: string; cpf: string; telefone: string; email: string } | null>(null);
  const [confirmouNovaAssinatura, setConfirmouNovaAssinatura] = useState(false);

  const numero = vendaId.replace(/-/g, '').slice(-6).toUpperCase();

  useEffect(() => {
    if (!lojaId) return;
    let vivo = true;
    (async () => {
      const { data, error } = await supabase.from('vendas').select('*').eq('id', vendaId).eq('loja_id', lojaId).maybeSingle();
      if (!vivo) return;
      if (error || !data) return setErroCarga('Não foi possível abrir a venda.');
      if (vendaCancelada(data)) return setErroCarga('Essa venda está cancelada e não pode ser editada.');
      setOriginal(data);
      setForm(formDaVenda(data));

      // Quem já aparece como vendedor nas vendas da loja, para escolher sem digitar.
      const { data: recentes } = await supabase.from('vendas').select('vendedor').eq('loja_id', lojaId).order('dataPagamento', { ascending: false }).limit(300);
      if (vivo) setVendedores([...new Set(((recentes || []) as Array<{ vendedor?: string | null }>).map((v) => String(v.vendedor || '').trim()).filter(Boolean))].sort());

      // Aparelho que entrou na troca: a entrada dele no estoque cita o número da venda.
      const { data: entrada } = await supabase
        .from('movimentacoes_estoque')
        .select('aparelho_id')
        .eq('loja_id', lojaId)
        .eq('tipo', 'entrada')
        .eq('observacao', `Recebido como troca na venda #${numero}`)
        .limit(1);
      const aparelhoId = (entrada as Array<{ aparelho_id: string | null }> | null)?.[0]?.aparelho_id;
      if (aparelhoId) {
        const { data: ap } = await supabase.from('aparelhos').select('id, modelo, capacidade, cor, imei, saude_bateria').eq('id', aparelhoId).maybeSingle();
        if (ap && vivo) {
          const achado: AparelhoDaTroca = {
            id: ap.id,
            modelo: String(ap.modelo || ''),
            capacidade: String(ap.capacidade || ''),
            cor: String(ap.cor || ''),
            imei: String(ap.imei || ''),
            bateria: String(ap.saude_bateria || '').replace(/\D/g, ''),
            entrarNoEstoque: true,
          };
          setTroca(achado);
          setTrocaOriginal(achado);
        }
      }
    })();
    return () => {
      vivo = false;
    };
  }, [lojaId, vendaId, numero, editarNotinha]);

  const crediario = original ? vendaNoCrediario(original) : false;
  const total = form ? totalDaEdicao(form) : 0;
  const pago = form ? Math.round(form.pagamentos.reduce((t, p) => t + (Number(p.valor) || 0), 0) * 100) / 100 : 0;
  const temTroca = form ? form.pagamentos.some(ehTroca) : false;
  const plano = useMemo(() => (original && form && lojaId ? planejarEdicao(original, form, lojaId) : null), [original, form, lojaId]);
  const clienteLigado = editarNotinha ? clientes.find(c => c.id === form?.clienteId) : undefined;
  const contatoAtual = clienteLigado ? {
    cpf: clienteLigado.cpf || '',
    telefone: clienteLigado.telefone || '',
    email: clienteLigado.email === 'sem@email.com' ? '' : clienteLigado.email || '',
  } : null;
  const contato = clienteLigado && contatoEditado?.clienteId === clienteLigado.id ? contatoEditado : contatoAtual;
  const contatoNovo = contato && contatoAtual &&
    (contato.cpf !== contatoAtual.cpf || contato.telefone !== contatoAtual.telefone || contato.email !== contatoAtual.email)
    ? { cpf: contato.cpf.trim(), telefone: contato.telefone.trim(), email: contato.email.trim() }
    : null;
  const reabreAssinatura = Boolean(editarNotinha && extrairAtivacaoDosAnexos(original?.anexos));
  const trocaMudou = JSON.stringify(troca) !== JSON.stringify(trocaOriginal);

  const naVenda = useMemo(() => new Set((form?.itens || []).map((i) => i.aparelhoId).filter(Boolean)), [form]);
  const achados = useMemo(() => {
    if (busca.trim().length < 2) return [];
    const livres = aparelhos.filter((a) => estaNoEstoque(a as unknown as EstadoCicloAparelho) && !naVenda.has(a.id));
    return filtrarESortearAparelhos(livres, busca).slice(0, 6);
  }, [aparelhos, busca, naVenda]);

  const clientesAchados = useMemo(() => {
    const termo = buscaCliente.trim().toLowerCase();
    if (termo.length < 2) return [];
    const digitos = termo.replace(/\D/g, '');
    return clientes
      .filter((c) => String(c.nome || '').toLowerCase().includes(termo) || (digitos.length >= 3 && String(c.telefone || '').replace(/\D/g, '').includes(digitos)))
      .slice(0, 6);
  }, [clientes, buscaCliente]);

  if (erroCarga || !form || !original) {
    return (
      <Modal titulo={`Editar venda #${numero}`} onClose={onFechar}>
        <p className={cn('text-sm text-center py-6', erroCarga ? 'text-amber-400' : 'text-slate-400')}>{erroCarga || 'Abrindo a venda...'}</p>
      </Modal>
    );
  }

  const mudar = (parcial: Partial<FormEdicaoVenda>) => setForm({ ...form, ...parcial });
  const mudarItem = (id: string, parcial: Partial<ItemEdicao>) => mudar({ itens: form.itens.map((i) => (i.id === id ? { ...i, ...parcial } : i)) });
  const mudarPagamento = (id: string, parcial: Partial<PagamentoEdicao>) => mudar({ pagamentos: form.pagamentos.map((p) => (p.id === id ? { ...p, ...parcial } : p)) });

  /** Campo de dinheiro: guarda o que foi digitado e devolve o número para o formulário. */
  const dinheiro = (chave: string, valor: number, aoMudar: (n: number) => void) => ({
    inputMode: 'decimal' as const,
    value: textos[chave] ?? comoTexto(valor),
    onChange: (e: { target: { value: string } }) => {
      setTextos({ ...textos, [chave]: e.target.value });
      aoMudar(lerValorDigitado(e.target.value) || 0);
    },
  });

  const incluirDoEstoque = (a: Aparelho) => {
    const base = itemDoEstoque(a, novoId());
    mudar({
      itens: [
        ...form.itens,
        { id: base.id, aparelhoId: a.id, descricao: base.descricao, imei: String(base.imei || ''), quantidade: 1, valorExibir: Number(base.valorExibir) || 0, valorInterno: Number(base.valorInterno) || 0, categoria: base.categoria },
      ],
    });
    setBusca('');
  };

  const incluirAvulso = () => {
    if (!avulso) return;
    if (!avulso.descricao.trim()) return void toast.error('Diga o que é o item.');
    mudar({ itens: [...form.itens, { id: novoId(), descricao: avulso.descricao.trim(), imei: '', quantidade: 1, valorExibir: lerValorDigitado(avulso.valor) || 0, valorInterno: 0, categoria: 'outro' }] });
    setAvulso(null);
  };

  /** Até quantas unidades cabem: as que já estavam nesta venda mais as que restam no estoque. */
  const maximoDe = (item: ItemEdicao): number | undefined => {
    if (!item.aparelhoId) return undefined;
    const a = aparelhos.find((x) => x.id === item.aparelhoId);
    const jaNaVenda = (Array.isArray(original.itens) ? (original.itens as Array<{ aparelhoId?: string; quantidade?: number }>) : [])
      .filter((i) => i.aparelhoId === item.aparelhoId)
      .reduce((t, i) => t + (Math.floor(Number(i.quantidade)) || 1), 0);
    const noEstoque = a && estaNoEstoque(a as unknown as EstadoCicloAparelho) ? unidadesDisponiveis(a) : 0;
    return Math.max(1, jaNaVenda + noEstoque);
  };

  const salvar = async () => {
    if (!plano || !lojaId) return;
    const problema = validarEdicao(form, { crediario });
    if (problema) return void toast.error(problema);
    const valorTroca = valorDaTroca(form.pagamentos);
    const trocaNova = !editarNotinha && temTroca && !troca.id && Boolean(troca.modelo.trim()) && troca.entrarNoEstoque;
    if (contatoNovo?.cpf && contatoNovo.cpf !== contatoAtual?.cpf && !validarCpf(contatoNovo.cpf) && somenteDigitos(contatoNovo.cpf).length !== 14) return void toast.error('Informe um CPF válido ou um CNPJ com 14 dígitos.');
    if (contatoNovo?.telefone && contatoNovo.telefone !== contatoAtual?.telefone && !/^(?:55)?\d{10,11}$/.test(somenteDigitos(contatoNovo.telefone))) return void toast.error('Informe o telefone com DDD.');
    if (contatoNovo?.email && contatoNovo.email !== contatoAtual?.email && !validarEmail(contatoNovo.email)) return void toast.error('Informe um e-mail válido.');
    if (plano.mudancas.length === 0 && !trocaMudou && !contatoNovo) return void toast.info('Nada foi alterado.');

    if (reabreAssinatura && !confirmouNovaAssinatura) return void toast.error('Confirme que o cliente deverá assinar novamente.');
    setSalvando(true);
    const avisos: string[] = [];
    try {
      await registrarVendaAtomica(supabase, {
        venda: plano.venda,
        aparelhoIds: plano.aparelhoIds,
        vendaId,
        edicaoNotinha: editarNotinha ? {
          revisao: String(original.revisao_notinha || 'original'),
          reabrirAssinada: confirmouNovaAssinatura,
          contato: contatoNovo,
        } : undefined,
        tradeIn: trocaNova
          ? {
              marca: /iphone|ipad|apple/i.test(troca.modelo) ? 'Apple' : null,
              modelo: troca.modelo.trim(),
              capacidade: troca.capacidade.trim() || null,
              cor: troca.cor.trim() || null,
              imei: troca.imei.trim() || null,
              saude_bateria: troca.bateria ? `${troca.bateria}%` : null,
              condicao: 'seminovo',
              custo: valorTroca,
              observacoes: `Recebido como troca de ${form.clienteNome.trim()} (incluído na edição da venda #${numero})`,
            }
          : null,
        origem: 'venda',
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: 'Venda editada',
      });

      if (plano.devolver.length > 0) {
        const r = await devolverUnidadesDaVenda(supabase, { devolver: plano.devolver, lojaId, numeroVenda: numero, usuarioId: usuario?.id, usuarioNome: usuario?.nome });
        avisos.push(...r.avisos);
      }

      // Aparelho que entrou na troca: os dados e o custo acompanham o que foi corrigido aqui.
      const valorTrocaAntes = valorDaTroca(formDaVenda(original).pagamentos);
      if (troca.id && temTroca && (trocaMudou || valorTroca !== valorTrocaAntes)) {
        try {
          await aplicarMudancaEstoque(supabase, {
            ids: [troca.id],
            patch: {
              modelo: troca.modelo.trim() || trocaOriginal.modelo,
              capacidade: troca.capacidade.trim() || null,
              cor: troca.cor.trim() || null,
              imei: troca.imei.trim() || null,
              saude_bateria: troca.bateria ? `${troca.bateria}%` : null,
              ...(valorTroca !== valorTrocaAntes ? { custo: valorTroca } : {}),
            },
            tipo: 'edicao',
            origem: 'manual',
            lojaId,
            usuarioId: usuario?.id || null,
            usuarioNome: usuario?.nome || null,
            observacao: `Troca corrigida na edição da venda #${numero}`,
          });
        } catch {
          avisos.push('A venda foi salva, mas o aparelho da troca não foi atualizado. Corrija na aba Estoque.');
        }
      }

      // A garantia criada na venda acompanha o cliente e o dia.
      try {
        await supabase.from('garantias').update({ clienteId: form.clienteId || null, clienteNome: form.clienteNome.trim() }).eq('osId', vendaId).eq('loja_id', lojaId);
      } catch {
        /* garantia é complemento: a venda já foi salva */
      }

      const mudancas = [...plano.mudancas, ...(trocaMudou ? ['Aparelho da troca corrigido'] : []), ...(contatoNovo ? ['Contato do cliente corrigido'] : [])];
      void registrarLog({
        loja_id: lojaId,
        usuario_id: usuario?.id || null,
        usuario_email: usuario?.email || null,
        usuario_nome: usuario?.nome || null,
        tipo_evento: 'venda',
        acao: 'Venda editada',
        detalhes: `Venda #${numero}: ${mudancas.join('; ')} [ref:vendas_${vendaId}]`.slice(0, 1500),
        valor_anterior: { ...original, anexos: undefined },
        valor_novo: plano.venda,
      });

      if (plano.devolver.length > 0 || plano.novos.length > 0 || trocaNova) void fetchAparelhos();
      if (avisos.length > 0) toast.warning(`Venda salva, com atenção: ${avisos.join(' ')}`, { duration: 12000 });
      else toast.success(reabreAssinatura ? `Notinha #${numero} atualizada. O mesmo link está pronto para nova assinatura.` : `Venda #${numero} atualizada.`);
      onSalva?.();
      onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar a venda.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo={`Editar venda #${numero}`} onClose={onFechar}>
      {editarNotinha && (
        <p className="rounded-xl border border-slate-700 p-3 text-sm text-slate-300">
          O cliente continua usando o mesmo link para abrir a notinha.
        </p>
      )}
      {reabreAssinatura && (
        <label className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <input className="mt-1" type="checkbox" checked={confirmouNovaAssinatura} onChange={e => setConfirmouNovaAssinatura(e.target.checked)} />
          Esta notinha já foi assinada. Ao salvar, o aceite anterior será arquivado e o cliente deverá assinar a nova versão.
        </label>
      )}
      <p className={TITULO}>Quando e quem</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={ROTULO_CAMPO}>Dia</label>
          <input type="date" aria-label="Dia da venda" className={CAMPO} value={form.data} onChange={(e) => mudar({ data: e.target.value })} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Hora</label>
          <input type="time" aria-label="Hora da venda" className={CAMPO} value={form.hora} onChange={(e) => mudar({ hora: e.target.value })} />
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Vendedor</label>
          <input className={CAMPO} aria-label="Vendedor" list="vendedores-da-loja" value={form.vendedor} onChange={(e) => mudar({ vendedor: e.target.value })} />
          <datalist id="vendedores-da-loja">
            {vendedores.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Garantia</label>
          <input className={CAMPO} aria-label="Garantia" value={form.garantia} onChange={(e) => mudar({ garantia: e.target.value })} />
        </div>
        <div className="col-span-2">
          <label className={ROTULO_CAMPO}>Origem da venda</label>
          <select
            aria-label="Origem da venda"
            className={CAMPO}
            value={form.origemVenda || ''}
            onChange={(e) => mudar({ origemVenda: (e.target.value || null) as OrigemVenda | null })}
          >
            <option value="">Não informado</option>
            <option value="organico">{ROTULO_ORIGEM_VENDA.organico}</option>
            <option value="trafego_pago">{ROTULO_ORIGEM_VENDA.trafego_pago}</option>
          </select>
        </div>
      </div>

      <p className={TITULO}>Cliente</p>
      <div className="flex gap-2">
        <input className={CAMPO} aria-label="Nome do cliente" value={form.clienteNome} onChange={(e) => mudar({ clienteNome: e.target.value })} />
        <button className={BOTAO_MODAL} onClick={() => setTrocandoCliente(!trocandoCliente)}>
          <UserRound className="w-4 h-4" /> Trocar
        </button>
      </div>
      {!form.clienteId && <p className="text-[11px] text-amber-400">Sem cadastro ligado: o recibo não tem para onde ir. Toque em Trocar e escolha o cliente.</p>}
      {trocandoCliente && (
        <div className="space-y-2">
          <input className={CAMPO} autoFocus placeholder="Buscar cliente por nome ou telefone" value={buscaCliente} onChange={(e) => setBuscaCliente(e.target.value)} />
          {clientesAchados.length > 0 && (
            <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
              {clientesAchados.map((c) => (
                <li key={c.id}>
                  <button
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 cursor-pointer"
                    onClick={() => {
                      mudar({ clienteId: c.id, clienteNome: c.nome });
                      setTrocandoCliente(false);
                      setBuscaCliente('');
                    }}
                  >
                    <span className="block text-sm font-semibold">{c.nome}</span>
                    <span className="block text-[11px] text-slate-400">{c.telefone || 'sem telefone'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {clienteLigado && contato && (
        <fieldset className="space-y-2">
          <legend className={ROTULO_CAMPO}>Contato no cadastro de {clienteLigado.nome}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {([
              ['telefone', 'WhatsApp', 'tel'],
              ['email', 'E-mail', 'email'],
              ['cpf', 'CPF / CNPJ', 'text'],
            ] as const).map(([chave, rotulo, tipo]) => (
              <label key={chave} className="block">
                <span className={ROTULO_CAMPO}>{rotulo}</span>
                <input className={CAMPO} type={tipo} value={contato[chave]}
                  onChange={e => setContatoEditado({ ...contato, clienteId: clienteLigado.id, [chave]: e.target.value })} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <p className={TITULO}>O que foi vendido</p>
      <ul className="space-y-2">
        {form.itens.map((item) => {
          const maximo = maximoDe(item);
          return (
            <li key={item.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 space-y-2">
              <div className="flex gap-2">
                <input className={CAMPO} aria-label="Descrição do item" value={item.descricao} onChange={(e) => mudarItem(item.id, { descricao: e.target.value })} />
                <button className={BOTAO_MODAL} aria-label={`Tirar ${item.descricao} da venda`} onClick={() => mudar({ itens: form.itens.filter((i) => i.id !== item.id) })}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className={cn('grid gap-2', gestor ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
                <div>
                  <label className={ROTULO_CAMPO}>IMEI</label>
                  <input className={CAMPO} aria-label="IMEI do item" value={item.imei} onChange={(e) => mudarItem(item.id, { imei: e.target.value })} />
                </div>
                <div>
                  <label className={ROTULO_CAMPO}>Qtd.</label>
                  <input
                    className={CAMPO}
                    aria-label="Quantidade"
                    inputMode="numeric"
                    value={item.quantidade}
                    onChange={(e) => {
                      const n = Math.max(1, Math.floor(Number(e.target.value.replace(/\D/g, ''))) || 1);
                      mudarItem(item.id, { quantidade: maximo ? Math.min(n, maximo) : n });
                    }}
                  />
                </div>
                <div>
                  <label className={ROTULO_CAMPO}>Valor (un.)</label>
                  <input className={CAMPO} aria-label="Valor unitário" {...dinheiro(`v-${item.id}`, item.valorExibir, (n) => mudarItem(item.id, { valorExibir: n }))} />
                </div>
                {gestor && (
                  <div>
                    <label className={ROTULO_CAMPO}>Custo (un.)</label>
                    <input className={CAMPO} aria-label="Custo unitário" {...dinheiro(`c-${item.id}`, item.valorInterno, (n) => mudarItem(item.id, { valorInterno: n }))} />
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {item.aparelhoId ? 'Do estoque' : 'Avulso'} · total {formatarReais(totalDoItemEditado(item))}
              </p>
            </li>
          );
        })}
      </ul>
      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
        <input className={cn(CAMPO, 'pl-9')} placeholder="Incluir outro do estoque: modelo, IMEI ou código" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {achados.length > 0 && (
        <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
          {achados.map((a) => (
            <li key={a.id}>
              <button className="w-full text-left px-3 py-2 hover:bg-slate-800 cursor-pointer flex items-center justify-between gap-3" onClick={() => incluirDoEstoque(a)}>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold truncate">{[a.modelo, a.capacidade, a.cor].filter(Boolean).join(' ')}</span>
                  <span className="block text-[11px] text-slate-400 truncate">{a.imei ? `IMEI ${a.imei}` : `Cód. ${getAparelhoCodigo(a)}`}</span>
                </span>
                <span className="text-sm font-bold tabular-nums">{Number(a.preco) > 0 ? formatarReais(Number(a.preco)) : 'Sem preço'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {avulso ? (
        <div className="flex gap-2">
          <input className={CAMPO} autoFocus placeholder="O que é" value={avulso.descricao} onChange={(e) => setAvulso({ ...avulso, descricao: e.target.value })} />
          <input className={cn(CAMPO, 'w-28')} inputMode="decimal" placeholder="Valor" value={avulso.valor} onChange={(e) => setAvulso({ ...avulso, valor: e.target.value })} />
          <button className={BOTAO_MODAL} onClick={incluirAvulso}>
            Incluir
          </button>
        </div>
      ) : (
        <button className={cn(BOTAO_MODAL, 'self-start')} onClick={() => setAvulso({ descricao: '', valor: '' })}>
          <Plus className="w-4 h-4" /> Item avulso
        </button>
      )}
      {plano && plano.devolver.length > 0 && (
        <p className="text-[11px] text-cyan-300">
          Ao salvar, volta ao estoque: {plano.devolver.map((d) => `${d.quantidade > 1 ? `${d.quantidade}x ` : ''}${d.descricao}`).join(', ')}.
        </p>
      )}

      <div className="flex items-end justify-between gap-3">
        <div className="w-40">
          <label className={ROTULO_CAMPO}>Desconto na venda</label>
          <input className={CAMPO} aria-label="Desconto na venda" {...dinheiro('desconto', form.desconto, (n) => mudar({ desconto: n }))} />
        </div>
        <div className="text-right">
          <p className="text-[11px] text-slate-400">Total da venda</p>
          <p className="text-xl font-bold tabular-nums">{formatarReais(total)}</p>
        </div>
      </div>

      <p className={TITULO}>Pagamento</p>
      {crediario ? (
        <p className="text-xs text-amber-300 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3">
          Venda no crediário: o que já foi pago e as parcelas são ajustados na aba Crediário. Aqui, se o total mudar, o saldo devedor acompanha.
        </p>
      ) : (
        <>
          <ul className="space-y-2">
            {form.pagamentos.map((p) => (
              <li key={p.id} className="space-y-2">
                <div className="flex gap-2">
                  <select className={CAMPO} aria-label="Forma de pagamento" value={p.metodo} onChange={(e) => mudarPagamento(p.id, { metodo: e.target.value, parcelas: e.target.value === 'cartao_credito' ? p.parcelas : 1 })}>
                    {FORMAS.some((f) => f.id === p.metodo) ? null : <option value={p.metodo}>{p.metodo}</option>}
                    {FORMAS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.rotulo}
                      </option>
                    ))}
                  </select>
                  <input className={cn(CAMPO, 'w-28')} aria-label="Valor pago nessa forma" {...dinheiro(`p-${p.id}`, p.valor, (n) => mudarPagamento(p.id, { valor: n }))} />
                  {p.metodo === 'cartao_credito' && (
                    <select className={cn(CAMPO, 'w-20')} aria-label="Parcelas" value={p.parcelas} onChange={(e) => mudarPagamento(p.id, { parcelas: Number(e.target.value) })}>
                      {Array.from({ length: 18 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n}x
                        </option>
                      ))}
                    </select>
                  )}
                  <button className={BOTAO_MODAL} aria-label="Tirar essa forma de pagamento" onClick={() => mudar({ pagamentos: form.pagamentos.filter((x) => x.id !== p.id) })}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {editarNotinha && ehTroca(p) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input className={CAMPO} aria-label="Descrição da troca na notinha" placeholder="Aparelho da troca (descrição na notinha)"
                      value={p.descricao || ''} onChange={e => mudarPagamento(p.id, { descricao: e.target.value })} />
                    <input className={CAMPO} aria-label="IMEI da troca na notinha" placeholder="IMEI da troca"
                      value={p.imei || ''} onChange={e => mudarPagamento(p.id, { imei: e.target.value })} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-3">
            <button className={BOTAO_MODAL} onClick={() => mudar({ pagamentos: [...form.pagamentos, { id: novoId(), metodo: FORMAS.find((f) => f.id !== METODO_TROCA && !form.pagamentos.some((x) => x.metodo === f.id))?.id || 'pix', valor: Math.max(0, Math.round((total - pago) * 100) / 100), parcelas: 1 }] })}>
              <Plus className="w-4 h-4" /> Outra forma
            </button>
            <p className={cn('text-xs font-semibold tabular-nums text-right', Math.abs(total - pago) < 0.01 ? 'text-emerald-400' : 'text-amber-400')}>
              {Math.abs(total - pago) < 0.01 ? 'Pagamento fecha com o total' : pago < total ? `Faltam ${formatarReais(total - pago)} (fica pendente)` : `Sobram ${formatarReais(pago - total)}`}
            </p>
          </div>
        </>
      )}

      {temTroca && !crediario && (!editarNotinha || troca.id) && (
        <>
          <p className={TITULO}>Aparelho que entrou na troca</p>
          {!troca.id && <p className="text-[11px] text-slate-400">Não achei o aparelho dessa troca no estoque. Preencha para cadastrar agora, ou desmarque se ele não entra no estoque.</p>}
          <div className="grid grid-cols-2 gap-2">
            <input className={CAMPO} placeholder="Modelo (iPhone 11)" aria-label="Modelo do aparelho da troca" value={troca.modelo} onChange={(e) => setTroca({ ...troca, modelo: e.target.value })} />
            <input className={CAMPO} placeholder="Capacidade" aria-label="Capacidade do aparelho da troca" value={troca.capacidade} onChange={(e) => setTroca({ ...troca, capacidade: e.target.value })} />
            <input className={CAMPO} placeholder="Cor" aria-label="Cor do aparelho da troca" value={troca.cor} onChange={(e) => setTroca({ ...troca, cor: e.target.value })} />
            <input className={CAMPO} placeholder="IMEI" aria-label="IMEI do aparelho da troca" value={troca.imei} onChange={(e) => setTroca({ ...troca, imei: e.target.value })} />
            <input className={CAMPO} placeholder="Bateria %" inputMode="numeric" aria-label="Bateria do aparelho da troca" value={troca.bateria} onChange={(e) => setTroca({ ...troca, bateria: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
            {!troca.id && (
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input type="checkbox" className="w-4 h-4 accent-cyan-500" checked={troca.entrarNoEstoque} onChange={(e) => setTroca({ ...troca, entrarNoEstoque: e.target.checked })} />
                Entra no estoque
              </label>
            )}
          </div>
          <p className="text-[11px] text-slate-400">O valor da troca é o da linha "Troca" em Pagamento ({formatarReais(valorDaTroca(form.pagamentos))}); ele vira o custo desse aparelho.</p>
        </>
      )}
      {!temTroca && trocaOriginal.id && (
        <p className="text-[11px] text-amber-300 flex gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Você tirou a troca do pagamento. O {trocaOriginal.modelo} que entrou continua no estoque: se ele não entrou de verdade, dê baixa na aba Estoque.
        </p>
      )}

      {plano && (plano.mudancas.length > 0 || trocaMudou) && (
        <div className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3">
          <p className="text-xs font-semibold text-slate-200 mb-1">O que vai mudar</p>
          <ul className="text-[11px] text-slate-300 space-y-0.5 list-disc pl-4">
            {plano.mudancas.map((m) => (
              <li key={m}>{m}</li>
            ))}
            {trocaMudou && <li>Aparelho da troca corrigido</li>}
          </ul>
        </div>
      )}

      <div className="flex gap-2">
        <button className={cn(BOTAO_PRIMARIO, 'flex-1')} disabled={salvando} onClick={salvar}>
          {salvando ? 'Salvando...' : 'Salvar alterações'}
        </button>
        <button className={BOTAO_MODAL} onClick={onFechar}>
          Cancelar
        </button>
      </div>
    </Modal>
  );
}
