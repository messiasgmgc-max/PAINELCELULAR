'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Bell, Camera, Check, ChevronDown, ChevronUp, Image as ImageIcon, PackageOpen, Search, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useCompradores } from '@/hooks/useCompradores';
import type { Aparelho } from '@/lib/db/types';
import { cn, getAparelhoCodigo } from '@/lib/utils';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { acharUnidadePorCodigo, type UnidadeNoCofre } from '@/lib/estoque/cofres';
import { formatarReais } from '@/lib/dashboard/resumo';
import { lerValorDigitado } from '@/lib/financeiro/regras';
import { reduzirImagemParaEnvio } from '@/lib/imagens/reduzirImagem';
import { ConferenciaScannerView } from '@/components/conferencia/ConferenciaScannerView';
import type { FlashColor } from '@/components/conferencia/types';
import { GlassCard } from '@/components/GlassCard';
import { BOTAO_PRIMARIO, CAMPO, Modal, ROTULO_CAMPO, Vazio } from '@/components/contador/comum';
import { pedir } from '@/components/fechamento/comum';
import {
  ROTULO_PENDENCIA_SAIDA,
  descricaoDoAparelho,
  ehLote,
  numeroDaSaida,
  pendenciasDaSaida,
  quandoBr,
  resumoDaSaida,
  resumoFinanceiroDaFila,
  validarNovaSaida,
  type PendenciaSaida,
  type SaidaAtacado,
} from '@/lib/atacado/saidas';

const BOTAO_MODAL = 'inline-flex items-center justify-center gap-2 h-10 px-3 rounded-xl text-xs sm:text-sm font-semibold border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer whitespace-nowrap disabled:opacity-50';
const ACAO = 'text-[11px] font-semibold px-2 py-1 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:border-cyan-500/50 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50';
const ENTRADA = 'h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus:border-cyan-500';
const FORMAS: Array<[string, string]> = [
  ['fiado', 'Fica devendo'],
  ['pix', 'Pago no PIX'],
  ['dinheiro', 'Pago em dinheiro'],
  ['cartao_credito', 'Pago no crédito'],
  ['cartao_debito', 'Pago no débito'],
];

async function fotoLeve(arquivo: File): Promise<File> {
  if (!arquivo.type.startsWith('image/')) return arquivo;
  try {
    const blob = await (await fetch(await reduzirImagemParaEnvio(arquivo, 1800, 0.82))).blob();
    return blob.size >= arquivo.size ? arquivo : new File([blob], arquivo.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return arquivo;
  }
}

/** Guarda uma foto na saída. Devolve a mensagem de erro, ou null se deu certo. */
async function enviarFotoDaSaida(id: string, arquivo: File): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const corpo = new FormData();
  corpo.append('id', id);
  corpo.append('arquivo', await fotoLeve(arquivo));
  const res = await fetch('/api/atacado/saidas/foto', { method: 'POST', body: corpo, credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  const json = await res.json().catch(() => ({}));
  return res.ok && json?.ok ? null : json?.error || 'Não foi possível guardar a foto.';
}

/**
 * Registrar a saída: bipa os aparelhos, diz para qual lojista e tira a foto. O preço é opcional;
 * sem ele a saída fica aguardando o dono.
 */
export function NovaSaidaAtacado({ onFechar, onRegistrada }: { onFechar: () => void; onRegistrada?: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const { aparelhos, fetchAparelhos } = useAparelhos();
  const { compradores, upsertComprador } = useCompradores(lojaId);
  const [escolhidos, setEscolhidos] = useState<Aparelho[]>([]);
  const [precos, setPrecos] = useState<Record<string, string>>({});
  const [busca, setBusca] = useState('');
  const [comCamera, setComCamera] = useState(false);
  const [flash, setFlash] = useState<FlashColor>('none');
  const [lojista, setLojista] = useState('');
  const [observacao, setObservacao] = useState('');
  const [fotos, setFotos] = useState<File[]>([]);
  // Copia a lista antes: o campo é limpo logo depois (para aceitar a mesma foto de novo) e a FileList esvazia junto.
  const adicionarFotos = (arquivos: FileList | null) => {
    const novas = Array.from(arquivos || []);
    if (novas.length > 0) setFotos((atuais) => [...atuais, ...novas]);
  };
  const [avisarGrupo, setAvisarGrupo] = useState(true);
  const [salvando, setSalvando] = useState<string | null>(null);

  const lojistas = useMemo(() => [...new Set(compradores.filter((c) => c.tipo === 'lojista').map((c) => c.nome.trim()).filter(Boolean))], [compradores]);
  const naLista = useMemo(() => new Set(escolhidos.map((a) => a.id)), [escolhidos]);
  const livres = useMemo(() => aparelhos.filter((a) => estaNoEstoque(a as unknown as EstadoCicloAparelho) && !naLista.has(a.id) && !ehLote(a)), [aparelhos, naLista]);
  const achados = useMemo(() => (busca.trim().length < 2 ? [] : filtrarESortearAparelhos(livres, busca).slice(0, 6)), [livres, busca]);

  const adicionar = (a: Aparelho) => {
    setEscolhidos((atual) => (atual.some((x) => x.id === a.id) ? atual : [...atual, a]));
    setBusca('');
  };

  const lerCodigo = (codigo: string) => {
    const piscar = (cor: FlashColor) => {
      setFlash(cor);
      setTimeout(() => setFlash('none'), 450);
    };
    const leitura = acharUnidadePorCodigo(livres as unknown as Array<UnidadeNoCofre & Aparelho>, codigo);
    if (leitura.tipo === 'achou') {
      // A câmera continua aberta: é para bipar um atrás do outro.
      adicionar(leitura.unidade);
      piscar('green');
      toast.success(`${descricaoDoAparelho(leitura.unidade)} na lista.`);
    } else {
      setBusca(codigo);
      piscar(leitura.tipo === 'varios' ? 'yellow' : 'red');
      if (leitura.tipo === 'nao_achou') toast.error('Não achei esse código no estoque.');
    }
  };

  const registrar = async () => {
    const problema = validarNovaSaida({ lojista, aparelhos: escolhidos });
    if (problema) return void toast.error(problema);
    setSalvando('Registrando a saída...');
    try {
      const precosDigitados = Object.fromEntries(Object.entries(precos).map(([id, texto]) => [id, lerValorDigitado(texto) || 0]));
      const r = await pedir<{ saida: SaidaAtacado; pulados: string[] }>('/api/atacado/saidas', {
        acao: 'criar',
        lojista,
        aparelhoIds: escolhidos.map((a) => a.id),
        precos: precosDigitados,
        observacao,
      });
      const numero = numeroDaSaida(r.saida.id);

      let fotosComErro = 0;
      for (let i = 0; i < fotos.length; i++) {
        setSalvando(`Guardando foto ${i + 1} de ${fotos.length}...`);
        if (await enviarFotoDaSaida(r.saida.id, fotos[i]).catch(() => 'erro')) fotosComErro += 1;
      }

      let grupo = 'nao_pedido';
      if (avisarGrupo) {
        setSalvando('Avisando o grupo de atacado...');
        grupo = await pedir<{ grupo: string }>('/api/atacado/saidas', { acao: 'avisar', id: r.saida.id }).then((x) => x.grupo, () => 'falhou');
      }
      void upsertComprador(lojista.trim(), 'lojista');
      void fetchAparelhos();

      const avisos = [
        r.pulados.length > 0 ? `Não saíram (já estavam fora do estoque): ${r.pulados.join(', ')}.` : '',
        fotosComErro > 0 ? `${fotosComErro} foto(s) não foram guardadas: mande de novo pela lista.` : '',
        grupo === 'sem_grupo' ? 'Não achei um grupo com "ATACADO" no nome para avisar.' : grupo === 'falhou' ? 'O aviso no grupo não foi enviado.' : '',
      ].filter(Boolean);
      if (avisos.length > 0) toast.warning(`Saída #${numero} registrada. ${avisos.join(' ')}`, { duration: 12000 });
      else toast.success(`Saída #${numero} registrada para ${lojista.trim()}${grupo === 'enviado' ? ' e avisada no grupo' : ''}.`);
      onRegistrada?.();
      onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível registrar a saída.', { duration: 10000 });
    } finally {
      setSalvando(null);
    }
  };

  return (
    <Modal titulo="Saída de atacado" onClose={onFechar}>
      <p className="text-xs text-slate-400">Bipe os aparelhos que o lojista está levando. O preço pode ficar para depois.</p>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
          <input className={cn(CAMPO, 'pl-9')} autoFocus placeholder="IMEI, final do IMEI, código ou modelo" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && busca.trim() && lerCodigo(busca.trim())} />
        </div>
        <button className={BOTAO_MODAL} onClick={() => setComCamera(!comCamera)}>
          <Camera className="w-4 h-4" /> <span className="hidden sm:inline">{comCamera ? 'Fechar câmera' : 'Ler código'}</span>
        </button>
      </div>
      {comCamera && <ConferenciaScannerView onScan={lerCodigo} flashColor={flash} />}
      {achados.length > 0 && (
        <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
          {achados.map((a) => (
            <li key={a.id}>
              <button className="w-full text-left px-3 py-2 hover:bg-slate-800 cursor-pointer" onClick={() => adicionar(a)}>
                <span className="block text-sm font-semibold truncate">{descricaoDoAparelho(a)}</span>
                <span className="block text-[11px] text-slate-400 truncate">{a.imei ? `IMEI ${a.imei}` : `Cód. ${getAparelhoCodigo(a)}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {escolhidos.length > 0 && (
        <ul className="space-y-2">
          {escolhidos.map((a, i) => (
            <li key={a.id} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-3 flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold truncate">
                  {i + 1}. {descricaoDoAparelho(a)}
                </span>
                <span className="block text-[11px] text-slate-400 truncate">{a.imei ? `IMEI ${a.imei}` : `Cód. ${getAparelhoCodigo(a)}`}</span>
              </span>
              <input className={cn(CAMPO, 'w-28')} inputMode="decimal" aria-label={`Preço de ${descricaoDoAparelho(a)}`} placeholder="Preço" value={precos[a.id] || ''} onChange={(e) => setPrecos({ ...precos, [a.id]: e.target.value })} />
              <button className={BOTAO_MODAL} aria-label={`Tirar ${descricaoDoAparelho(a)} da lista`} onClick={() => setEscolhidos(escolhidos.filter((x) => x.id !== a.id))}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {escolhidos.length > 0 && <p className="text-[11px] text-slate-400">{escolhidos.length} aparelho(s). Preço em branco = o dono define depois.</p>}

      <div>
        <label className={ROTULO_CAMPO}>Para qual lojista</label>
        <input className={CAMPO} aria-label="Lojista" list="lojistas-da-loja" placeholder="Nome do lojista (ex.: Junior)" value={lojista} onChange={(e) => setLojista(e.target.value)} />
        <datalist id="lojistas-da-loja">
          {lojistas.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </div>
      <div>
        <label className={ROTULO_CAMPO}>Observação (opcional)</label>
        <input className={CAMPO} aria-label="Observação" placeholder="Ex.: paga sexta, vai testar e devolve o que não servir" value={observacao} onChange={(e) => setObservacao(e.target.value)} />
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <label className={cn(BOTAO_MODAL, 'relative')}>
          <Camera className="w-4 h-4" /> Tirar foto
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { adicionarFotos(e.target.files); e.target.value = ''; }} />
        </label>
        {/* Sem "capture" o celular abre a galeria: serve para a foto que já foi tirada antes. */}
        <label className={cn(BOTAO_MODAL, 'relative')}>
          <ImageIcon className="w-4 h-4" /> Da galeria
          <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { adicionarFotos(e.target.files); e.target.value = ''; }} />
        </label>
        {fotos.length > 0 && (
          <span className="text-xs text-slate-200">
            {fotos.length} foto(s) ·{' '}
            <button className="text-slate-400 hover:text-white underline cursor-pointer" onClick={() => setFotos([])}>
              remover
            </button>
          </span>
        )}
        <label className="flex items-center gap-2 text-xs text-slate-200 ml-auto">
          <input type="checkbox" className="w-4 h-4 accent-cyan-500" checked={avisarGrupo} onChange={(e) => setAvisarGrupo(e.target.checked)} />
          Avisar o grupo de atacado
        </label>
      </div>
      {fotos.length === 0 && <p className="text-[11px] text-amber-400">Sem foto, a saída fica com pendência até alguém anexar.</p>}

      <div className="flex gap-2">
        <button className={cn(BOTAO_PRIMARIO, 'flex-1')} disabled={Boolean(salvando)} onClick={registrar}>
          {salvando || `Registrar saída${escolhidos.length > 0 ? ` de ${escolhidos.length} aparelho(s)` : ''}`}
        </button>
        <button className={BOTAO_MODAL} onClick={onFechar}>
          Cancelar
        </button>
      </div>
    </Modal>
  );
}

/** Uma saída na lista: aparelhos, preço (gestor), fotos, devolução e o histórico com dia e hora. */
function LinhaSaida({ saida, gestor, meu, onMudou }: { saida: SaidaAtacado; gestor: boolean; meu: boolean; onMudou: () => void }) {
  const [aberta, setAberta] = useState(false);
  const [precos, setPrecos] = useState<Record<string, string>>({});
  const [metodo, setMetodo] = useState('fiado');
  const [vencimento, setVencimento] = useState('');
  const [devolvendo, setDevolvendo] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const resumo = resumoDaSaida(saida);
  const pendencias = pendenciasDaSaida(saida);
  const emAberto = saida.situacao === 'aberta';
  const podeDevolver = emAberto && (gestor || meu);

  const precoDe = (id: string, gravado: number | null) => precos[id] ?? (gravado ? String(gravado).replace('.', ',') : '');
  const precosDigitados = () => Object.fromEntries(Object.entries(precos).map(([id, texto]) => [id, lerValorDigitado(texto) || 0]));
  const totalNaTela = saida.itens.filter((i) => i.situacao === 'fora').reduce((t, i) => t + (lerValorDigitado(precoDe(i.aparelhoId, i.preco)) || 0), 0);

  const chamar = async (
    corpo: Record<string, unknown>,
    sucesso: string,
    opcoes?: { mostrarStatusGrupo?: boolean; limparEstado?: boolean; recarregar?: boolean; avisoSemGrupo?: string; erroEnvio?: string }
  ) => {
    const mostrarStatusGrupo = opcoes?.mostrarStatusGrupo ?? false;
    const limparEstado = opcoes?.limparEstado ?? true;
    const recarregar = opcoes?.recarregar ?? true;
    setOcupada(true);
    try {
      const resp = await pedir<{ grupo?: 'enviado' | 'sem_grupo' | 'falhou' }>('/api/atacado/saidas', { id: saida.id, ...corpo });
      if (mostrarStatusGrupo) {
        if (resp?.grupo === 'enviado') toast.success(`${sucesso} Grupo de atacado avisado.`);
        else if (resp?.grupo === 'sem_grupo') toast.warning(opcoes?.avisoSemGrupo || `${sucesso} (Nenhum grupo de atacado vinculado.)`);
        else if (resp?.grupo === 'falhou') toast.warning(opcoes?.erroEnvio || `${sucesso} (Aviso no grupo falhou.)`);
        else toast.success(sucesso);
      } else {
        toast.success(sucesso);
      }
      if (limparEstado) {
        setPrecos({});
        setDevolvendo(null);
      }
      if (recarregar) onMudou();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.', { duration: 9000 });
    } finally {
      setOcupada(false);
    }
  };

  const verFotos = async () => {
    try {
      const { fotos } = await pedir<{ fotos: Array<{ url: string | null }> }>(`/api/atacado/saidas?fotos=${saida.id}`);
      const comLink = fotos.filter((f) => f.url);
      if (comLink.length === 0) return void toast.info('Essa saída não tem foto guardada.');
      for (const f of comLink) window.open(f.url as string, '_blank', 'noopener');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível abrir as fotos.');
    }
  };

  const anexar = async (arquivos: File[]) => {
    if (arquivos.length === 0) return;
    setOcupada(true);
    let erros = 0;
    for (const arquivo of arquivos) if (await enviarFotoDaSaida(saida.id, arquivo).catch(() => 'erro')) erros += 1;
    setOcupada(false);
    if (erros > 0) toast.error(`${erros} foto(s) não foram guardadas.`);
    else toast.success('Foto guardada.');
    onMudou();
  };

  return (
    <li className="py-3 space-y-2">
      <button className="w-full flex items-center gap-3 text-left cursor-pointer" onClick={() => setAberta(!aberta)}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground truncate">
            {saida.lojista_nome} <span className="font-normal text-muted-foreground">· #{numeroDaSaida(saida.id)} · {saida.itens.length} {saida.itens.some((i) => i.semEstoque || (i.categoria && i.categoria !== 'aparelho')) ? 'item(ns)' : 'aparelho(s)'}</span>
          </span>
          <span className="block text-[11px] text-muted-foreground truncate">
            {quandoBr(saida.created_at)} · entregue por {saida.criado_por_nome}
            {saida.situacao === 'fechada' ? ` · fechada em ${quandoBr(saida.fechada_em)} por ${saida.fechada_por || ''}` : saida.situacao === 'devolvida' ? ' · tudo devolvido' : ''}
          </span>
          {pendencias.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {pendencias.map((p) => (
                <span key={p} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  {ROTULO_PENDENCIA_SAIDA[p]}
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{resumo.total > 0 ? formatarReais(resumo.total) : emAberto ? 'Sem preço' : '—'}</span>
        {aberta ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
      </button>

      {aberta && (
        <div className="rounded-xl border border-border/70 bg-background/40 p-3 space-y-3">
          <ul className="space-y-2">
            {saida.itens.map((i) => (
              <li key={i.aparelhoId} className={cn('flex flex-wrap items-center gap-2', i.situacao === 'devolvido' && 'opacity-50')}>
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block text-sm text-foreground truncate">{i.descricao}</span>
                  <span className="block text-[11px] text-muted-foreground truncate">
                    {i.semEstoque
                      ? `${i.categoria === 'acessorio' ? 'Acessório' : i.categoria === 'perfume' ? 'Perfume' : 'Anotado'} · sem vínculo com o estoque${i.imei ? ` · IMEI ${i.imei}` : ''}`
                      : i.imei
                        ? `IMEI ${i.imei}`
                        : i.categoria === 'perfume'
                          ? 'Perfume do estoque'
                          : 'sem IMEI'}
                    {gestor && i.custo > 0 ? ` · custo ${formatarReais(i.custo)}` : ''}
                    {i.situacao === 'devolvido' ? ` · devolvido em ${quandoBr(i.devolvido_em)} por ${i.devolvido_por || ''}` : ''}
                  </span>
                </span>
                {i.situacao === 'fora' &&
                  (gestor && emAberto ? (
                    <input className={cn(ENTRADA, 'w-28')} inputMode="decimal" aria-label={`Preço de ${i.descricao}`} placeholder="Preço" value={precoDe(i.aparelhoId, i.preco)} onChange={(e) => setPrecos({ ...precos, [i.aparelhoId]: e.target.value })} />
                  ) : (
                    <span className="text-sm font-semibold tabular-nums text-foreground">{i.preco ? formatarReais(i.preco) : 'preço a definir'}</span>
                  ))}
                {i.situacao === 'fora' &&
                  podeDevolver &&
                  (devolvendo === i.aparelhoId ? (
                    <>
                      <button
                        className={ACAO}
                        disabled={ocupada}
                        onClick={() =>
                          chamar({ acao: 'devolver', aparelhoIds: [i.aparelhoId] }, `${i.descricao} voltou ao estoque.`, {
                            mostrarStatusGrupo: true,
                          })
                        }
                      >
                        <Check className="w-3 h-3" /> Confirmar devolução
                      </button>
                      <button className={ACAO} onClick={() => setDevolvendo(null)}>
                        Não
                      </button>
                    </>
                  ) : (
                    <button className={ACAO} onClick={() => setDevolvendo(i.aparelhoId)}>
                      <Undo2 className="w-3 h-3" /> Devolveu
                    </button>
                  ))}
              </li>
            ))}
          </ul>

          {saida.observacao && <p className="text-xs text-muted-foreground">Obs.: {saida.observacao}</p>}

          <div className="flex flex-wrap items-center gap-1.5">
            <button className={ACAO} onClick={verFotos}>
              <ImageIcon className="w-3 h-3" /> Fotos ({saida.fotos.length})
            </button>
            <label className={cn(ACAO, ocupada && 'opacity-50 pointer-events-none')}>
              <Camera className="w-3 h-3" /> Tirar foto
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { anexar(Array.from(e.target.files || [])); e.target.value = ''; }} />
            </label>
            <label className={cn(ACAO, ocupada && 'opacity-50 pointer-events-none')}>
              <ImageIcon className="w-3 h-3" /> Anexar da galeria
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { anexar(Array.from(e.target.files || [])); e.target.value = ''; }} />
            </label>
            {emAberto && (
              <button
                className={ACAO}
                disabled={ocupada}
                onClick={() =>
                  chamar({ acao: 'cobrar_conferencia' }, 'Lembrete de conferência enviado.', {
                    mostrarStatusGrupo: true,
                    limparEstado: false,
                    recarregar: false,
                    avisoSemGrupo: 'Nenhum grupo de atacado vinculado para enviar o lembrete.',
                    erroEnvio: 'Não foi possível enviar o lembrete no grupo agora.',
                  })
                }
              >
                <Bell className="w-3 h-3" /> Cobrar no grupo
              </button>
            )}
            {saida.venda_id && (
              <a className={ACAO} href={`/recibo/${saida.venda_id}`} target="_blank" rel="noreferrer">
                Abrir recibo da venda
              </a>
            )}
          </div>

          {gestor && emAberto && resumo.fora > 0 && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <select className={ENTRADA} aria-label="Como o lojista paga" value={metodo} onChange={(e) => setMetodo(e.target.value)}>
                  {FORMAS.map(([id, rotulo]) => (
                    <option key={id} value={id}>
                      {rotulo}
                    </option>
                  ))}
                </select>
                {metodo === 'fiado' && <input type="date" className={ENTRADA} aria-label="Vencimento" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />}
                <span className="ml-auto text-sm font-bold tabular-nums text-foreground">Total {formatarReais(totalNaTela)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={cn(BOTAO_PRIMARIO, 'h-9')} disabled={ocupada} onClick={() => chamar({ acao: 'fechar', precos: precosDigitados(), metodo, vencimento }, `Saída de ${saida.lojista_nome} fechada: virou venda de atacado.`)}>
                  <Check className="w-4 h-4" /> Fechar e lançar a venda
                </button>
                <button className={ACAO} disabled={ocupada || Object.keys(precos).length === 0} onClick={() => chamar({ acao: 'precos', precos: precosDigitados() }, 'Preços guardados.')}>
                  Só guardar os preços
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">Ao fechar, a venda entra no atacado com a data da saída ({quandoBr(saida.created_at)}).</p>
            </div>
          )}

          <div>
            <p className="text-[11px] font-semibold text-muted-foreground mb-1">Histórico</p>
            <ul className="text-[11px] text-muted-foreground space-y-0.5">
              {saida.eventos.map((e, n) => (
                <li key={n}>
                  <span className="tabular-nums text-foreground">{quandoBr(e.em)}</span> · {e.por}: {e.detalhe}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Saídas de atacado da loja: as que estão com lojista (aguardando preço, sem foto) e as últimas
 * encerradas. O vendedor vê as que ele registrou; o gestor vê todas e põe o preço.
 */
export function SaidasAtacado({ gestor, versao, comBotao = false }: { gestor: boolean; versao?: number; comBotao?: boolean }) {
  const { usuario } = useAuth();
  const [saidas, setSaidas] = useState<SaidaAtacado[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [nova, setNova] = useState(false);
  const [verEncerradas, setVerEncerradas] = useState(false);
  const [filtro, setFiltro] = useState<'todas' | PendenciaSaida>('todas');

  const carregar = useCallback(async () => {
    try {
      const r = await pedir<{ saidas: SaidaAtacado[] }>('/api/atacado/saidas');
      setSaidas(r.saidas);
      setAviso(null);
    } catch (err) {
      setSaidas([]);
      setAviso(err instanceof Error ? err.message : 'Não foi possível abrir as saídas de atacado.');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar, versao]);

  const minhas = (saidas || []).filter((s) => gestor || s.criado_por_id === usuario?.id);
  const abertas = minhas.filter((s) => s.situacao === 'aberta');
  const encerradas = minhas.filter((s) => s.situacao !== 'aberta');
  const resumoFila = useMemo(() => resumoFinanceiroDaFila(abertas), [abertas]);
  const abertasFiltradas = useMemo(
    () => (filtro === 'todas' ? abertas : abertas.filter((s) => pendenciasDaSaida(s).includes(filtro))),
    [abertas, filtro]
  );

  // Na Minha Área o cartão só aparece quando há o que ver; na aba Atacado ele é a porta de entrada.
  if (!comBotao && !aviso && minhas.length === 0) return null;

  const chips: Array<{ id: 'todas' | PendenciaSaida; label: string; count: number }> = [
    { id: 'todas', label: 'Todas', count: abertas.length },
    { id: 'sem_preco', label: 'Sem preço', count: abertas.filter((s) => pendenciasDaSaida(s).includes('sem_preco')).length },
    { id: 'sem_foto', label: 'Sem foto', count: resumoFila.semFoto },
    { id: 'parada', label: 'Paradas +3d', count: resumoFila.paradas },
  ];

  return (
    <GlassCard className="rounded-2xl p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-foreground">Saídas de atacado</h3>
          <p className="text-xs text-muted-foreground">
            {abertas.length === 0
              ? 'Nenhum aparelho com lojista esperando fechamento.'
              : `${resumoFila.aparelhosFora} aparelho(s) com lojista em ${abertas.length} saída(s)${resumoFila.semPreco > 0 ? ` · ${resumoFila.semPreco} aguardando preço` : ''}.`}
          </p>
        </div>
        {comBotao && (
          <button className={BOTAO_PRIMARIO} onClick={() => setNova(true)}>
            <PackageOpen className="w-4 h-4" /> Nova saída
          </button>
        )}
      </div>

      {abertas.length > 0 && (
        <div className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-border/60 bg-background/40 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Na rua</p>
              <p className="text-sm font-bold tabular-nums text-foreground">{resumoFila.aparelhosFora} un</p>
            </div>
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400">Sem preço</p>
              <p className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">{resumoFila.semPreco} un</p>
            </div>
            <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-cyan-600 dark:text-cyan-400">Precificado</p>
              <p className="text-sm font-bold tabular-nums text-foreground">{formatarReais(resumoFila.totalNaRua)}</p>
            </div>
            {gestor && (
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-rose-600 dark:text-rose-400">Custo em risco</p>
                <p className="text-sm font-bold tabular-nums text-foreground">{formatarReais(resumoFila.custoEmRisco)}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {chips.map((c) => {
              const ativo = filtro === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setFiltro(c.id)}
                  className={cn(
                    'text-[11px] font-semibold px-2.5 py-1 rounded-full border transition cursor-pointer',
                    ativo
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                      : 'border-border text-muted-foreground hover:text-foreground hover:border-cyan-500/40'
                  )}
                >
                  {c.label} ({c.count})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {aviso ? (
        <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">{aviso}</p>
      ) : !saidas ? (
        <Vazio>Carregando...</Vazio>
      ) : (
        <>
          {abertasFiltradas.length > 0 ? (
            <ul className="mt-2 divide-y divide-border/60">
              {abertasFiltradas.map((s) => (
                <LinhaSaida key={s.id} saida={s} gestor={gestor} meu={s.criado_por_id === usuario?.id} onMudou={carregar} />
              ))}
            </ul>
          ) : abertas.length > 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Nenhuma saída nesse filtro.</p>
          ) : null}
          {encerradas.length > 0 && (
            <>
              <button className="mt-3 text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center gap-1 cursor-pointer" onClick={() => setVerEncerradas(!verEncerradas)}>
                {verEncerradas ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} Últimas encerradas ({encerradas.length})
              </button>
              {verEncerradas && (
                <ul className="divide-y divide-border/60">
                  {encerradas.map((s) => (
                    <LinhaSaida key={s.id} saida={s} gestor={gestor} meu={s.criado_por_id === usuario?.id} onMudou={carregar} />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
      {nova && <NovaSaidaAtacado onFechar={() => setNova(false)} onRegistrada={carregar} />}
    </GlassCard>
  );
}
