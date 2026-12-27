'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Bike, Camera, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Image as ImageIcon, Loader2, Megaphone, Minus, Plus, QrCode, Repeat, Search, Send, Sprout, Trash2, UserPlus, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useClientes } from '@/hooks/useClientes';
import { useMotoboys } from '@/hooks/useMotoboys';
import type { Aparelho, Cliente } from '@/lib/db/types';
import { cn, getAparelhoCodigo } from '@/lib/utils';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { formatarReais } from '@/lib/dashboard/resumo';
import { acharUnidadePorCodigo, type UnidadeNoCofre } from '@/lib/estoque/cofres';
import { ConferenciaScannerView } from '@/components/conferencia/ConferenciaScannerView';
import type { FlashColor } from '@/components/conferencia/types';
import { reduzirImagemParaEnvio } from '@/lib/imagens/reduzirImagem';
import { lerValorDigitado, type BaseComissao } from '@/lib/financeiro/regras';
import { METODO_TROCA, ehTroca, restante, somaPagamentos, type PagamentoPdv } from '@/lib/pdv/pagamentos';
import { ErroVenda, registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { capacidadesDoModelo, coresSugeridas } from '@/lib/pdv/cadastroRapido';
import { lerModoPdvMinhaArea, type ModoPdvMinhaArea } from '@/lib/vendas/configPdv';
import { formatarTelefoneBr } from '@/lib/recibo/ativacaoGarantia';
import {
  ROTULO_CATEGORIA,
  ROTULO_ORIGEM_VENDA,
  ajustarItem,
  comissaoDaVenda,
  descricaoDoUpgrade,
  garantiasDaVenda,
  itemAvulso,
  itemDoEstoque,
  montarVendaSimples,
  totalDosItens,
  unidadesDisponiveis,
  validarVendaSimples,
  type CategoriaItem,
  type ItemVendaSimples,
  type OrigemVenda,
  type TipoAnexo,
  type UpgradeVendaSimples,
} from '@/lib/vendas/vendaSimples';
import { AREA, BOTAO_PRIMARIO, BOTAO_SECUNDARIO, CAMPO, Modal, ROTULO_CAMPO } from '@/components/contador/comum';
import { AutocompleteEndereco } from '@/components/endereco/AutocompleteEndereco';

const PASSOS = ['Itens', 'Cliente', 'Pagamento', 'Fotos'] as const;

const FORMAS: Array<{ id: string; rotulo: string }> = [
  { id: 'pix', rotulo: 'PIX' },
  { id: 'dinheiro', rotulo: 'Dinheiro' },
  { id: 'cartao_credito', rotulo: 'Cartão de crédito' },
  { id: 'cartao_debito', rotulo: 'Cartão de débito' },
  { id: 'boleto', rotulo: 'Boleto' },
  { id: METODO_TROCA, rotulo: 'Upgrade' },
];

const FOTOS: Array<{ tipo: Exclude<TipoAnexo, 'upgrade'>; titulo: string; detalhe: string }> = [
  { tipo: 'termo', titulo: 'Termo de garantia assinado', detalhe: 'A folha que o cliente preencheu e assinou.' },
  { tipo: 'comprovante', titulo: 'Comprovante de pagamento', detalhe: 'Pix, maquininha ou recibo.' },
];

const UPGRADE_VAZIO: UpgradeVendaSimples = {
  modelo: '',
  capacidade: '',
  cor: '',
  imei: '',
  bateria: '',
  observacoes: '',
  entrarNoEstoque: true,
};

const CORES_CELULAR = ['Preto', 'Branco', 'Azul', 'Verde', 'Rosa', 'Roxo', 'Vermelho', 'Amarelo', 'Laranja', 'Cinza', 'Prata', 'Dourado', 'Grafite', 'Titânio Natural', 'Titânio Preto', 'Titânio Branco', 'Titânio Azul', 'Titânio Deserto'];
const AVULSO_VAZIO = { descricao: '', valor: '', categoria: 'acessorio' as CategoriaItem, imei: '', capacidade: '', cor: '', outraCor: '' };

let contador = 0;
const novoId = () => `${Date.now()}-${++contador}`;

interface Resultado {
  id: string;
  numero: string;
  valor: number;
  comissao: number;
  upgradeResumo?: string | null;
  upgradeEntrouEstoque?: boolean;
  pendente?: boolean;
}

type SituacaoRecibo = 'enviado' | 'sem_contato' | 'falhou' | 'nao_pedido';
type EstadoRecibo = { fase: 'enviando' } | { fase: 'erro' } | { fase: 'pronto'; whatsapp: SituacaoRecibo; email: SituacaoRecibo; link: string };

async function cabecalhosAutenticados(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Foto de celular tem vários MB: reduz antes de subir. Se não der, vai a original. */
async function fotoLeve(arquivo: File): Promise<File> {
  if (!arquivo.type.startsWith('image/')) return arquivo;
  try {
    const dataUrl = await reduzirImagemParaEnvio(arquivo, 1800, 0.82);
    const blob = await (await fetch(dataUrl)).blob();
    if (blob.size >= arquivo.size) return arquivo;
    return new File([blob], arquivo.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return arquivo;
  }
}

/** Pede ao servidor para gerar o recibo e mandar ao WhatsApp e ao e-mail do cliente. */
export async function enviarRecibo(vendaId: string): Promise<EstadoRecibo> {
  try {
    const res = await fetch('/api/vendas/recibo', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(await cabecalhosAutenticados()) },
      body: JSON.stringify({ vendaId }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) return { fase: 'erro' };
    return { fase: 'pronto', whatsapp: json.whatsapp, email: json.email, link: json.link };
  } catch {
    return { fase: 'erro' };
  }
}

function textoDoRecibo(r: EstadoRecibo): { texto: string; tom: 'ok' | 'aviso' | 'neutro' } {
  if (r.fase === 'enviando') return { texto: 'Gerando e enviando o recibo ao cliente...', tom: 'neutro' };
  if (r.fase === 'erro') return { texto: 'Não foi possível gerar o recibo agora. Toque em reenviar.', tom: 'aviso' };
  const enviados = [r.whatsapp === 'enviado' ? 'WhatsApp' : '', r.email === 'enviado' ? 'e-mail' : ''].filter(Boolean);
  const falhas = [r.whatsapp === 'falhou' ? 'WhatsApp' : '', r.email === 'falhou' ? 'e-mail' : ''].filter(Boolean);
  const faltas = [r.whatsapp === 'sem_contato' ? 'telefone' : '', r.email === 'sem_contato' ? 'e-mail' : ''].filter(Boolean);
  const partes: string[] = [];
  if (enviados.length > 0) partes.push(`Recibo enviado no ${enviados.join(' e no ')} do cliente.`);
  if (falhas.length > 0) partes.push(`Não foi pelo ${falhas.join(' nem pelo ')}.`);
  if (faltas.length > 0) partes.push(`Cliente sem ${faltas.join(' e sem ')} no cadastro.`);
  if (enviados.length === 0) partes.push('Abra o recibo e entregue ou mande o link.');
  return { texto: partes.join(' '), tom: enviados.length > 0 && falhas.length === 0 ? 'ok' : 'aviso' };
}

export async function enviarFoto(
  vendaId: string,
  tipo: TipoAnexo,
  arquivo: File,
  opcoes?: { aguardarNotificacaoVenda?: boolean }
): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const corpo = new FormData();
  corpo.append('vendaId', vendaId);
  corpo.append('tipo', tipo);
  corpo.append('arquivo', await fotoLeve(arquivo));
  if (opcoes?.aguardarNotificacaoVenda) {
    corpo.append('aguardarNotificacaoVenda', '1');
  }
  const res = await fetch('/api/vendas/anexos', { method: 'POST', body: corpo, credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  const json = await res.json().catch(() => ({}));
  return res.ok && json?.ok ? null : json?.error || 'Não foi possível guardar a foto.';
}

/**
 * Lançamento curto de venda, feito pelo próprio vendedor no lugar do formulário do WhatsApp:
 * o que vendeu, cliente, pagamento e as fotos do termo e do comprovante.
 */
export function LancarVenda({
  vendedor,
  comissao,
  onClose,
  onLancada,
}: {
  vendedor: string;
  comissao?: { percentual: number; base: BaseComissao };
  onClose: () => void;
  onLancada?: () => void;
}) {
  const { usuario } = useAuth();
  const { aparelhos, fetchAparelhos } = useAparelhos();
  const { clientes, criarCliente } = useClientes();
  const { motoboys, fetchMotoboys } = useMotoboys(usuario?.lojaId, true);
  const [passo, setPasso] = useState(0);
  const [itens, setItens] = useState<ItemVendaSimples[]>([]);
  const [busca, setBusca] = useState('');
  const [comCamera, setComCamera] = useState(false);
  const [flash, setFlash] = useState<FlashColor>('none');
  const [avulso, setAvulso] = useState<typeof AVULSO_VAZIO | null>(null);
  const [cliente, setCliente] = useState<Pick<Cliente, 'id' | 'nome'> | null>(null);
  const [origemVenda, setOrigemVenda] = useState<OrigemVenda | null>(null);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [novoCliente, setNovoCliente] = useState<{ nome: string; telefone: string; cpf: string } | null>(null);
  const [pagamentos, setPagamentos] = useState<Array<PagamentoPdv & { texto: string }>>([]);
  const [upgrades, setUpgrades] = useState<Record<string, UpgradeVendaSimples>>({});
  const [cameraUpgradeId, setCameraUpgradeId] = useState<string | null>(null);
  const [vendido, setVendido] = useState<File[]>([]);
  const [fotosUpgrade, setFotosUpgrade] = useState<File[]>([]);
  const [previewsUpgrade, setPreviewsUpgrade] = useState<string[]>([]);
  const [fotos, setFotos] = useState<Partial<Record<TipoAnexo, File>>>({});
  const [garantiaDias, setGarantiaDias] = useState<number | undefined>();
  const [modoPdv, setModoPdv] = useState<ModoPdvMinhaArea>('completo');
  const [clientePeloLink, setClientePeloLink] = useState(false);
  const [nomeClienteLink, setNomeClienteLink] = useState('');
  const [telefoneClienteLink, setTelefoneClienteLink] = useState('');
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [enviandoLinkWa, setEnviandoLinkWa] = useState(false);
  const [linkWaEnviado, setLinkWaEnviado] = useState(false);
  const [telefoneEnvioLink, setTelefoneEnvioLink] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<(Resultado & { clientePeloLink?: boolean; linkAtivacao?: string }) | null>(null);
  // Integração Motoboy (Entrega)
  const [entregaAtiva, setEntregaAtiva] = useState(false);
  const [entregaOrigem, setEntregaOrigem] = useState<'estoque' | 'fornecedor'>('estoque');
  const [entregaFornecedorNome, setEntregaFornecedorNome] = useState('');
  const [entregaFornecedorEndereco, setEntregaFornecedorEndereco] = useState('');
  const [entregaFornecedorTel, setEntregaFornecedorTel] = useState('');
  const [entregaEndereco, setEntregaEndereco] = useState('');
  const [entregaReferencia, setEntregaReferencia] = useState('');
  const [entregaMotoboyId, setEntregaMotoboyId] = useState('');
  const [entregaValorCorrida, setEntregaValorCorrida] = useState('');
  const [novoMotoOpen, setNovoMotoOpen] = useState(false);
  const [nmNome, setNmNome] = useState('');
  const [nmTel, setNmTel] = useState('');
  const [nmPin, setNmPin] = useState('');
  const [salvandoMoto, setSalvandoMoto] = useState(false);
  const [resultadoEntrega, setResultadoEntrega] = useState<{
    linkUnico: string;
    whatsappEnviado: boolean;
    erro?: string;
  } | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [guardandoFotos, setGuardandoFotos] = useState(false);
  const [recibo, setRecibo] = useState<EstadoRecibo>({ fase: 'enviando' });
  const totalAnterior = useRef(0);

  const lojaId = usuario?.lojaId || null;
  const total = totalDosItens(itens);

  const [previewsVenda, setPreviewsVenda] = useState<string[]>([]);
  const topoFotos = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (passo === 3) topoFotos.current?.scrollIntoView({block: 'start'});
  }, [passo]);
  useEffect(() => {
    const urls = vendido.map(f => URL.createObjectURL(f));
    setPreviewsVenda(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [vendido]);
  useEffect(() => {
    const urls = fotosUpgrade.map((f) => URL.createObjectURL(f));
    setPreviewsUpgrade(urls);
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [fotosUpgrade]);

  useEffect(() => {
    if (!lojaId) return;
    supabase
      .from('lojas')
      .select('garantia_dias, configuracoes')
      .eq('id', lojaId)
      .maybeSingle()
      .then(({ data }) => {
        setGarantiaDias(Number(data?.garantia_dias) || undefined);
        const modo = lerModoPdvMinhaArea(data?.configuracoes);
        setModoPdv(modo);
        if (modo === 'facilitado') {
          setClientePeloLink(true);
        }
      });
  }, [lojaId]);

  // Uma forma só acompanha o total (exceto Upgrade); com 1 ou mais Upgrades + 1 outra forma,
  // mantém o Pix/outra forma separado quando o vendedor já definiu o valor e só ajusta quando o total muda e estava fechado.
  useEffect(() => {
    if (total === totalAnterior.current) return;
    const totalAnteriorPrev = totalAnterior.current;
    totalAnterior.current = total;
    setPagamentos((atual) => {
      if (atual.length === 0) return [{ id: novoId(), metodo: 'pix', valor: total, parcelas: 1, texto: total ? String(total).replace('.', ',') : '' }];
      if (atual.length === 1) {
        if (ehTroca(atual[0])) return atual;
        return [{ ...atual[0], valor: total, texto: total ? String(total).replace('.', ',') : '' }];
      }
      const trocas = atual.filter(ehTroca);
      const outras = atual.filter((p) => !ehTroca(p));
      if (trocas.length >= 1 && outras.length === 1 && Math.abs(somaPagamentos(atual) - totalAnteriorPrev) < 0.01) {
        const totalTrocas = somaPagamentos(trocas);
        const rest = Math.max(0, Math.round((total - totalTrocas) * 100) / 100);
        const textoRest = rest ? String(rest).replace('.', ',') : '';
        return atual.map((p) => (p.id === outras[0].id ? { ...p, valor: rest, texto: textoRest } : p));
      }
      return atual;
    });
  }, [total]);

  const noCarrinho = useMemo(() => new Set(itens.map((i) => i.aparelhoId).filter(Boolean)), [itens]);
  const achados = useMemo(() => {
    if (busca.trim().length < 2) return [];
    const emEstoque = aparelhos.filter((a) => estaNoEstoque(a as unknown as EstadoCicloAparelho) && !noCarrinho.has(a.id));
    return filtrarESortearAparelhos(emEstoque, busca).slice(0, 8);
  }, [aparelhos, busca, noCarrinho]);

  const clientesAchados = useMemo(() => {
    const termo = buscaCliente.trim().toLowerCase();
    if (termo.length < 2) return [];
    const digitos = termo.replace(/\D/g, '');
    return clientes
      .filter((c) => c.ativo !== false)
      .filter(
        (c) =>
          String(c.nome || '').toLowerCase().includes(termo) ||
          (digitos.length >= 3 && (String(c.telefone || '').replace(/\D/g, '').includes(digitos) || String(c.cpf || '').replace(/\D/g, '').includes(digitos)))
      )
      .slice(0, 8);
  }, [clientes, buscaCliente]);

  const maximoDe = (item: ItemVendaSimples) => {
    if (!item.aparelhoId && item.categoria === 'aparelho' && item.imei) return 1;
    const a = item.aparelhoId ? aparelhos.find((x) => x.id === item.aparelhoId) : null;
    return a ? unidadesDisponiveis(a) : undefined;
  };

  const adicionar = (a: Aparelho) => {
    setItens((atual) => [...atual, itemDoEstoque(a, novoId())]);
    setBusca('');
  };

  /** Código lido pela câmera (IMEI ou etiqueta): um só no estoque entra direto na venda. */
  const lerCodigo = (codigo: string) => {
    const piscar = (cor: FlashColor) => {
      setFlash(cor);
      setTimeout(() => setFlash('none'), 450);
    };
    const livres = aparelhos.filter((a) => !noCarrinho.has(a.id)) as unknown as Array<UnidadeNoCofre & Aparelho>;
    const leitura = acharUnidadePorCodigo(livres, codigo);
    if (leitura.tipo === 'achou') {
      adicionar(leitura.unidade);
      setComCamera(false);
      piscar('green');
      toast.success(`${[leitura.unidade.modelo, leitura.unidade.capacidade].filter(Boolean).join(' ')} adicionado.`);
    } else {
      // Vários com o mesmo final, ou nada: mostra na busca para o vendedor escolher ou conferir.
      setBusca(codigo);
      setComCamera(false);
      piscar(leitura.tipo === 'varios' ? 'yellow' : 'red');
      if (leitura.tipo === 'nao_achou') toast.error(`Nada no estoque com "${codigo}".`);
    }
  };

  const mudarItem = (id: string, mudanca: { valorExibir?: number; quantidade?: number }) =>
    setItens((atual) => atual.map((i) => (i.id === id ? ajustarItem(i, mudanca, maximoDe(i)) : i)));

  const adicionarAvulso = () => {
    if (!avulso) return;
    const valor = lerValorDigitado(avulso.valor) || 0;
    if (!avulso.descricao.trim() || !(valor > 0)) {
      toast.error('Diga o que é e o valor.');
      return;
    }
    const celular = avulso.categoria === 'aparelho' ? {
      imei: avulso.imei,
      capacidade: avulso.capacidade,
      cor: avulso.cor === 'outra' ? avulso.outraCor : avulso.cor,
    } : undefined;
    if (celular?.imei && !/^\d{15}$/.test(celular.imei)) {
      toast.error('O IMEI precisa ter 15 dígitos.');
      return;
    }
    if (celular?.imei && itens.some(item => item.imei === celular.imei)) {
      toast.error('Esse IMEI já está na venda.');
      return;
    }
    const item = itemAvulso(novoId(), avulso.descricao, valor, avulso.categoria, 1, celular);
    setItens((atual) => [...atual, item]);
    setAvulso(null);
  };

  const cadastrarCliente = async () => {
    if (!novoCliente?.nome.trim()) {
      toast.error('Digite o nome do cliente.');
      return;
    }
    const criado = await criarCliente({
      nome: novoCliente.nome.trim(),
      email: 'sem@email.com',
      telefone: novoCliente.telefone.trim(),
      cpf: novoCliente.cpf.trim(),
      ativo: true,
    });
    if (!criado) {
      toast.error('Não foi possível cadastrar o cliente.');
      return;
    }
    setCliente({ id: criado.id, nome: criado.nome });
    setNovoCliente(null);
    setBuscaCliente('');
  };

  const obterUpgrade = (id: string): UpgradeVendaSimples => upgrades[id] || UPGRADE_VAZIO;
  const atualizarUpgrade = (id: string, fn: (atual: UpgradeVendaSimples) => UpgradeVendaSimples) =>
    setUpgrades((prev) => ({ ...prev, [id]: fn(prev[id] || { ...UPGRADE_VAZIO }) }));

  const mudarPagamento = (id: string, mudanca: Partial<PagamentoPdv & { texto: string }>) => {
    const anterior = pagamentos.find((p) => p.id === id);
    const proximoMetodo = mudanca.metodo ?? anterior?.metodo;
    if (proximoMetodo === METODO_TROCA && !upgrades[id]) {
      setUpgrades((prev) => ({ ...prev, [id]: { ...UPGRADE_VAZIO } }));
    }
    if (anterior && ehTroca(anterior) && proximoMetodo !== METODO_TROCA && cameraUpgradeId === id) {
      setCameraUpgradeId(null);
    }

    setPagamentos((atual) =>
      atual.map((p) => {
        if (p.id !== id) return p;
        const novoMetodo = mudanca.metodo ?? p.metodo;
        const novoValor = mudanca.texto !== undefined ? lerValorDigitado(mudanca.texto) || 0 : undefined;
        const ehLinhaTroca = novoMetodo === METODO_TROCA;
        const proximoValor = novoValor !== undefined ? novoValor : mudanca.valor ?? p.valor;
        return {
          ...p,
          ...mudanca,
          valor: proximoValor,
          parcelas: ehLinhaTroca ? 1 : (mudanca.parcelas ?? p.parcelas),
        };
      })
    );
  };

  const outraForma = () =>
    setPagamentos((atual) => {
      const faltaAtual = restante(atual, total);
      const metodo = atual.some((p) => p.metodo === 'pix') ? 'dinheiro' : 'pix';
      return [...atual, { id: novoId(), metodo, valor: faltaAtual, parcelas: 1, texto: faltaAtual ? String(faltaAtual).replace('.', ',') : '' }];
    });

  const adicionarUpgrade = () => {
    const id = novoId();
    setUpgrades((prev) => ({ ...prev, [id]: { ...UPGRADE_VAZIO } }));
    setPagamentos((atual) => {
      const faltaAtual = restante(atual, total);
      return [...atual, { id, metodo: METODO_TROCA, valor: faltaAtual, parcelas: 1, texto: faltaAtual ? String(faltaAtual).replace('.', ',') : '' }];
    });
  };

  const linhasUpgrade = pagamentos.filter(ehTroca);
  const temUpgrade = linhasUpgrade.length > 0;
  const totalUpgrades = somaPagamentos(linhasUpgrade);
  const linhasOutras = pagamentos.filter((p) => !ehTroca(p));
  const totalOutras = somaPagamentos(linhasOutras);
  const upgradesPendentesValor = linhasUpgrade.filter((p) => !(Number(p.valor) > 0)).length;
  const upgradesValidas = linhasUpgrade.every((p) => {
    const u = obterUpgrade(p.id);
    const bat = String(u.bateria || '').replace(/\D/g, '');
    return Boolean(u.modelo.trim()) && (!bat || (Number(bat) >= 1 && Number(bat) <= 100));
  });
  const resumoUpgrades = linhasUpgrade
    .map((p) => descricaoDoUpgrade(obterUpgrade(p.id)))
    .filter(Boolean)
    .join(' + ');

  const usandoLinkCliente = modoPdv === 'facilitado' && clientePeloLink && !cliente;

  const entrada = {
    itens,
    clienteId: cliente?.id || null,
    clienteNome: cliente?.nome || (usandoLinkCliente ? nomeClienteLink.trim() : ''),
    clientePeloLink: usandoLinkCliente,
    telefoneClienteLink: usandoLinkCliente ? telefoneClienteLink.trim() || null : null,
    vendedor,
    pagamentos,
    lojaId,
    origemVenda,
    upgrades: temUpgrade ? upgrades : null,
    garantiaDias,
  };
  const pago = somaPagamentos(pagamentos);
  const falta = restante(pagamentos, total);

  const podeAvancar =
    passo === 0
      ? itens.length > 0 && total > 0
      : passo === 1
        ? Boolean((cliente || usandoLinkCliente) && origemVenda)
        : passo === 2
          ? pago <= total + 0.009 && upgradesValidas
          : true;

  const dispararLinkAtivacaoWhatsApp = async (vendaIdAlvo: string, telefoneAlvo: string) => {
    const digitos = telefoneAlvo.replace(/\D/g, '');
    if (digitos.length < 10) {
      toast.error('Informe um WhatsApp válido com DDD para enviar o link.');
      return;
    }
    setEnviandoLinkWa(true);
    try {
      const headers = await cabecalhosAutenticados();
      const res = await fetch('/api/vendas/enviar-link-ativacao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          vendaId: vendaIdAlvo,
          lojaId,
          telefone: telefoneAlvo,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.enviado) {
        toast.error(json?.error || 'Não foi possível enviar o link no WhatsApp.');
        return;
      }
      setLinkWaEnviado(true);
      toast.success('Link de ativação enviado no WhatsApp do cliente!');
    } catch {
      toast.error('Erro de conexão ao enviar o link no WhatsApp.');
    } finally {
      setEnviandoLinkWa(false);
    }
  };

  const gruposFotos = [
    ...(itens.some(i => i.categoria === 'aparelho') ? [{
      tipo: 'aparelho' as const, titulo: 'Fotos do aparelho vendido', detalhe: 'Saída',
      arquivos: vendido, definir: setVendido, previews: previewsVenda,
    }] : []),
    ...(temUpgrade ? [{
      tipo: 'upgrade' as const,
      titulo: linhasUpgrade.length > 1 ? `Fotos dos aparelhos recebidos no upgrade (${linhasUpgrade.length})` : 'Fotos do aparelho recebido no upgrade',
      detalhe: resumoUpgrades,
      arquivos: fotosUpgrade, definir: setFotosUpgrade, previews: previewsUpgrade,
    }] : []),
  ];
  const finalizar = async () => {
    if (passo !== 3 || salvando) return;
    const faltantes = gruposFotos.filter(g => !g.arquivos.length).map(g => g.titulo);
    if (faltantes.length && !window.confirm('Faltam anexos: ' + faltantes.join(', ') + '. Lançar mesmo sem essas fotos?')) return;
    const problema = validarVendaSimples(entrada);
    if (problema) {
      toast.error(problema);
      return;
    }
    setSalvando(true);
    try {
      const temFotosParaSubir = Boolean(
        fotos.comprovante || fotos.termo || gruposFotos.some(g => g.arquivos.length)
      );
      const temEntregaParaCriar = Boolean(entregaAtiva && entregaEndereco.trim());
      const aguardarNotificacaoGrupo = temFotosParaSubir || temEntregaParaCriar;
      const { venda, aparelhoIds, tradeIn } = montarVendaSimples(entrada);
      const r = await registrarVendaAtomica(supabase, {
        venda,
        aparelhoIds,
        tradeIn,
        origem: 'venda',
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: usandoLinkCliente ? 'Venda lançada pelo vendedor (PDV Facilitado)' : 'Venda lançada pelo vendedor',
        // Quando há fotos anexadas ou entrega por motoboy, aguardamos terminar antes de notificar
        // o grupo para que o resumo da venda chegue completo (com endereço, fornecedor, motoboy e anexos).
        silenciarGrupoWhatsApp: aguardarNotificacaoGrupo,
      });
      const salva = r.venda as { id: string; valor?: number; lucro?: number; clienteId?: string | null; clienteNome?: string | null; dataPagamento?: string | null };
      // A venda já está gravada: a tela de sucesso aparece na hora e o resto segue por trás.
      // Fotos, garantia e recibo que falharem viram aviso, não erro.
      const avisar = (texto: string) => setAvisos((atual) => (atual.includes(texto) ? atual : [...atual, texto]));
      setAvisos([]);
      const linkAtivacao = `${typeof window !== 'undefined' ? window.location.origin : ''}/recibo/${salva.id}`;
      const descUpgrade = temUpgrade ? resumoUpgrades || null : null;
      setQrCodeUrl(null);
      setLinkWaEnviado(false);
      setTelefoneEnvioLink(telefoneClienteLink);

      setResultado({
        id: salva.id,
        numero: salva.id.replace(/-/g, '').slice(-6).toUpperCase(),
        valor: Number(salva.valor) || total,
        comissao: comissao ? comissaoDaVenda({ valor: Number(salva.valor) || total, lucro: Number(salva.lucro) || 0 }, comissao.percentual, comissao.base) : 0,
        upgradeResumo: descUpgrade,
        upgradeEntrouEstoque: Boolean(r.tradeInId),
        pendente: Boolean(r.upgradePendenteId),
        clientePeloLink: usandoLinkCliente,
        linkAtivacao,
      });
      if (aparelhoIds.length > 0 || r.tradeInId) void fetchAparelhos();

      if (usandoLinkCliente) {
        setRecibo({ fase: 'pronto', whatsapp: 'sem_contato', email: 'sem_contato', link: linkAtivacao });
        setQrCodeUrl(`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(linkAtivacao)}`);
      } else {
        setRecibo({ fase: 'enviando' });
        void enviarRecibo(salva.id).then(setRecibo);
      }

      const formasComValor = pagamentos.filter((p) => Number(p.valor) > 0 || ehTroca(p));
      const dispensaComprovante = formasComValor.length > 0 && formasComValor.every((p) => p.metodo === 'dinheiro' || ehTroca(p));

      // Upload sequencial evita race condition no JSONB `vendas.anexos` do endpoint /api/vendas/anexos.
      setGuardandoFotos(true);
      void (async () => {
        try {
          for (const { tipo, titulo } of FOTOS) {
            const arquivo = fotos[tipo];
            if (!arquivo) {
              // No PDV Facilitado, o termo é assinado digitalmente pelo cliente no link.
              if (tipo === 'termo' && !usandoLinkCliente && itens.some((i) => i.categoria === 'aparelho')) {
                avisar(`Faltou a foto: ${titulo.toLowerCase()}.`);
              } else if (tipo === 'comprovante' && !dispensaComprovante) {
                avisar(`Faltou a foto: ${titulo.toLowerCase()}.`);
              }
              continue;
            }
            const erro = await enviarFoto(salva.id, tipo, arquivo, { aguardarNotificacaoVenda: temFotosParaSubir }).catch(
              () => 'Não foi possível guardar a foto.'
            );
            if (erro) avisar(`${titulo}: ${erro}`);
          }
          for (const grupo of gruposFotos) {
            for (const arquivo of grupo.arquivos) {
              const erro = await enviarFoto(salva.id, grupo.tipo, arquivo, { aguardarNotificacaoVenda: temFotosParaSubir }).catch(
                () => 'Não foi possível guardar a foto.'
              );
              if (erro) avisar(`${grupo.titulo} (${arquivo.name}): ${erro}`);
            }
          }
        } finally {
          let entregaResumoFallback: {
            origem_aparelho: 'estoque' | 'fornecedor';
            fornecedor_nome: string | null;
            fornecedor_endereco: string | null;
            fornecedor_telefone: string | null;
            endereco_entrega: string;
            referencia_entrega: string | null;
            motoboy_nome: string | null;
            valor_corrida: number;
          } | null = null;

          if (temEntregaParaCriar) {
            const motoboySelecionado = motoboys.find((m) => m.id === entregaMotoboyId);
            const valorCorridaNum = lerValorDigitado(entregaValorCorrida) || 0;
            entregaResumoFallback = {
              origem_aparelho: entregaOrigem,
              fornecedor_nome: entregaOrigem === 'fornecedor' ? entregaFornecedorNome.trim() || null : null,
              fornecedor_endereco: entregaOrigem === 'fornecedor' ? entregaFornecedorEndereco.trim() || null : null,
              fornecedor_telefone: entregaOrigem === 'fornecedor' ? entregaFornecedorTel.trim() || null : null,
              endereco_entrega: entregaEndereco.trim(),
              referencia_entrega: entregaReferencia.trim() || null,
              motoboy_nome: motoboySelecionado?.nome || null,
              valor_corrida: valorCorridaNum,
            };
            try {
              const headers = await cabecalhosAutenticados();
              const firstAparelho = itens.find((i) => i.categoria === 'aparelho') || itens[0];
              const resEnt = await fetch('/api/motoboy/entregas', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({
                  vendaId: salva.id,
                  numeroVenda: salva.id.slice(-4),
                  motoboyId: entregaMotoboyId || null,
                  origemAparelho: entregaOrigem,
                  fornecedorNome: entregaFornecedorNome,
                  fornecedorEndereco: entregaFornecedorEndereco,
                  fornecedorTelefone: entregaFornecedorTel,
                  clienteNome: cliente?.nome || nomeClienteLink.trim() || 'Cliente',
                  clienteTelefone: telefoneClienteLink || (clientes.find((c) => c.id === cliente?.id)?.telefone ?? ''),
                  enderecoEntrega: entregaEndereco.trim(),
                  referenciaEntrega: entregaReferencia.trim(),
                  aparelhoDescricao: firstAparelho?.descricao || 'Produto',
                  imeiVenda: firstAparelho?.imei || '',
                  valorCorrida: valorCorridaNum,
                  temUpgrade,
                  upgradeModelo: temUpgrade ? resumoUpgrades : '',
                }),
              });
              const jsonEnt = await resEnt.json().catch(() => null);
              if (!resEnt.ok || !jsonEnt?.ok) {
                setResultadoEntrega({ linkUnico: '', whatsappEnviado: false, erro: jsonEnt?.error || 'Não foi possível criar a entrega.' });
                avisar(jsonEnt?.error || 'Entrega do motoboy não foi criada.');
              } else {
                setResultadoEntrega({
                  linkUnico: jsonEnt.linkUnico,
                  whatsappEnviado: Boolean(jsonEnt?.whatsappMotoboy?.enviado),
                });
              }
            } catch {
              setResultadoEntrega({ linkUnico: '', whatsappEnviado: false, erro: 'Falha de rede ao criar entrega.' });
            }
          }

          if (aguardarNotificacaoGrupo) {
            try {
              const headers = await cabecalhosAutenticados();
              await fetch('/api/vendas/notificar-grupo', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({
                  vendaId: salva.id,
                  lojaId,
                  origem: 'venda',
                  ...(entregaResumoFallback ? { entrega: entregaResumoFallback } : {}),
                }),
              });
            } catch {
              // silencioso: a venda e as fotos já foram gravadas
            }
          }
          if (usandoLinkCliente && telefoneClienteLink.replace(/\D/g, '').length >= 10) {
            void dispararLinkAtivacaoWhatsApp(salva.id, telefoneClienteLink);
          }
          setGuardandoFotos(false);
          onLancada?.();
        }
      })();

      const garantias = garantiasDaVenda({ ...salva, loja_id: lojaId as string }, itens, garantiaDias);
      if (garantias.length > 0) {
        void supabase
          .from('garantias')
          .insert(garantias)
          .then(({ error }) => {
            if (error) avisar('A garantia não foi criada sozinha; emita na aba Garantias.');
          });
      }
      onLancada?.();
    } catch (err) {
      toast.error(err instanceof ErroVenda || err instanceof Error ? err.message : 'Não foi possível lançar a venda.');
    } finally {
      setSalvando(false);
    }
  };

  if (resultado) {
    const linkFinal = resultado.linkAtivacao || `/recibo/${resultado.id}`;
    return (
      <Modal titulo="Venda lançada" onClose={onClose}>
        <div className="text-center space-y-1">
          <div className="mx-auto w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
            <Check className="w-6 h-6" />
          </div>
          <p className="text-2xl font-bold tabular-nums">{formatarReais(resultado.valor)}</p>
          <p className="text-sm text-slate-400">
            Venda #{resultado.numero} · {cliente?.nome || nomeClienteLink.trim() || 'Aguardando cliente'}
            {origemVenda ? ` · ${ROTULO_ORIGEM_VENDA[origemVenda]}` : ''}
          </p>
          {resultado.upgradeResumo && (
            <p className="text-xs text-emerald-400 font-medium inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30">
              <Repeat className="w-3.5 h-3.5 shrink-0" />
              {resultado.pendente ? `Upgrade: ${resultado.upgradeResumo} · aguardando conferência` : resultado.upgradeEntrouEstoque
                ? `Upgrade: ${resultado.upgradeResumo} · entrou no estoque`
                : `Upgrade registrado: ${resultado.upgradeResumo}`}
            </p>
          )}
        </div>
        {comissao && comissao.percentual > 0 && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
            <p className="text-xs text-slate-300">Sua comissão nesta venda</p>
            <p className="text-xl font-bold text-emerald-400 tabular-nums">{formatarReais(resultado.comissao)}</p>
          </div>
        )}

        {resultado.clientePeloLink ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
            <div className="text-center space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center justify-center gap-1.5">
                <QrCode className="w-4 h-4" /> Ativação de Garantia pelo Cliente
              </p>
              <p className="text-xs text-slate-300">
                Peça para o cliente apontar a câmera no QR Code abaixo ou envie o link no WhatsApp dele. Assim que ele preencher e assinar, o PDF da notinha sai automático!
              </p>
            </div>

            {qrCodeUrl && (
              <div className="flex justify-center">
                <div className="bg-white p-2.5 rounded-2xl shadow-md">
                  <img src={qrCodeUrl} alt="QR Code para o cliente ativar garantia" className="w-44 h-44 block" />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <input
                className={cn(CAMPO, 'h-9 flex-1 text-xs')}
                inputMode="tel"
                placeholder="WhatsApp do cliente com DDD"
                value={telefoneEnvioLink}
                onChange={(e) => setTelefoneEnvioLink(formatarTelefoneBr(e.target.value))}
              />
              <button
                type="button"
                disabled={enviandoLinkWa}
                onClick={() => void dispararLinkAtivacaoWhatsApp(resultado.id, telefoneEnvioLink)}
                className={cn(BOTAO_PRIMARIO, 'h-9 px-3 text-xs shrink-0')}
              >
                {enviandoLinkWa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {linkWaEnviado ? 'Reenviar' : 'Enviar'}
              </button>
            </div>

            {linkWaEnviado && (
              <p className="text-[11px] text-emerald-300 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" /> Link enviado no WhatsApp do cliente!
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 flex-1')}
                onClick={() => {
                  void navigator.clipboard?.writeText(linkFinal);
                  toast.success('Link de ativação copiado!');
                }}
              >
                <Copy className="w-3.5 h-3.5" /> Copiar link
              </button>
              <a className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 flex-1')} href={linkFinal} target="_blank" rel="noreferrer">
                <ExternalLink className="w-3.5 h-3.5" /> Abrir link
              </a>
            </div>
          </div>
        ) : (
          (() => {
            const r = textoDoRecibo(recibo);
            return (
              <div className={cn('rounded-2xl border p-3 space-y-2', r.tom === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : r.tom === 'aviso' ? 'border-amber-500/30 bg-amber-500/10' : 'border-slate-700 bg-slate-800/40')}>
                <p className="text-xs text-slate-200 flex gap-2">
                  {recibo.fase === 'enviando' ? <Loader2 className="w-3.5 h-3.5 shrink-0 mt-0.5 animate-spin" /> : r.tom === 'ok' ? <Check className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />}
                  {r.texto}
                </p>
                {recibo.fase !== 'enviando' && (
                  <div className="flex flex-wrap gap-2">
                    <a className={cn(BOTAO_SECUNDARIO, 'h-9 px-3')} href={recibo.fase === 'pronto' ? recibo.link : `/recibo/${resultado.id}`} target="_blank" rel="noreferrer">
                      <ExternalLink className="w-4 h-4" /> Abrir recibo
                    </a>
                    <button
                      className={cn(BOTAO_SECUNDARIO, 'h-9 px-3')}
                      onClick={() => {
                        setRecibo({ fase: 'enviando' });
                        void enviarRecibo(resultado.id).then(setRecibo);
                      }}
                    >
                      <Send className="w-4 h-4" /> Reenviar
                    </button>
                  </div>
                )}
              </div>
            );
          })()
        )}
        {guardandoFotos && (
          <p className="text-xs text-slate-400 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando as fotos... pode fechar, elas continuam subindo.
          </p>
        )}
        {entregaAtiva && resultadoEntrega && (
          <div className={cn('rounded-2xl border p-3 space-y-2', resultadoEntrega.linkUnico ? 'border-cyan-500/35 bg-cyan-500/10' : 'border-amber-500/35 bg-amber-500/10')}>
            <p className="text-xs font-bold text-white flex items-center gap-1.5">
              <Bike className="w-4 h-4 text-cyan-400 shrink-0" />
              {resultadoEntrega.linkUnico
                ? resultadoEntrega.whatsappEnviado
                  ? 'Entrega criada e enviada no WhatsApp do motoboy!'
                  : 'Entrega criada! Copie ou abra o link abaixo para o motoboy.'
                : resultadoEntrega.erro || 'Não foi possível criar a entrega.'}
            </p>
            {resultadoEntrega.linkUnico && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(resultadoEntrega.linkUnico);
                    toast.success('Link do motoboy copiado!');
                  }}
                  className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 flex-1')}
                >
                  <Copy className="w-3.5 h-3.5" /> Copiar link motoboy
                </button>
                <a className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 flex-1')} href={resultadoEntrega.linkUnico} target="_blank" rel="noreferrer">
                  <ExternalLink className="w-3.5 h-3.5" /> Abrir link
                </a>
              </div>
            )}
          </div>
        )}
        {avisos.length > 0 && (
          <ul className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1 text-xs text-amber-200">
            {avisos.map((a) => (
              <li key={a} className="flex gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {a}
              </li>
            ))}
          </ul>
        )}
        <button className={cn(BOTAO_PRIMARIO, 'w-full')} onClick={onClose}>
          Fechar
        </button>
      </Modal>
    );
  }

  return (
    <Modal titulo="Lançar venda" onClose={onClose}>
      <ol aria-label="Etapas da venda" className="grid grid-cols-4 gap-1.5">
        {PASSOS.map((nome, i) => (
          <li aria-current={passo === i ? "step" : undefined} key={nome} className="space-y-1">
            <div className={cn('h-1.5 rounded-full', i <= passo ? 'bg-blue-500' : 'bg-slate-700')} />
            <p className={cn('text-[11px] sm:text-xs font-medium', i === passo ? 'text-white' : 'text-slate-400')}>
              {i + 1}. {nome}
            </p>
          </li>
        ))}
      </ol>

      {passo === 0 && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input className={cn(CAMPO, 'pl-9')} aria-label="Buscar no estoque por modelo, IMEI ou código" placeholder="Modelo, IMEI ou código" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
            </div>
            <button className={cn(BOTAO_SECUNDARIO, 'px-3', comCamera && 'border-cyan-500 text-cyan-400')} aria-label="Ler o IMEI ou a etiqueta com a câmera" onClick={() => setComCamera(!comCamera)}>
              <Camera className="w-4 h-4" /> <span className="hidden sm:inline">Ler código</span>
            </button>
          </div>
          {comCamera && <ConferenciaScannerView onScan={lerCodigo} flashColor={flash} />}
          {achados.length > 0 && (
            <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
              {achados.map((a) => (
                <li key={a.id}>
                  <button className="w-full text-left px-3 py-3 hover:bg-slate-800 focus-visible:bg-slate-800 cursor-pointer flex items-center justify-between gap-3" onClick={() => adicionar(a)}>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold break-words">{[a.modelo, a.capacidade, a.cor].filter(Boolean).join(' ')}</span>
                      <span className="block text-xs text-slate-400 break-words tabular-nums">
                        {ROTULO_CATEGORIA[itemDoEstoque(a, '').categoria]} · {a.imei ? `IMEI ${a.imei}` : `Cód. ${getAparelhoCodigo(a)}`}
                        {unidadesDisponiveis(a) > 1 ? ` · ${unidadesDisponiveis(a)} un.` : ''}
                      </span>
                    </span>
                    <span className="text-sm font-bold tabular-nums whitespace-nowrap">{formatarReais(Number(a.preco) || 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {busca.trim().length >= 2 && achados.length === 0 && <p className="text-xs text-slate-400">Nenhum item encontrado. Adicione como item avulso.</p>}

          {avulso ? (
            <div className="rounded-2xl border border-slate-700 p-3 space-y-2">
              <input className={CAMPO} aria-label={avulso.categoria === 'aparelho' ? 'Modelo do celular' : 'Descrição do item'} placeholder={avulso.categoria === 'aparelho' ? 'Modelo (ex.: iPhone 15)' : 'O que é? Ex.: Película 3D'} value={avulso.descricao} onChange={(e) => setAvulso({ ...avulso, descricao: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input className={CAMPO} inputMode="decimal" placeholder="Valor (R$)" value={avulso.valor} onChange={(e) => setAvulso({ ...avulso, valor: e.target.value })} />
                <select className={CAMPO} aria-label="Categoria do item" value={avulso.categoria} onChange={(e) => setAvulso({ ...avulso, categoria: e.target.value as CategoriaItem })}>
                  {(Object.keys(ROTULO_CATEGORIA) as CategoriaItem[]).map((c) => (
                    <option key={c} value={c}>
                      {ROTULO_CATEGORIA[c]}
                    </option>
                  ))}
                </select>
              </div>
              {avulso.categoria === 'aparelho' && (
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className={ROTULO_CAMPO}>Cor</span>
                    <select className={CAMPO} value={avulso.cor} onChange={(e) => setAvulso({ ...avulso, cor: e.target.value })}>
                      <option value="">Selecione</option>
                      {[...new Set([...coresSugeridas(avulso.descricao, aparelhos), ...CORES_CELULAR, avulso.cor].filter(cor => cor && cor !== 'outra'))].map(cor => <option key={cor}>{cor}</option>)}
                      <option value="outra">Outra cor</option>
                    </select>
                  </label>
                  <label>
                    <span className={ROTULO_CAMPO}>Capacidade</span>
                    <select className={CAMPO} value={avulso.capacidade} onChange={(e) => setAvulso({ ...avulso, capacidade: e.target.value })}>
                      <option value="">Selecione</option>
                      {[...new Set(['32GB', ...capacidadesDoModelo(avulso.descricao), avulso.capacidade].filter(Boolean))].map(gb => (
                        <option key={gb} value={gb}>{gb.replace(/(GB|TB)$/, ' $1')}</option>
                      ))}
                    </select>
                  </label>
                  {avulso.cor === 'outra' && (
                    <input className={cn(CAMPO, 'col-span-2')} aria-label="Outra cor" placeholder="Qual é a cor?" value={avulso.outraCor}
                      onChange={(e) => setAvulso({ ...avulso, outraCor: e.target.value })} />
                  )}
                  <label className="col-span-2">
                    <span className={ROTULO_CAMPO}>IMEI</span>
                    <input className={CAMPO} inputMode="numeric" autoComplete="off" placeholder="Digite ou cole os 15 dígitos" value={avulso.imei}
                      onChange={(e) => setAvulso({ ...avulso, imei: e.target.value.replace(/\D/g, '') })} />
                  </label>
                </div>
              )}
              <div className="flex gap-2">
                <button className={cn(BOTAO_SECUNDARIO, 'flex-1 bg-transparent text-white border-slate-700 hover:bg-slate-800')} onClick={() => setAvulso(null)}>
                  Cancelar
                </button>
                <button className={cn(BOTAO_PRIMARIO, 'flex-1')} onClick={adicionarAvulso}>
                  Adicionar
                </button>
              </div>
            </div>
          ) : (
            <button className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer inline-flex items-center gap-1" onClick={() => setAvulso({ ...AVULSO_VAZIO, descricao: busca.trim() })}>
              <Plus className="w-3.5 h-3.5" /> Item avulso (não está no estoque)
            </button>
          )}

          {itens.length > 0 && (
            <ul className="space-y-2">
              {itens.map((i) => {
                const maximo = maximoDe(i);
                return (
                  <li key={i.id} className="rounded-2xl border border-slate-700 bg-slate-800/50 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{i.descricao}</p>
                        <p className="text-[11px] text-slate-400">
                          {ROTULO_CATEGORIA[i.categoria]}
                          {i.imei ? ` · IMEI ${i.imei}` : ''}
                        </p>
                      </div>
                      <button aria-label={`Tirar ${i.descricao}`} className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer" onClick={() => setItens((atual) => atual.filter((x) => x.id !== i.id))}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {(maximo === undefined || maximo > 1) && (
                        <div className="flex items-center rounded-xl border border-slate-700">
                          <button aria-label="Menos um" className="p-2 cursor-pointer disabled:opacity-40" disabled={i.quantidade <= 1} onClick={() => mudarItem(i.id, { quantidade: i.quantidade - 1 })}>
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-sm font-bold tabular-nums">{i.quantidade}</span>
                          <button aria-label="Mais um" className="p-2 cursor-pointer disabled:opacity-40" disabled={maximo !== undefined && i.quantidade >= maximo} onClick={() => mudarItem(i.id, { quantidade: i.quantidade + 1 })}>
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <label className="flex-1 flex items-center gap-2 text-xs text-slate-400">
                        Preço
                        <input
                          className={cn(CAMPO, 'h-9')}
                          inputMode="decimal"
                          defaultValue={String(i.valorExibir).replace('.', ',')}
                          onBlur={(e) => mudarItem(i.id, { valorExibir: lerValorDigitado(e.target.value) || 0 })}
                        />
                      </label>
                      <span className="text-sm font-bold tabular-nums whitespace-nowrap">{formatarReais(i.total)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {passo === 1 && (
        <div className="space-y-3">
          {modoPdv === 'facilitado' && !cliente && (
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 shrink-0" /> PDV Facilitado · Cliente preenche pelo link
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Ao finalizar, gera QR Code e link pro cliente preencher CPF, e-mail, assinar o termo e receber a notinha em PDF.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setClientePeloLink((v) => !v)}
                  className={cn(
                    'text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 cursor-pointer transition',
                    clientePeloLink
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 border border-slate-600'
                  )}
                >
                  {clientePeloLink ? 'Ativo' : 'Usar link'}
                </button>
              </div>

              {clientePeloLink && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className={ROTULO_CAMPO}>Nome curto (opcional)</label>
                    <input
                      className={CAMPO}
                      placeholder="Ex.: Maria"
                      value={nomeClienteLink}
                      onChange={(e) => setNomeClienteLink(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={ROTULO_CAMPO}>WhatsApp (opcional — envia o link auto)</label>
                    <input
                      className={CAMPO}
                      inputMode="tel"
                      placeholder="(11) 99999-9999"
                      value={telefoneClienteLink}
                      onChange={(e) => setTelefoneClienteLink(formatarTelefoneBr(e.target.value))}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {cliente ? (
            <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-3 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold truncate">{cliente.nome}</p>
              <button className="text-xs font-semibold text-cyan-400 cursor-pointer" onClick={() => setCliente(null)}>
                Trocar
              </button>
            </div>
          ) : novoCliente ? (
            <div className="space-y-2">
              <div>
                <label className={ROTULO_CAMPO}>Nome completo</label>
                <input className={CAMPO} value={novoCliente.nome} onChange={(e) => setNovoCliente({ ...novoCliente, nome: e.target.value })} autoFocus />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={ROTULO_CAMPO}>Telefone</label>
                  <input className={CAMPO} inputMode="tel" value={novoCliente.telefone} onChange={(e) => setNovoCliente({ ...novoCliente, telefone: e.target.value })} />
                </div>
                <div>
                  <label className={ROTULO_CAMPO}>CPF</label>
                  <input className={CAMPO} inputMode="numeric" value={novoCliente.cpf} onChange={(e) => setNovoCliente({ ...novoCliente, cpf: e.target.value })} />
                </div>
              </div>
              <div className="flex gap-2">
                <button className={cn(BOTAO_SECUNDARIO, 'flex-1 bg-transparent text-white border-slate-700 hover:bg-slate-800')} onClick={() => setNovoCliente(null)}>
                  Voltar à busca
                </button>
                <button className={cn(BOTAO_PRIMARIO, 'flex-1')} onClick={cadastrarCliente}>
                  Cadastrar
                </button>
              </div>
            </div>
          ) : !usandoLinkCliente ? (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input className={cn(CAMPO, 'pl-9')} placeholder="Nome, telefone ou CPF do cliente" value={buscaCliente} onChange={(e) => setBuscaCliente(e.target.value)} autoFocus />
              </div>
              {clientesAchados.length > 0 && (
                <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-hidden">
                  {clientesAchados.map((c) => (
                    <li key={c.id}>
                      <button className="w-full text-left px-3 py-2 hover:bg-slate-800 cursor-pointer" onClick={() => setCliente({ id: c.id, nome: c.nome })}>
                        <span className="block text-sm font-semibold truncate">{c.nome}</span>
                        <span className="block text-[11px] text-slate-400 truncate">{[c.telefone, c.cpf].filter(Boolean).join(' · ') || 'Sem telefone'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button
                className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer inline-flex items-center gap-1"
                onClick={() => setNovoCliente({ nome: /\d/.test(buscaCliente) ? '' : buscaCliente.trim(), telefone: '', cpf: '' })}
              >
                <UserPlus className="w-3.5 h-3.5" /> Cliente novo
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setClientePeloLink(false)}
              className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Ou buscar / cadastrar cliente já existente
            </button>
          )}

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <p className={ROTULO_CAMPO}>Origem da venda</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOrigemVenda('organico')}
                className={cn(
                  'rounded-2xl border p-3 text-left transition cursor-pointer flex items-center gap-2.5',
                  origemVenda === 'organico'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200 shadow-sm shadow-emerald-500/20'
                    : 'border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-500'
                )}
              >
                <span className={cn('w-9 h-9 rounded-xl flex items-center justify-center shrink-0', origemVenda === 'organico' ? 'bg-emerald-500/25 text-emerald-300' : 'bg-slate-800 text-slate-400')}>
                  <Sprout className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-tight">Orgânico</span>
                  <span className="block text-[10px] text-slate-400 leading-tight mt-0.5">Indicação, loja, perfil</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setOrigemVenda('trafego_pago')}
                className={cn(
                  'rounded-2xl border p-3 text-left transition cursor-pointer flex items-center gap-2.5',
                  origemVenda === 'trafego_pago'
                    ? 'border-violet-500 bg-violet-500/15 text-violet-200 shadow-sm shadow-violet-500/20'
                    : 'border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-500'
                )}
              >
                <span className={cn('w-9 h-9 rounded-xl flex items-center justify-center shrink-0', origemVenda === 'trafego_pago' ? 'bg-violet-500/25 text-violet-300' : 'bg-slate-800 text-slate-400')}>
                  <Megaphone className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-tight">Tráfego pago</span>
                  <span className="block text-[10px] text-slate-400 leading-tight mt-0.5">Anúncio Meta / Google</span>
                </span>
              </button>
            </div>
            {!origemVenda && (
              <p className="text-[11px] text-slate-400">Selecione se o cliente veio do orgânico ou de anúncio pago para continuar.</p>
            )}
          </div>

          {/* ENTREGA POR MOTOBOY (OPCIONAL) */}
          <div className="rounded-2xl border border-slate-700 bg-slate-900/60 p-3 space-y-2.5">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-bold text-white">
                <Bike className="w-4 h-4 text-cyan-400" />
                Sai para entrega (Motoboy)
              </span>
              <input
                type="checkbox"
                checked={entregaAtiva}
                onChange={(e) => setEntregaAtiva(e.target.checked)}
                className="w-4 h-4 accent-cyan-500"
              />
            </label>

            {entregaAtiva && (
              <div className="space-y-2.5 pt-2 border-t border-slate-700/80">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEntregaOrigem('estoque')}
                    className={cn(
                      'h-9 rounded-xl border text-xs font-bold cursor-pointer',
                      entregaOrigem === 'estoque'
                        ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 text-slate-400'
                    )}
                  >
                    Estoque da loja
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntregaOrigem('fornecedor')}
                    className={cn(
                      'h-9 rounded-xl border text-xs font-bold cursor-pointer',
                      entregaOrigem === 'fornecedor'
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 text-slate-400'
                    )}
                  >
                    Pegar em fornecedor
                  </button>
                </div>

                {entregaOrigem === 'fornecedor' && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-2">
                    <p className="text-[11px] text-amber-200 font-semibold">
                      Dados do fornecedor (todos opcionais — o motoboy informa o IMEI na retirada)
                    </p>
                    <input
                      className={CAMPO}
                      placeholder="Nome do fornecedor (opcional)"
                      value={entregaFornecedorNome}
                      onChange={(e) => setEntregaFornecedorNome(e.target.value)}
                    />
                    <AutocompleteEndereco
                      className={CAMPO}
                      placeholder="Endereço do fornecedor (opcional)"
                      ariaLabel="Endereço do fornecedor"
                      value={entregaFornecedorEndereco}
                      onChange={setEntregaFornecedorEndereco}
                    />
                    <input
                      className={CAMPO}
                      placeholder="Telefone do fornecedor (opcional)"
                      inputMode="tel"
                      value={entregaFornecedorTel}
                      onChange={(e) => setEntregaFornecedorTel(e.target.value)}
                    />
                  </div>
                )}

                <AutocompleteEndereco
                  className={CAMPO}
                  placeholder="Endereço de entrega do cliente"
                  ariaLabel="Endereço de entrega do cliente"
                  value={entregaEndereco}
                  onChange={setEntregaEndereco}
                />
                <input
                  className={CAMPO}
                  placeholder="Ponto de referência (opcional)"
                  value={entregaReferencia}
                  onChange={(e) => setEntregaReferencia(e.target.value)}
                />

                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-300">Motoboy e corrida (valor cobrado)</span>
                  <button
                    type="button"
                    onClick={() => setNovoMotoOpen((v) => !v)}
                    className="text-[11px] font-bold text-cyan-400 cursor-pointer"
                  >
                    {novoMotoOpen ? 'Fechar' : '+ Novo motoboy'}
                  </button>
                </div>

                {novoMotoOpen && (
                  <div className="rounded-xl border border-cyan-500/30 bg-slate-950/70 p-2.5 space-y-2">
                    <input className={CAMPO} placeholder="Nome do motoboy" value={nmNome} onChange={(e) => setNmNome(e.target.value)} />
                    <div className="grid grid-cols-2 gap-2">
                      <input className={CAMPO} placeholder="WhatsApp c/ DDD" inputMode="tel" value={nmTel} onChange={(e) => setNmTel(e.target.value)} />
                      <input className={CAMPO} placeholder="PIN (4 dígitos)" inputMode="numeric" maxLength={4} value={nmPin} onChange={(e) => setNmPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
                    </div>
                    <button
                      type="button"
                      disabled={salvandoMoto}
                      onClick={async () => {
                        if (!nmNome.trim() || nmTel.replace(/\D/g, '').length < 10 || nmPin.length !== 4) {
                          toast.error('Informe nome, WhatsApp com DDD e PIN de 4 dígitos.');
                          return;
                        }
                        setSalvandoMoto(true);
                        try {
                          const headers = await cabecalhosAutenticados();
                          const res = await fetch('/api/motoboy/entregas', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json', ...headers },
                            body: JSON.stringify({ acao: 'cadastrar_motoboy', nome: nmNome, telefone: nmTel, pin: nmPin }),
                          });
                          const json = await res.json().catch(() => null);
                          if (!res.ok || !json?.ok) {
                            toast.error(json?.error || 'Erro ao cadastrar motoboy.');
                            return;
                          }
                          setEntregaMotoboyId(json.motoboy.id);
                          setNmNome('');
                          setNmTel('');
                          setNmPin('');
                          setNovoMotoOpen(false);
                          void fetchMotoboys();
                          toast.success(`Motoboy ${json.motoboy.nome} cadastrado!`);
                        } finally {
                          setSalvandoMoto(false);
                        }
                      }}
                      className={cn(BOTAO_PRIMARIO, 'w-full h-9 text-xs')}
                    >
                      {salvandoMoto ? 'Salvando...' : 'Cadastrar e selecionar'}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <select
                    className={cn(CAMPO, 'col-span-2')}
                    value={entregaMotoboyId}
                    onChange={(e) => setEntregaMotoboyId(e.target.value)}
                  >
                    <option value="">Escolher motoboy...</option>
                    {motoboys.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nome} {m.telefone ? `(${m.telefone})` : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    className={CAMPO}
                    placeholder="Corrida R$"
                    inputMode="decimal"
                    value={entregaValorCorrida}
                    onChange={(e) => setEntregaValorCorrida(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {passo === 2 && (
        <div className="space-y-3">
          {pagamentos.map((p) => {
            const ehLinhaUpgrade = ehTroca(p);
            const indiceUpgrade = ehLinhaUpgrade ? linhasUpgrade.findIndex((x) => x.id === p.id) + 1 : 0;
            const dadosUpgrade = ehLinhaUpgrade ? obterUpgrade(p.id) : UPGRADE_VAZIO;
            const bateriaLinha = String(dadosUpgrade.bateria || '').replace(/\D/g, '');
            const comCameraLinha = cameraUpgradeId === p.id;
            return (
              <div key={p.id} className={cn('rounded-2xl border p-3 space-y-2.5', ehLinhaUpgrade ? 'border-cyan-500/40 bg-cyan-500/5' : 'border-slate-700')}>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Forma de pagamento"
                    className={CAMPO}
                    value={p.metodo}
                    onChange={(e) => mudarPagamento(p.id, { metodo: e.target.value, parcelas: 1 })}
                  >
                    {FORMAS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.rotulo}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={ehLinhaUpgrade ? `Valor avaliado no upgrade ${indiceUpgrade}` : 'Valor'}
                    className={CAMPO}
                    inputMode="decimal"
                    placeholder={ehLinhaUpgrade ? 'Valor avaliado (R$)' : 'Valor (R$)'}
                    value={p.texto}
                    onChange={(e) => mudarPagamento(p.id, { texto: e.target.value })}
                  />
                </div>

                {ehLinhaUpgrade && (
                  <div className="pt-2 border-t border-slate-700/70 space-y-2">
                    <p className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                      <Repeat className="w-3.5 h-3.5" />
                      {linhasUpgrade.length > 1
                        ? `Aparelho ${indiceUpgrade} que entra no upgrade`
                        : 'Aparelho que entra no upgrade'}
                    </p>
                    <div>
                      <label className={ROTULO_CAMPO}>Modelo *</label>
                      <input
                        className={CAMPO}
                        placeholder="Ex.: iPhone 13 Pro"
                        value={dadosUpgrade.modelo}
                        onChange={(e) => atualizarUpgrade(p.id, (u) => ({ ...u, modelo: e.target.value }))}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={ROTULO_CAMPO}>Capacidade</label>
                        <input
                          className={CAMPO}
                          placeholder="128GB"
                          value={dadosUpgrade.capacidade || ''}
                          onChange={(e) => atualizarUpgrade(p.id, (u) => ({ ...u, capacidade: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className={ROTULO_CAMPO}>Cor</label>
                        <input
                          className={CAMPO}
                          placeholder="Preto"
                          value={dadosUpgrade.cor || ''}
                          onChange={(e) => atualizarUpgrade(p.id, (u) => ({ ...u, cor: e.target.value }))}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={ROTULO_CAMPO}>IMEI (opcional)</label>
                      <div className="flex gap-2">
                        <input
                          className={CAMPO}
                          inputMode="numeric"
                          placeholder="15 dígitos ou final do IMEI"
                          value={dadosUpgrade.imei || ''}
                          onChange={(e) => atualizarUpgrade(p.id, (u) => ({ ...u, imei: e.target.value }))}
                        />
                        <button
                          type="button"
                          className={cn(BOTAO_SECUNDARIO, 'px-3', comCameraLinha && 'border-cyan-500 text-cyan-400')}
                          aria-label={`Ler IMEI do upgrade ${indiceUpgrade} com a câmera`}
                          onClick={() => setCameraUpgradeId(comCameraLinha ? null : p.id)}
                        >
                          <Camera className="w-4 h-4" />
                        </button>
                      </div>
                      {comCameraLinha && (
                        <div className="mt-2">
                          <ConferenciaScannerView
                            flashColor="none"
                            onScan={(codigo) => {
                              atualizarUpgrade(p.id, (u) => ({ ...u, imei: codigo.replace(/\D/g, '') || codigo }));
                              setCameraUpgradeId(null);
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 items-end">
                      <div>
                        <label className={ROTULO_CAMPO}>Bateria % (opcional)</label>
                        <input
                          className={CAMPO}
                          inputMode="numeric"
                          placeholder="88"
                          maxLength={3}
                          value={dadosUpgrade.bateria || ''}
                          onChange={(e) =>
                            atualizarUpgrade(p.id, (u) => ({ ...u, bateria: e.target.value.replace(/\D/g, '').slice(0, 3) }))
                          }
                        />
                      </div>
                      <label className={ROTULO_CAMPO}>Condição do upgrade
                        <select
                          className={CAMPO}
                          value={dadosUpgrade.condicao || 'seminovo'}
                          onChange={(e) =>
                            atualizarUpgrade(p.id, (u) => ({ ...u, condicao: e.target.value === 'novo' ? 'novo' : 'seminovo' }))
                          }
                        >
                          <option value="seminovo">Seminovo</option>
                          <option value="novo">Novo lacrado</option>
                        </select>
                      </label>
                      <p className="text-xs text-cyan-300">O upgrade vai para conferência antes de entrar no estoque.</p>
                    </div>
                    <div>
                      <label className={ROTULO_CAMPO}>Observação (opcional)</label>
                      <input
                        className={CAMPO}
                        placeholder="Ex.: tela ok, marcas leves, com caixa"
                        value={dadosUpgrade.observacoes || ''}
                        onChange={(e) => atualizarUpgrade(p.id, (u) => ({ ...u, observacoes: e.target.value }))}
                      />
                    </div>
                    {!dadosUpgrade.modelo.trim() && (
                      <p className="text-[11px] text-amber-300">Informe o modelo do aparelho que entrou para continuar.</p>
                    )}
                    {bateriaLinha && (Number(bateriaLinha) < 1 || Number(bateriaLinha) > 100) && (
                      <p className="text-[11px] text-red-400">A bateria vai de 1 a 100%.</p>
                    )}
                    {p.valor === 0 && (
                      <p className="text-[11px] text-slate-400">Sem valor abatido (avaliação pendente): o aparelho entra com custo pendente para o gestor definir.</p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  {p.metodo === 'cartao_credito' ? (
                    <label className="flex items-center gap-2 text-xs text-slate-400">
                      Parcelas
                      <select className={cn(CAMPO, 'h-9 w-20')} value={p.parcelas} onChange={(e) => mudarPagamento(p.id, { parcelas: Number(e.target.value) })}>
                        {Array.from({ length: 18 }, (_, n) => n + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}x
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : !ehLinhaUpgrade && falta > 0.009 ? (
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer"
                      onClick={() => {
                        const novoVal = Math.round(((Number(p.valor) || 0) + falta) * 100) / 100;
                        mudarPagamento(p.id, { valor: novoVal, texto: String(novoVal).replace('.', ',') });
                      }}
                    >
                      Completar +{formatarReais(falta)}
                    </button>
                  ) : (
                    <span />
                  )}
                  {pagamentos.length > 1 && (
                    <button
                      type="button"
                      className="text-xs font-semibold text-red-400 cursor-pointer"
                      onClick={() => {
                        if (ehLinhaUpgrade) {
                          if (cameraUpgradeId === p.id) setCameraUpgradeId(null);
                          setUpgrades((prev) => {
                            const copia = { ...prev };
                            delete copia[p.id];
                            return copia;
                          });
                        }
                        setPagamentos((atual) => atual.filter((x) => x.id !== p.id));
                      }}
                    >
                      Tirar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer inline-flex items-center gap-1" onClick={outraForma}>
              <Plus className="w-3.5 h-3.5" /> Outra forma de pagamento
            </button>
            <button type="button" className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer inline-flex items-center gap-1" onClick={adicionarUpgrade}>
              <Repeat className="w-3.5 h-3.5" /> {temUpgrade ? 'Adicionar outro upgrade' : 'Adicionar upgrade'}
            </button>
          </div>
          {temUpgrade && (
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/60 p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Total da venda</span>
                <span className="font-semibold tabular-nums">{formatarReais(total)}</span>
              </div>
              <div className="flex items-center justify-between text-cyan-300">
                <span>
                  Upgrade ({linhasUpgrade.length} {linhasUpgrade.length === 1 ? 'aparelho' : 'aparelhos'})
                  {upgradesPendentesValor > 0 ? ` · ${upgradesPendentesValor} pendente` : ''}
                </span>
                <span className="font-semibold tabular-nums">{formatarReais(totalUpgrades)}</span>
              </div>
              {linhasOutras.length > 0 && (
                <div className="flex items-center justify-between text-emerald-300">
                  <span>Outras formas (volta)</span>
                  <span className="font-semibold tabular-nums">{formatarReais(totalOutras)}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-slate-700/80 font-bold text-white">
                <span>Total abatido / recebido</span>
                <span className="tabular-nums">{formatarReais(pago)}</span>
              </div>
            </div>
          )}
          {pago > total + 0.009 ? (
            <p className="text-xs text-red-400">O valor recebido passa do total em {formatarReais(pago - total)}.</p>
          ) : falta > 0 ? (
            <p className="text-xs text-amber-300">Faltam {formatarReais(falta)}: a venda fica como pendente até receber o resto.</p>
          ) : (
            <p className="text-xs text-emerald-400">Pagamento fecha o total.</p>
          )}
          <p className="text-[11px] text-slate-500">Venda no crediário: use a aba Vendas.</p>
        </div>
      )}

      {passo === 3 && (
        <div className="space-y-3">
          <h3 ref={topoFotos} className="scroll-mt-16 text-lg font-semibold">Confira as fotos da venda</h3>
          {gruposFotos.map(({ tipo, titulo, detalhe, arquivos, definir, previews }) => (
            <div key={tipo} className={cn('rounded-2xl border p-3 space-y-2.5', arquivos.length > 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-dashed border-slate-600')}>
              <div className="flex items-center gap-3">
                <span className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', arquivos.length > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400')}>
                  {arquivos.length > 0 ? <Check className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{titulo}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {detalhe} · até 4 fotos
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 bg-transparent text-white border-slate-700 hover:bg-slate-800')}>
                  <Camera className="w-4 h-4" /> Tirar foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => {
                      const novas = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
                      if (novas.length > 0) definir((atual) => [...atual, ...novas].slice(0, 4));
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className={cn(BOTAO_SECUNDARIO, 'h-9 px-3 bg-transparent text-white border-slate-700 hover:bg-slate-800')}>
                  <ImageIcon className="w-4 h-4" /> Da galeria
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      const novas = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
                      if (novas.length > 0) definir((atual) => [...atual, ...novas].slice(0, 4));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {arquivos.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {arquivos.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-700 bg-slate-900">
                      {previews[idx] && (
                        <img src={previews[idx]} alt={f.name} className="w-full h-full object-cover" />
                      )}
                      <button
                        type="button"
                        aria-label={`Remover ${f.name}`}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-950/80 text-white flex items-center justify-center hover:bg-red-500 cursor-pointer"
                        onClick={() => definir((atual) => atual.filter((_, i) => i !== idx))}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {FOTOS.map(({ tipo, titulo, detalhe }) => (
            <label key={tipo} className={cn('flex items-center gap-3 rounded-2xl border p-3 cursor-pointer', fotos[tipo] ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-dashed border-slate-600 hover:bg-slate-800')}>
              <span className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', fotos[tipo] ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400')}>
                {fotos[tipo] ? <Check className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{titulo}</span>
                <span className="block text-[11px] text-slate-400 truncate">{fotos[tipo]?.name || detalhe}</span>
              </span>
              <input
                type="file"
                accept="image/*,application/pdf"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const arquivo = e.target.files?.[0];
                  if (arquivo) setFotos((atual) => ({ ...atual, [tipo]: arquivo }));
                }}
              />
            </label>
          ))}

          <p className="text-[11px] text-slate-500">Confira as fotos antes de lançar. Você pode complementar em Anexos da venda.</p>
        </div>
      )}

      <div className="rounded-2xl bg-slate-800/60 px-3 py-2 flex items-center justify-between text-sm">
        <span className="text-slate-400 truncate">
          {itens.length} {itens.length === 1 ? 'item' : 'itens'} · vendedor {vendedor || '—'}
        </span>
        <span className="font-bold tabular-nums">{formatarReais(total)}</span>
      </div>

      <div className="flex gap-2">
        {passo > 0 && (
          <button className={cn(BOTAO_SECUNDARIO, 'bg-transparent text-white border-slate-700 hover:bg-slate-800')} onClick={() => setPasso(passo - 1)} disabled={salvando}>
            <ChevronLeft className="w-4 h-4" /> Voltar
          </button>
        )}
        {passo < PASSOS.length - 1 ? (
          <button className={cn(BOTAO_PRIMARIO, 'flex-1')} key="avancar" type="button" onClick={() => setPasso(passo + 1)} disabled={!podeAvancar}>
            Continuar <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button className={cn(BOTAO_PRIMARIO, 'flex-1')} key="finalizar" type="button" onClick={finalizar} disabled={salvando}>
            <Check className="w-4 h-4" /> {salvando ? 'Lançando...' : 'Lançar venda'}
          </button>
        )}
      </div>
    </Modal>
  );
}
