'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { textoGarantiaPadrao } from '@/lib/vendas/garantia';
import { aplicarEdicaoItem } from '@/lib/vendas/itemVenda';
import { escoparHtmlRecibo, removerEstilosDoSistema } from '@/lib/recibo/reciboParaPdf';
import { escolherAparelhoParaVendaIA } from '@/lib/vendas/aparelhoParaVendaIA';
import { MAX_FOTOS_VENDA, type CampoDaFoto } from '@/lib/vendas/fotoVenda';
import { reduzirImagemParaEnvio } from '@/lib/imagens/reduzirImagem';
import { inferirMarcaPorModelo } from '@/lib/marcaUtils';
import { montarCancelamento, vendaCancelada } from '@/lib/vendas/situacao';
import { diagnosticarVendaPendente, isVendaAtacado } from '@/lib/vendas/pendencias';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { usePathname, useSearchParams } from 'next/navigation';
import { GlassCard } from '@/components/GlassCard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DollarSign, TrendingUp, TrendingDown, Calendar, Plus, Search, X, Printer, ShoppingCart, User, Truck, CreditCard, Trash2, Save, Ban, MessageCircle, FileText, Download, Upload, Mail, XCircle, MoreVertical, FileInput, Repeat, ChevronDown, Filter, RotateCcw, Edit, AlertCircle, Loader2, Sparkles, Camera, Smartphone, ShieldCheck, Undo2, PackageCheck, FileSpreadsheet, Check, ChevronRight, ImagePlus, Send, Eye, EyeOff, LayoutList, Rows3, Package, ShoppingBag, Clock, CheckCircle2 } from 'lucide-react';
import { BarcodeScannerModal } from '@/components/BarcodeScannerModal';
import { NovoAparelhoRapidoModal } from '@/components/vendas/components/NovoAparelhoRapidoModal';
import { ProdutoCombobox } from '@/components/vendas/components/ProdutoCombobox';
import { VendasConfirmacaoModais } from '@/components/vendas/components/VendasConfirmacaoModais';
import { VendasIaModais } from '@/components/vendas/components/VendasIaModais';
import { VendaRowCard } from '@/components/vendas/components/VendaRowCard';
import { calcularResumoVendas } from '@/lib/vendas/resumoVendas';
import { desfazerCadastroRapido, type PayloadCadastroRapido } from '@/lib/pdv/cadastroRapido';
import { registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { ModalPortal } from '@/components/ModalPortal';
import { formatarReais as brl } from '@/lib/dashboard/resumo';
import { usePanelMode } from '@/hooks/usePanelMode';
import { PixQrModal } from '@/components/PixQrModal';
import { gerarPixCopiaECola } from '@/lib/pix/brcode';

const PDV_ROTULO = 'block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1 ml-0.5';
const PDV_TITULO = 'text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-2.5';
import { EditarVendaRegistroModal, VendaEditavelData } from '@/components/EditarVendaRegistroModal';
import { VincularVendidoModal } from '@/components/VincularVendidoModal';
import { useClientes } from '@/hooks/useClientes';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useTecnicos } from '@/hooks/useTecnicos';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import { Aparelho, Cliente, Venda, VendaItem } from '@/lib/db/types';
import { cn, canViewFinancials, getAparelhoCodigo, obterDataHoraVenda, getVendaDataExibicao, extrairAparelhoEImeiDaVenda } from '@/lib/utils';
import { condicaoAoDevolver, limparObservacoesDeVenda } from '@/lib/vendasDevolucao';
import { estaNoEstoque, patchRestauracao, patchSaida, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { aplicarMudancaEstoque, gerarLoteId, registrarEntradaEstoque } from '@/lib/estoque/movimentacoes';
import { toast } from 'sonner';
import { registrarLog } from '@/lib/logger';
import { generateReciboA4Html } from '@/lib/reciboA4';
import { ModalAnexosVenda } from '@/components/vendas/ModalAnexosVenda';
import { adicionarForma, aplicarTroca, receberRestante, valorTrocaPelaVolta } from '@/lib/pdv/pagamentos';
import { MARCADORES } from '@/lib/pdv/cadastroRapido';
import {
  exportDataset,
  findByAliases,
  parseCurrencyLike,
  parseImportFile,
  type ExportColumn,
  type ExportFormat,
} from '@/lib/importExport';
import { custoEfetivo } from '@/lib/estoque/precificacao';

type CanalRecibo = 'todos' | 'email' | 'whatsapp';

type ResultadoReciboWhatsApp = { enviado: boolean; motivo?: string; erro?: string };

const MOTIVOS_RECIBO_WHATSAPP: Record<string, string> = {
  desativado: 'envio desligado em Configurações → Notificações',
  cancelada: 'venda cancelada',
  sem_telefone: 'cliente sem telefone válido',
};

type VendasTabProps = {
  isSidebarCollapsed?: boolean;
  setSidebarCollapsed?: (collapsed: boolean) => void;
};

type PosPagamentoState = {
  metodo: Venda['metodo'];
  parcelas: number;
  detalhes: string;
  valorPago: number;
  status: Venda['status'];
  garantia: string;
  descontoGlobal: number;
  tipoDescontoGlobal: 'R$' | '%';
  pagamentos: PosPagamentoItem[];
};

type PosPagamentoItem = {
  id: string;
  metodo: Venda['metodo'];
  valor: number;
  parcelas: number;
};

const createPagamentoItem = (overrides: Partial<PosPagamentoItem> = {}): PosPagamentoItem => ({
  id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  metodo: 'dinheiro',
  valor: 0,
  parcelas: 1,
  ...overrides,
});

const POS_MODAL_CLOSE_MS = 220;
const SALE_SUCCESS_MS = 1350;
const SALE_EMOJIS = ['🎉', '🥳', '💰', '✨', '🚀', '🔥'];

/**
 * O aparelho conta como estoque disponível? (`Aparelho` é interface sem index
 * signature, por isso a conversão para o tipo do helper do ciclo.)
 */
const aparelhoNoEstoque = (a: Aparelho): boolean => estaNoEstoque(a as unknown as EstadoCicloAparelho);

/** A mudança no estoque já foi aplicada; só avisa que a trilha de auditoria ficou incompleta. */
function avisarAuditoriaPendente(
  resultado: { auditoriaRegistrada: boolean; erroAuditoria?: string },
  acao: string
) {
  if (resultado.auditoriaRegistrada) return;
  toast.warning(`${acao}, mas a auditoria do estoque não foi gravada inteira. Avise o suporte.`, {
    description: resultado.erroAuditoria,
  });
}

const createInitialPosPagamento = (garantia: string = textoGarantiaPadrao(undefined)): PosPagamentoState => ({
  metodo: 'dinheiro',
  parcelas: 1,
  detalhes: '',
  valorPago: 0,
  status: 'pago',
  garantia,
  descontoGlobal: 0,
  tipoDescontoGlobal: 'R$',
  pagamentos: [createPagamentoItem()],
});

export function VendasTab({ isSidebarCollapsed = false, setSidebarCollapsed }: VendasTabProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isVendasRoute = pathname === '/vendas';
  const { usuario } = useAuth();
  const { config } = useStoreConfig();
  // Garantia de Configurações: vem pronta na venda nova e pode ser alterada na hora.
  const garantiaPadrao = textoGarantiaPadrao(config?.garantiaDias);
  const { clientes, fetchClientes, criarCliente } = useClientes();
  const { aparelhos, fetchAparelhos, criarAparelho } = useAparelhos();
  const { tecnicos, fetchTecnicos } = useTecnicos();

  const [vendas, setVendas] = useState<Venda[]>([]);
  const [filtroCanal, setFiltroCanal] = useState<'varejo' | 'pendentes' | 'atacado' | 'todos'>('varejo');
  const [showVincularVendidoModal, setShowVincularVendidoModal] = useState(false);
  const [filtroBusca, setFiltroBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<string>('');
  const [filtroMetodo, setFiltroMetodo] = useState<string>('');
  const [filtroVendedor, setFiltroVendedor] = useState<string>('');
  // Abre filtrando só o mês corrente: com milhares de vendas, carregar tudo de
  // cara deixa a tabela pesada e enterra o que o lojista precisa ver no dia a dia.
  const [filtroPeriodo, setFiltroPeriodo] = useState<'mes' | 'todos'>('mes');
  const [filtroDataInicio, setFiltroDataInicio] = useState('');
  const [filtroDataFim, setFiltroDataFim] = useState('');
  const [ordenarPor, setOrdenarPor] = useState<'data' | 'cliente' | 'valor' | 'lucro' | 'status' | 'metodo'>('data');
  const [direcaoOrdenacao, setDirecaoOrdenacao] = useState<'asc' | 'desc'>('desc');
  const [mostrarFiltrosAvancados, setMostrarFiltrosAvancados] = useState(false);
  const [viewMode, setViewMode] = useState<'detailed' | 'compact'>('detailed');
  const [modoBalcao, setModoBalcao] = useState(false);
  const podeVerFinanceiro = canViewFinancials(usuario);
  const ocultarLucro = !podeVerFinanceiro || modoBalcao;
  const [loading, setLoading] = useState(true);
  const [showPOS, setShowPOS] = useState(false);
  const [closingPOS, setClosingPOS] = useState(false);
  const [showSaleCelebration, setShowSaleCelebration] = useState(false);
  const [savingVenda, setSavingVenda] = useState(false);
  const [showNovoCliente, setShowNovoCliente] = useState(false);
  const [showNovoAparelho, setShowNovoAparelho] = useState(false);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  // A câmera do PDV é uma instância só (o leitor usa um id fixo): o alvo diz para onde vai a leitura.
  const [scannerAlvo, setScannerAlvo] = useState<'item' | 'novoAparelho'>('item');
  const [codigoParaCadastro, setCodigoParaCadastro] = useState<{ valor: string; seq: number } | null>(null);
  const [cadastroRapidoInicial, setCadastroRapidoInicial] = useState<{ identificador?: string; modelo?: string } | null>(null);

  // Estados de Trade-In / Aparelho na Troca
  interface TradeInVendaInfo {
    avaliacaoId?: string;
    modelo: string;
    capacidade: string;
    valor: number;
    cor?: string;
    imei?: string;
    bateria?: number;
  }
  const [tradeInVenda, setTradeInVenda] = useState<TradeInVendaInfo | null>(null);
  const [showTradeInModal, setShowTradeInModal] = useState(false);
  const [avaliacoesUpgradeDisponiveis, setAvaliacoesUpgradeDisponiveis] = useState<any[]>([]);
  const [carregandoAvaliacoesTradeIn, setCarregandoAvaliacoesTradeIn] = useState(false);
  const [abaModalTradeIn, setAbaModalTradeIn] = useState<'avaliacoes' | 'manual'>('avaliacoes');

  // Formulário manual de Trade-In
  const [modeloTradeInManual, setModeloTradeInManual] = useState('iPhone 12');
  const [capacidadeTradeInManual, setCapacidadeTradeInManual] = useState('128GB');
  const [valorTradeInManual, setValorTradeInManual] = useState<number>(0);
  // 'volta': o vendedor só sabe quanto o cliente pagou além do aparelho; o valor da troca é calculado.
  const [modoTradeInManual, setModoTradeInManual] = useState<'valor' | 'volta'>('valor');
  // Modo Lite: o PDV abre só com cliente, vendedor, produto, preço e pagamento.
  const { isModoLite } = usePanelMode();
  const [pdvMaisOpcoes, setPdvMaisOpcoes] = useState(false);
  // QR Code do Pix para a chave da loja (Pix estático: a conferência do pagamento é no banco).
  const [pixNaTela, setPixNaTela] = useState<{ copiaECola: string; valor: number } | null>(null);
  const [voltaTradeInManual, setVoltaTradeInManual] = useState<number>(0);
  const [imeiTradeInManual, setImeiTradeInManual] = useState('');
  const [bateriaTradeInManual, setBateriaTradeInManual] = useState<number>(85);

  const carregarAvaliacoesParaTradeIn = async () => {
    try {
      setCarregandoAvaliacoesTradeIn(true);
      const targetLojaId = usuario?.lojaId || (usuario as any)?.loja_id;
      let q = supabase
        .from('avaliacoes_upgrade')
        .select('*')
        .in('status', ['pendente', 'em_negociacao', 'aprovado'])
        .order('created_at', { ascending: false });

      if (targetLojaId) {
        q = q.or(`loja_id.eq.${targetLojaId},loja_id.is.null`);
      }

      const { data, error } = await q;
      if (!error && data) {
        setAvaliacoesUpgradeDisponiveis(data);
      }
    } catch (e) {
      console.warn('Erro ao carregar avaliações para trade-in:', e);
    } finally {
      setCarregandoAvaliacoesTradeIn(false);
    }
  };

  const handleAbrirModalTradeIn = () => {
    carregarAvaliacoesParaTradeIn();
    setShowTradeInModal(true);
  };

  const aplicarTradeInNaVenda = (info: TradeInVendaInfo) => {
    setTradeInVenda(info);

    // A troca entra como forma de pagamento e, se o cliente paga o resto de uma forma só,
    // essa forma já passa a valer o que falta (total - troca).
    setPosPagamento((prev) => ({
      ...prev,
      pagamentos: aplicarTroca(prev.pagamentos, info.valor, totalFinal, createPagamentoItem({ metodo: 'trade_in' as any })),
    }));

    setShowTradeInModal(false);
    toast.success(
      info.valor > 0
        ? `Aparelho na troca (${info.modelo} ${info.capacidade}) aplicado! Entrada: R$ ${info.valor.toFixed(2)}`
        : `Aparelho na troca (${info.modelo} ${info.capacidade}) aplicado sem valor. Ele entra no estoque com custo pendente.`
    );
  };

  const selecionarAparelhoPorCodigo = (codeScanned: string) => {
    const codeClean = codeScanned.trim().toLowerCase();
    const aparelhoEncontrado = aparelhos.find(a => {
      const c1 = (a.codigo || '').trim().toLowerCase();
      const c2 = (a.imei || '').trim().toLowerCase();
      const c3 = (a.numeroSerie || '').trim().toLowerCase();
      const c4 = (a.id || '').trim().toLowerCase();
      const c5 = (getAparelhoCodigo(a) || '').trim().toLowerCase();
      return c1 === codeClean || c2 === codeClean || c3 === codeClean || c4 === codeClean || c5 === codeClean;
    });

    if (aparelhoEncontrado) {
      const custo = resolveAparelhoCusto(aparelhoEncontrado);
      setPosItem(prev => ({
        ...prev,
        aparelhoId: aparelhoEncontrado.id,
        descricao: `${aparelhoEncontrado.marca} ${aparelhoEncontrado.modelo}`,
        valorExibir: aparelhoEncontrado.preco || 0,
        valorInterno: custo
      }));
      toast.success(`📱 ${aparelhoEncontrado.modelo} selecionado para a venda!`);
    } else {
      toast.error(`Código "${codeScanned}" não encontrado no estoque.`, {
        duration: 8000,
        action: { label: 'Cadastrar agora', onClick: () => abrirCadastroRapido({ identificador: codeScanned.trim() }) },
      });
    }
  };
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [showImportarPedidoModal, setShowImportarPedidoModal] = useState(false);

  // Recibo em PDF no WhatsApp do cliente (Configurações → Notificações).
  const [reciboWhatsappAtivo, setReciboWhatsappAtivo] = useState(false);
  useEffect(() => {
    if (!usuario?.lojaId) return;
    let cancelado = false;
    fetch('/api/whatsapp/enviar-recibo', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelado) setReciboWhatsappAtivo(Boolean(j?.ativo));
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [usuario?.lojaId]);
  const [isClient, setIsClient] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);
  const [posOverlayRect, setPosOverlayRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState('');
  const [confirmDeletePassword, setConfirmDeletePassword] = useState('');
  const [deletingAllVendas, setDeletingAllVendas] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    const handleCustomAction = (e: any) => {
      const action = e.detail?.action;
      if (action === 'importar-pedido') {
        setShowImportarPedidoModal(true);
      } else if (action === 'nova-venda') {
        if (editingId) setEditingId(null);
        setShowPOS(true);
      } else if (action === 'vincular-vendido') {
        setShowVincularVendidoModal(true);
      } else if (action === 'focar-busca') {
        const input = document.querySelector('input[placeholder*="Buscar vendas"], input[placeholder*="Cliente"]') as HTMLInputElement;
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };
    window.addEventListener('phonecenter:action', handleCustomAction);
    return () => window.removeEventListener('phonecenter:action', handleCustomAction);
  }, [editingId]);

  const [showReenviarNotinhaPrompt, setShowReenviarNotinhaPrompt] = useState(false);
  const [vendaEditadaNotinha, setVendaEditadaNotinha] = useState<Venda | null>(null);
  const [vendaAnexosModal, setVendaAnexosModal] = useState<Venda | null>(null);
  const [textoPedido, setTextoPedido] = useState('');
  // Estados para o modal "Completar com Formulário" (preenche dados + envia recibo)
  const [showCompletarFormularioModal, setShowCompletarFormularioModal] = useState(false);
  const [vendaParaCompletarFormulario, setVendaParaCompletarFormulario] = useState<Venda | null>(null);
  const [textoFormularioPedido, setTextoFormularioPedido] = useState('');
  const [processandoFormulario, setProcessandoFormulario] = useState(false);
  const [processingAiText, setProcessingAiText] = useState(false);
  // Fotos da venda inteligente (etiqueta, caixa, tela Sobre), já reduzidas para envio.
  const [fotosVenda, setFotosVenda] = useState<string[]>([]);
  const [preparandoFotoVenda, setPreparandoFotoVenda] = useState(false);
  const [leituraFotoVenda, setLeituraFotoVenda] = useState<{ avisos: string[]; camposDaFoto: CampoDaFoto[] } | null>(null);
  const [showDadosFaltantesModal, setShowDadosFaltantesModal] = useState(false);
  const [aiParsedData, setAiParsedData] = useState<any>(null);
  const [selectedStockAparelhoId, setSelectedStockAparelhoId] = useState('');
  const [dadosFaltantesForm, setDadosFaltantesForm] = useState({
    clienteNome: '',
    clienteTelefone: '',
    clienteEmail: '',
    marca: 'Apple',
    modelo: '',
    capacidade: '128GB',
    cor: '',
    condicao: 'seminovo' as 'seminovo' | 'novo',
    imei: '',
    bateria: '',
    preco: '',
    custo: '',
    isUpgrade: false,
    tradeInMarca: 'Apple',
    tradeInModelo: '',
    tradeInCapacidade: '128GB',
    tradeInCor: '',
    tradeInImei: '',
    tradeInBateria: '',
    tradeInValor: '',
    tradeInEntrarNoEstoque: true,
    valorVolta: '',
    vendedor: '',
    formaPagamento: 'pix',
    pagamentos: [{ id: '1', metodo: 'pix', valor: '', parcelas: 1 }] as Array<{ id: string; metodo: string; valor: string; parcelas?: number }>,
    dataVenda: new Date().toISOString().slice(0, 10),
    observacoes: '',
  });
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const closePOSTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sidebarBeforePOSRef = useRef<boolean | null>(null);

  // Estados do PDV
  const formatForDatetimeLocal = (dateString?: string) => {
    const d = dateString ? new Date(dateString) : new Date();
    if (isNaN(d.getTime())) {
      const now = new Date();
      return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }
    const localISOTime = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return localISOTime;
  };

  const [posDados, setPosDados] = useState({
    tipoVenda: 'Venda',
    clienteId: '',
    clienteNome: '',
    vendedor: '',
    tipoEntrega: 'Retirada',
    dataVenda: formatForDatetimeLocal(),
  });

  const [posItem, setPosItem] = useState<Partial<VendaItem>>({
    quantidade: 1,
    valorInterno: 0,
    valorExibir: 0,
    desconto: 0,
    tipoDesconto: 'R$',
    observacao: ''
  });

  const [carrinho, setCart] = useState<VendaItem[]>([]);
  const [posPagamento, setPosPagamento] = useState<PosPagamentoState>(() => createInitialPosPagamento());
  const [vendaRegistroParaEditar, setVendaRegistroParaEditar] = useState<VendaEditavelData | null>(null);
  const [vendaParaDesfazer, setVendaParaDesfazer] = useState<Venda | null>(null);
  const [desfazendoVenda, setDesfazendoVenda] = useState(false);
  const [vendaParaExcluirCancelada, setVendaParaExcluirCancelada] = useState<Venda | null>(null);
  const [excluindoVendaCancelada, setExcluindoVendaCancelada] = useState(false);
  const [vendaParaDescancelar, setVendaParaDescancelar] = useState<Venda | null>(null);
  const [descancelandoVenda, setDescancelandoVenda] = useState(false);

  const formatCurrencyField = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  };

  const parseCurrencyField = (rawValue: string) => {
    const digits = rawValue.replace(/\D/g, '');
    if (!digits) return 0;
    return Number(digits) / 100;
  };

  // Estados legados para compatibilidade (se necessário) ou removidos
  /* const [formData, setFormData] = useState({
    aparelhoId: '',
    aparelhoDescricao: '',
    valor: 0,
    custo: 0,
    dataPagamento: new Date().toISOString().split('T')[0],
    status: 'pago' as const,
    metodo: 'dinheiro' as const,
    descricao: '',
    garantia: '90 dias',
  }); */

  // Estados para formulários rápidos
  const [novoClienteData, setNovoClienteData] = useState({ nome: '', email: '', telefone: '', cpf: '' });

  const isTypingField = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
  };

  const resolveAparelhoCusto = (aparelho?: Aparelho | null) => {
    // Sem custo registrado, o preço de atacado é o custo (src/lib/estoque/precificacao.ts).
    return custoEfetivo(aparelho as any);
  };

  const clearPosTimers = () => {
    if (closePOSTimerRef.current) {
      clearTimeout(closePOSTimerRef.current);
      closePOSTimerRef.current = null;
    }
    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  };

  // A configuração da loja carrega depois do primeiro render: atualiza a garantia da venda
  // nova só se ela ainda estiver no padrão anterior (ninguém mexeu no campo).
  const garantiaPadraoAplicadaRef = useRef(textoGarantiaPadrao(undefined));
  useEffect(() => {
    const anterior = garantiaPadraoAplicadaRef.current;
    garantiaPadraoAplicadaRef.current = garantiaPadrao;
    if (editingId || anterior === garantiaPadrao) return;
    setPosPagamento((atual) => (atual.garantia === anterior ? { ...atual, garantia: garantiaPadrao } : atual));
  }, [garantiaPadrao, editingId]);

  const openPOSModal = () => {
    clearPosTimers();
    setClosingPOS(false);
    setShowSaleCelebration(false);
    setShowPOS(true);
  };

  const closePOSModal = (options?: { reset?: boolean }) => {
    const shouldReset = options?.reset ?? true;
    if (!showPOS) return;

    clearPosTimers();
    setClosingPOS(true);

    closePOSTimerRef.current = setTimeout(() => {
      setClosingPOS(false);
      setShowPOS(false);
      setShowSaleCelebration(false);
      if (shouldReset) resetPOS();
    }, POS_MODAL_CLOSE_MS);
  };

  const playSaleSuccessSound = () => {
    if (typeof window === 'undefined') return;

    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const audioContext = new AudioContextClass();
    const now = audioContext.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      oscillator.type = index % 2 === 0 ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(frequency, now + index * 0.06);
      gainNode.gain.setValueAtTime(0.0001, now + index * 0.06);
      gainNode.gain.exponentialRampToValueAtTime(0.09, now + index * 0.06 + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.06 + 0.24);
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      oscillator.start(now + index * 0.06);
      oscillator.stop(now + index * 0.06 + 0.28);
    });

    setTimeout(() => {
      void audioContext.close().catch(() => undefined);
    }, 700);
  };

  const handleShortcutFinalize = () => {
    if (showPOS && !closingPOS) handleFinalizarVenda();
  };

  // Atalhos do PDV. O handler é refeito a cada render (via ref) para nunca usar carrinho,
  // cliente e pagamentos de um render antigo. Esc fecha só o que está por cima e Enter
  // com um popup aberto nunca finaliza a venda.
  const atalhosPdvRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const ultimaTeclaPdvRef = useRef(0);
  const enterLiberadoApartirDeRef = useRef(0);
  atalhosPdvRef.current = (event: KeyboardEvent) => {
    if (!showPOS && !showNovoCliente && !showNovoAparelho && !showImportarPedidoModal) return;
    const subModalAberto = showNovoCliente || showNovoAparelho || showImportarPedidoModal || showBarcodeScanner;

    if (event.key === 'Escape') {
      if (showBarcodeScanner) {
        event.preventDefault();
        setShowBarcodeScanner(false);
        setScannerAlvo('item');
        return;
      }
      // O cadastro rápido trata o próprio Esc (pede confirmação se houver dados).
      if (showNovoAparelho) return;
      event.preventDefault();
      if (showImportarPedidoModal) {
        setShowImportarPedidoModal(false);
        return;
      }
      if (showCompletarFormularioModal && !processandoFormulario) {
        setShowCompletarFormularioModal(false);
        return;
      }
      if (showNovoCliente) {
        setShowNovoCliente(false);
        return;
      }
      if (showPOS) closePOSModal();
      return;
    }

    if (event.key === 'F4' && showPOS && !subModalAberto) {
      event.preventDefault();
      abrirCadastroRapido();
      return;
    }

    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      ultimaTeclaPdvRef.current = Date.now();
      return;
    }

    // Enter só finaliza quando é intencional: sem modificador nem repetição, fora de campos e
    // botões, e não colado em outras teclas (o leitor USB digita o código e manda Enter) nem
    // logo depois de fechar um popup (o foco cai no body).
    const alvoInterativo =
      event.target instanceof Element && Boolean(event.target.closest('button, a, [role="button"], [role="dialog"]'));
    const agora = Date.now();
    if (
      showPOS &&
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.repeat &&
      !subModalAberto &&
      !isTypingField(event.target) &&
      !alvoInterativo &&
      agora - ultimaTeclaPdvRef.current > 300 &&
      agora > enterLiberadoApartirDeRef.current
    ) {
      event.preventDefault();
      handleShortcutFinalize();
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => atalhosPdvRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!showPOS) return;

    const previousBodyOverflow = document.body.style.overflow;
    const previousBodyTouchAction = document.body.style.touchAction;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.body.style.touchAction = previousBodyTouchAction;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [showPOS]);

  useEffect(() => {
    setIsClient(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia('(min-width: 768px)');
    const syncViewport = () => setIsDesktopViewport(mediaQuery.matches);

    syncViewport();
    mediaQuery.addEventListener('change', syncViewport);

    return () => mediaQuery.removeEventListener('change', syncViewport);
  }, []);

  useEffect(() => {
    if (!setSidebarCollapsed || typeof window === 'undefined') return;
    if (!window.matchMedia('(min-width: 768px)').matches) return;

    if (showPOS) {
      sidebarBeforePOSRef.current = isSidebarCollapsed;
      if (!isSidebarCollapsed) {
        setSidebarCollapsed(true);
      }
      return;
    }

    if (sidebarBeforePOSRef.current === false) {
      setSidebarCollapsed(false);
      sidebarBeforePOSRef.current = null;
    }
  }, [showPOS, isSidebarCollapsed, setSidebarCollapsed]);

  useEffect(() => () => clearPosTimers(), []);

  useEffect(() => {
    if (!isDesktopViewport || typeof window === 'undefined') {
      setPosOverlayRect(null);
      return;
    }

    if (!showPOS && !closingPOS) {
      setPosOverlayRect(null);
      return;
    }

    const syncOverlayRect = () => {
      const main = document.querySelector('main');
      if (!(main instanceof HTMLElement)) {
        setPosOverlayRect(null);
        return;
      }

      const rect = main.getBoundingClientRect();
      if (rect.width < 280 || rect.height < 280) {
        setPosOverlayRect(null);
        return;
      }

      setPosOverlayRect({
        top: Math.round(rect.top),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
    };

    syncOverlayRect();

    const main = document.querySelector('main');
    const observer = main instanceof HTMLElement && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(syncOverlayRect)
      : null;

    if (main instanceof HTMLElement && observer) {
      observer.observe(main);
    }

    window.addEventListener('resize', syncOverlayRect);

    return () => {
      window.removeEventListener('resize', syncOverlayRect);
      observer?.disconnect();
    };
  }, [isDesktopViewport, showPOS, closingPOS, isSidebarCollapsed]);

  const posOverlayManualStyle: React.CSSProperties | undefined =
    isDesktopViewport && posOverlayRect
      ? {
          top: `${posOverlayRect.top}px`,
          left: `${posOverlayRect.left}px`,
          width: `${posOverlayRect.width}px`,
          height: `${posOverlayRect.height}px`,
          right: 'auto',
          bottom: 'auto',
        }
      : undefined;

  useEffect(() => {
    carregarVendas();
    fetchClientes();
    fetchAparelhos();
    fetchTecnicos();
  }, [usuario?.lojaId, (usuario as any)?.loja_id]);

  useEffect(() => {
    if (!isClient || !isVendasRoute) return;

    const nextParams = new URLSearchParams(searchParams.toString());

    let panelParam: string | null = null;
    if (showDeleteAllModal) panelParam = 'delete-all';
    else if (showPOS || closingPOS) panelParam = 'pos';

    if (panelParam) nextParams.set('panel', panelParam);
    else nextParams.delete('panel');

    if (panelParam === 'pos') {
      if (showNovoCliente) nextParams.set('modal', 'novo-cliente');
      else if (showNovoAparelho) nextParams.set('modal', 'novo-aparelho');
      else nextParams.delete('modal');
    } else {
      nextParams.delete('modal');
    }

    const currentQuery = searchParams.toString();
    let actionParam: string | null = null;

    if (showPOS) {
      actionParam = 'pdv';
    } else if (showNovoCliente) {
      actionParam = 'novo-cliente';
    } else if (showNovoAparelho) {
      actionParam = 'novo-aparelho';
    } else if (showBarcodeScanner) {
      actionParam = 'barcode-scanner';
    } else if (showImportarPedidoModal) {
      actionParam = 'importar-pedido';
    } else if (showDeleteAllModal) {
      actionParam = 'excluir-todas-vendas';
    } else if (editingId) {
      actionParam = 'editar-venda';
    }

    if (mostrarFiltrosAvancados) {
      panelParam = 'filtros-avancados';
    }

    if (panelParam) {
      nextParams.set('painel', panelParam);
    } else {
      nextParams.delete('painel');
    }

    if (actionParam) {
      nextParams.set('acao', actionParam);
    } else {
      nextParams.delete('acao');
    }

    const currentUrl = `${pathname}?${searchParams.toString()}`;
    const nextQuery = nextParams.toString();
    const nextUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;

    if (currentUrl !== nextUrl && typeof window !== 'undefined') {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [
    isClient,
    isVendasRoute,
    pathname,
    searchParams,
    editingId,
    mostrarFiltrosAvancados,
    showBarcodeScanner,
    showDeleteAllModal,
    showNovoAparelho,
    showNovoCliente,
    showPOS,
    showImportarPedidoModal,
  ]);

  // O PostgREST devolve no máximo 1000 linhas por requisição. Sem paginar, uma
  // loja com mais de 1000 vendas simplesmente não via as excedentes.
  const TAMANHO_PAGINA_VENDAS = 1000;

  const buscarTodasVendasPaginado = async (aplicarFiltroLoja: boolean, targetLojaId?: string) => {
    const todas: Venda[] = [];

    for (let pagina = 0; ; pagina += 1) {
      let query = supabase
        .from('vendas')
        .select('*')
        .order('dataPagamento', { ascending: false })
        // Desempate: vendas com a mesma data podiam pular ou repetir entre páginas.
        .order('id')
        .range(pagina * TAMANHO_PAGINA_VENDAS, (pagina + 1) * TAMANHO_PAGINA_VENDAS - 1);

      if (aplicarFiltroLoja && targetLojaId) {
        query = query.or(`loja_id.eq.${targetLojaId},loja_id.is.null`);
      }

      const { data, error } = await query;
      if (error) throw error;

      const lote = data || [];
      todas.push(...lote);

      if (lote.length < TAMANHO_PAGINA_VENDAS) break;
    }

    return todas;
  };

  const carregarVendas = async () => {
    const targetLojaId = usuario?.lojaId || (usuario as any)?.loja_id;
    try {
      setLoading(true);
      try {
        setVendas(await buscarTodasVendasPaginado(true, targetLojaId));
      } catch (error) {
        console.warn('Filtro por loja_id falhou em vendas, buscando sem filtro:', error);
        setVendas(await buscarTodasVendasPaginado(false));
      }
    } catch (error) {
      console.error('Erro ao carregar vendas:', error);
    } finally {
      setLoading(false);
    }
  };

  const aplicarVendaAI = async (parsedData: any) => {
    try {
      toast.info('⚡ Finalizando venda e registrando e-mail...');

      // 1. Garantir e atualizar Cliente com E-mail, CPF e Data de Nascimento
      let clienteIdFinal = '';
      let clienteNomeFinal = parsedData.cliente?.nome || 'Cliente Consumidor';
      let clienteObj: Cliente | null = null;
      const emailFinal = parsedData.cliente?.email && parsedData.cliente.email !== '' ? parsedData.cliente.email : 'sem@email.com';
      const cpfFinal = parsedData.cliente?.cpf || '';
      const nascFinal = parsedData.cliente?.dataNascimento || parsedData.cliente?.data_nascimento || '';
      
      if (parsedData.cliente?.nome || parsedData.cliente?.email) {
        const clienteExistente = clientes.find(c => 
          (parsedData.cliente?.email && c.email && c.email.toLowerCase() === parsedData.cliente.email.toLowerCase()) ||
          (parsedData.cliente?.nome && c.nome.toLowerCase() === parsedData.cliente.nome.toLowerCase()) ||
          (parsedData.cliente?.telefone && c.telefone.replace(/\D/g, '') === parsedData.cliente.telefone.replace(/\D/g, ''))
        );

        if (clienteExistente) {
          clienteIdFinal = clienteExistente.id;
          clienteNomeFinal = clienteExistente.nome;
          clienteObj = clienteExistente;

          const clientUpdates: Record<string, any> = {};
          if (emailFinal !== 'sem@email.com' && (!clienteExistente.email || clienteExistente.email === 'sem@email.com')) {
            clientUpdates.email = emailFinal;
          }
          if (cpfFinal && (!clienteExistente.cpf || clienteExistente.cpf === '')) {
            clientUpdates.cpf = cpfFinal;
          }
          if (nascFinal && (!(clienteExistente as any).data_nascimento || (clienteExistente as any).data_nascimento === '')) {
            clientUpdates.data_nascimento = nascFinal;
          }

          if (Object.keys(clientUpdates).length > 0) {
            await supabase.from('clientes').update(clientUpdates).eq('id', clienteExistente.id);
            clienteObj = { ...clienteExistente, ...clientUpdates };
            await fetchClientes();
          }
        } else {
          const clientPayload: Record<string, any> = {
            nome: parsedData.cliente?.nome || 'Cliente Consumidor',
            telefone: parsedData.cliente?.telefone || '00000000000',
            email: emailFinal,
            cpf: cpfFinal,
            data_nascimento: nascFinal,
            loja_id: usuario?.lojaId || null
          };
          Object.keys(clientPayload).forEach(k => {
            if (clientPayload[k] === '' || clientPayload[k] === null) delete clientPayload[k];
          });

          const { data: novoCli, error: errCli } = await supabase
            .from('clientes')
            .insert([clientPayload])
            .select()
            .maybeSingle();

          if (errCli) {
            delete clientPayload.cpf;
            delete clientPayload.data_nascimento;
            const { data: retryCli } = await supabase
              .from('clientes')
              .insert([clientPayload])
              .select()
              .maybeSingle();
            if (retryCli) {
              clienteIdFinal = retryCli.id;
              clienteNomeFinal = retryCli.nome;
              clienteObj = retryCli as Cliente;
              await fetchClientes();
            }
          } else if (novoCli) {
            clienteIdFinal = novoCli.id;
            clienteNomeFinal = novoCli.nome;
            clienteObj = novoCli as Cliente;
            await fetchClientes();
          }
        }
      }

      // 2. Garantir Aparelho
      let aparelhoFinal: Aparelho | null = null;

      if (selectedStockAparelhoId) {
        const apCandidato = aparelhos.find(a => a.id === selectedStockAparelhoId) || null;
        if (apCandidato) {
          const modVenda = (parsedData.aparelho?.modelo || '').toLowerCase();
          const modEstoque = (apCandidato.modelo || '').toLowerCase();
          const eIncompativel = Boolean(
            modVenda &&
              ((modVenda.includes('poco') && !modEstoque.includes('poco')) ||
                (modVenda.includes('redmi') && !modEstoque.includes('redmi')) ||
                (modVenda.includes('galaxy') && !modEstoque.includes('galaxy')) ||
                (modVenda.includes('motorola') && !modEstoque.includes('motorola') && !modEstoque.includes('moto')) ||
                (modVenda.includes('iphone') && !modEstoque.includes('iphone')))
          );

          if (!eIncompativel) {
            aparelhoFinal = apCandidato;
          } else {
            console.warn(`[VendasTab] selectedStockAparelhoId ignorado: estoque=${apCandidato.modelo} vs form=${parsedData.aparelho?.modelo}`);
          }
        }
      }

      if (!aparelhoFinal && parsedData.aparelho?.modelo) {
        const disponiveis = aparelhos;
        // IMEI informado só casa com esse IMEI; sem IMEI, só com um único candidato. Antes
        // qualquer aparelho do mesmo modelo servia, e a venda levava outro 17 Pro Max.
        const escolha = escolherAparelhoParaVendaIA<Aparelho>({ aparelhos: disponiveis, ...parsedData.aparelho });
        if (escolha.tipo === 'estoque') aparelhoFinal = escolha.aparelho;
        if (escolha.tipo === 'ambiguo') {
          throw new Error(
            `Há ${escolha.candidatos.length} aparelhos "${parsedData.aparelho.modelo}" no estoque que servem para esta venda. ` +
              'Coloque o IMEI no texto ou escolha o aparelho na tela de dados. Nada foi gravado.'
          );
        }
      }

      if (!aparelhoFinal && parsedData.aparelho?.modelo) {
        const uniqueId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ap_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const apPayload: Record<string, any> = {
          id: uniqueId,
          marca: parsedData.aparelho.marca || 'Apple',
          modelo: parsedData.aparelho.modelo,
          capacidade: parsedData.aparelho.capacidade || '128GB',
          cor: parsedData.aparelho.cor || '',
          imei: parsedData.aparelho.imei || '',
          preco: Number(parsedData.aparelho.preco || parsedData.valorTotal || 0),
          custo: Number(parsedData.aparelho.custo || 0),
          condicao: parsedData.aparelho.condicao || 'seminovo',
          ...(Number(parsedData.aparelho.saudeBateria) > 0 ? { saude_bateria: String(Number(parsedData.aparelho.saudeBateria)) } : {}),
          ativo: true,
          status: 'disponivel',
          loja_id: usuario?.lojaId || null
        };

        const { data: novoAp, error: errAp } = await supabase
          .from('aparelhos') // estoque-guard: auditado
          .insert([apPayload])
          .select()
          .maybeSingle();

        let aparelhoCriado: Aparelho | null = null;
        if (errAp) {
          delete apPayload.saude_bateria;
          delete apPayload.codigo;
          const { data: retryAp } = await supabase
            .from('aparelhos') // estoque-guard: auditado
            .insert([apPayload])
            .select()
            .maybeSingle();
          if (retryAp) aparelhoCriado = retryAp as Aparelho;
        } else if (novoAp) {
          aparelhoCriado = novoAp as Aparelho;
        }

        if (aparelhoCriado) {
          aparelhoFinal = aparelhoCriado;
          // Entrada registrada antes da baixa, para a trilha mostrar cadastro -> venda.
          const entrada = await registrarEntradaEstoque(supabase, {
            aparelhos: [aparelhoCriado as unknown as EstadoCicloAparelho],
            origem: 'venda',
            lojaId: usuario?.lojaId || null,
            usuarioId: usuario?.id || null,
            usuarioNome: usuario?.nome || null,
            observacao: 'Cadastrado automaticamente pela venda gerada por IA.',
          });
          avisarAuditoriaPendente(entrada, 'Aparelho cadastrado');
          await fetchAparelhos();
        }
      }

      const valorVenda = Number(parsedData.valorTotal || parsedData.aparelho?.preco || 0);
      const custoVenda = Number(parsedData.aparelho?.custo || custoEfetivo(aparelhoFinal as any) || 0);
      const METODOS_VENDA: Venda['metodo'][] = ['dinheiro', 'cartao_credito', 'cartao_debito', 'pix', 'boleto', 'fiado', 'trade_in'];
      const metodoPgto: Venda['metodo'] = METODOS_VENDA.includes(parsedData.formaPagamento as Venda['metodo'])
        ? (parsedData.formaPagamento as Venda['metodo'])
        : 'dinheiro';

      // Tratamento Inteligente de Upgrade / Trade-In
      const isUpgrade = Boolean(parsedData.isUpgrade || (parsedData.tradeIn && parsedData.tradeIn.modelo));
      const tradeInBruto = isUpgrade ? parsedData.tradeIn : null;
      const tradeInEntrarNoEstoque = parsedData.tradeInEntrarNoEstoque !== false && parsedData.tradeIn?.entrarNoEstoque !== false;
      const valorEntradaTroca = tradeInBruto ? Number(tradeInBruto.valor || parsedData.valorEntradaTroca || 0) : 0;
      const valorVolta = isUpgrade && valorEntradaTroca > 0
        ? (parsedData.valorVolta ? Number(parsedData.valorVolta) : Math.max(0, valorVenda - valorEntradaTroca))
        : valorVenda;

      const tradeInPayload = isUpgrade && tradeInBruto?.modelo
        ? {
            marca: tradeInBruto.marca || (/iphone|ipad|apple/i.test(tradeInBruto.modelo) ? 'Apple' : null),
            modelo: tradeInBruto.modelo,
            capacidade: tradeInBruto.capacidade || null,
            cor: tradeInBruto.cor || null,
            imei: tradeInBruto.imei || null,
            saude_bateria: tradeInBruto.bateria ? `${tradeInBruto.bateria}%` : (tradeInBruto.saude_bateria || null),
            condicao: 'seminovo',
            custo: valorEntradaTroca,
            preco: Math.round(valorEntradaTroca * 1.3),
            precoAtacado: Math.round(valorEntradaTroca * 1.15),
            preco_atacado: Math.round(valorEntradaTroca * 1.15),
            observacoes: `Recebido como troca (trade-in) no PDV de ${clienteNomeFinal || 'cliente'}${tradeInEntrarNoEstoque ? '' : ' (não entrou no estoque)'}`,
            entrarNoEstoque: tradeInEntrarNoEstoque,
          }
        : null;

      // Montagem flexível dos pagamentos da venda (suporta múltiplas formas: Pix + Cartão, Dinheiro, etc.)
      let pagamentosVenda: Array<{ id: string; metodo: any; valor: number; parcelas?: number }> = [];

      if (Array.isArray(parsedData.pagamentos) && parsedData.pagamentos.length > 0) {
        const pagsUsuario = parsedData.pagamentos
          .map((p: any, idx: number) => ({
            id: p.id || (Date.now() + idx).toString(),
            metodo: p.metodo || 'pix',
            valor: Number(p.valor || 0),
            parcelas: Number(p.parcelas) || 1
          }))
          .filter((p: any) => p.valor > 0);

        if (isUpgrade && valorEntradaTroca > 0) {
          pagamentosVenda = [
            { id: Date.now().toString(), metodo: 'trade_in', valor: valorEntradaTroca, parcelas: 1 },
            ...pagsUsuario
          ];
        } else {
          pagamentosVenda = pagsUsuario;
        }
      }

      if (pagamentosVenda.length === 0) {
        pagamentosVenda = isUpgrade && valorEntradaTroca > 0
          ? [
              { id: Date.now().toString(), metodo: 'trade_in' as const, valor: valorEntradaTroca, parcelas: 1 },
              { id: (Date.now() + 1).toString(), metodo: metodoPgto, valor: valorVolta, parcelas: 1 }
            ]
          : [{ id: Date.now().toString(), metodo: metodoPgto, valor: valorVenda, parcelas: 1 }];
      }

      const formasCliente = pagamentosVenda.filter(p => p.metodo !== 'trade_in');
      const metodoPrincipal: Venda['metodo'] = formasCliente.length > 0 && METODOS_VENDA.includes(formasCliente[0].metodo)
        ? (formasCliente[0].metodo as Venda['metodo'])
        : metodoPgto;

      const condicaoTexto = (parsedData.aparelho?.condicao || aparelhoFinal?.condicao) === 'novo' ? 'Lacrado' : 'Seminovo';
      const cartItem: VendaItem = {
        id: Date.now().toString(),
        aparelhoId: aparelhoFinal?.id,
        descricao: `${parsedData.aparelho?.marca || 'Aparelho'} ${parsedData.aparelho?.modelo || ''} ${parsedData.aparelho?.capacidade || ''} ${parsedData.aparelho?.cor || ''} (${condicaoTexto})`.trim(),
        quantidade: 1,
        valorInterno: custoVenda,
        valorExibir: valorVenda,
        desconto: 0,
        tipoDesconto: 'R$',
        total: valorVenda,
        observacao: parsedData.observacoes || (parsedData.aparelho?.imei ? `IMEI: ${parsedData.aparelho.imei}` : '')
      };

      const dataPagamentoIso = obterDataHoraVenda(parsedData.dataVenda);

      const lucroVenda = valorVenda - custoVenda;
      const percentualLucro = valorVenda > 0 ? (lucroVenda / valorVenda) * 100 : 0;

      // 3. Inserir e FINALIZAR A VENDA DIRETO no banco de dados!
      const descricaoVenda = isUpgrade && tradeInPayload
        ? `Upgrade: Venda ${cartItem.descricao} (Entrada ${tradeInPayload.modelo} ${tradeInPayload.capacidade || ''} R$ ${valorEntradaTroca.toFixed(2)} + Volta R$ ${valorVolta.toFixed(2)})`
        : `Venda Gerada por IA - ${cartItem.descricao}`;

      const vendaPayload = {
        clienteId: clienteIdFinal || null,
        clienteNome: clienteNomeFinal,
        vendedor: parsedData.vendedor || posDados.vendedor || 'Sistema IA',
        tipoEntrega: 'Retirada',
        itens: [cartItem],
        valor: valorVenda,
        custo: custoVenda,
        lucro: lucroVenda,
        percentualLucro,
        dataPagamento: dataPagamentoIso,
        status: 'pago',
        metodo: metodoPrincipal,
        descricao: descricaoVenda,
        garantia: `${config?.garantiaDias || 90} dias`,
        descontoTotal: 0,
        pagamentos: pagamentosVenda,
        tradeIn: tradeInPayload,
        trade_in: tradeInPayload,
        valorEntradaTroca: valorEntradaTroca > 0 ? valorEntradaTroca : null,
        valorVolta: isUpgrade ? valorVolta : null,
        loja_id: usuario?.lojaId || null
      };

      // 4. Venda, baixa do aparelho vendido e cadastro do aparelho da troca numa transação só.
      const aparelhoJaForaDoEstoque =
        aparelhoFinal?.id && !estaNoEstoque(aparelhoFinal as unknown as EstadoCicloAparelho) ? [aparelhoFinal.id] : [];
      const resultadoVendaIA = await registrarVendaAtomica(supabase, {
        venda: vendaPayload,
        aparelhoIds: aparelhoFinal?.id ? [aparelhoFinal.id] : [],
        permitirForaDoEstoque: aparelhoJaForaDoEstoque,
        tradeIn: (isUpgrade && tradeInEntrarNoEstoque) ? tradeInPayload : null,
        origem: 'venda',
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: isUpgrade
          ? `Venda com Upgrade (Troca de ${tradeInPayload?.modelo}${tradeInEntrarNoEstoque ? '' : ' - não adicionado ao estoque'})`
          : 'Venda gerada por IA',
      });
      const vendaCriada: any = resultadoVendaIA.venda;
      if (aparelhoFinal?.id || resultadoVendaIA.tradeInId) await fetchAparelhos();
      if (resultadoVendaIA.upgradePendenteId) toast.success('Upgrade enviado para conferência.');
      else if (resultadoVendaIA.tradeInId && tradeInPayload) {
        toast.success(`Aparelho da troca (${tradeInPayload.modelo}) entrou no estoque.`);
      } else if (isUpgrade && !tradeInEntrarNoEstoque && tradeInPayload) {
        toast.info(`Abatimento da troca (${tradeInPayload.modelo}) aplicado (aparelho não cadastrado no estoque).`);
      }

      await carregarVendas();
      setShowSaleCelebration(true);
      playSaleSuccessSound();

      // 5. Disparar e-mail de recibo pro cliente se houver e-mail válido
      if (clienteObj && clienteObj.email && clienteObj.email !== 'sem@email.com') {
        const emailEnviado = await dispararEmailReciboComPdf(vendaCriada, clienteObj);
        if (emailEnviado) {
          toast.success(`🚀 Venda finalizada! Recibo enviado para ${clienteObj.email}`);
        } else {
          toast.success('🚀 Venda finalizada com sucesso! (Erro ao disparar e-mail)');
        }
      } else {
        toast.success('🚀 Venda finalizada com sucesso!');
      }

      // 6. Gerar Notinha / Recibo A4 automaticamente
      handleGerarReciboA4(vendaCriada);
      void enviarReciboWhatsApp(vendaCriada, clienteObj);
    } catch (err: any) {
      console.error('Erro ao aplicar venda por IA:', err);
      toast.error(err.message || 'Erro ao finalizar venda por IA');
    } finally {
      setSelectedStockAparelhoId('');
      setProcessingAiText(false);
    }
  };

  const adicionarFotosVenda = async (arquivos: File[]) => {
    const imagens = arquivos.filter((arquivo) => arquivo.type.startsWith('image/'));
    if (!imagens.length) return;
    const vagas = MAX_FOTOS_VENDA - fotosVenda.length;
    if (vagas <= 0) {
      toast.error(`Até ${MAX_FOTOS_VENDA} fotos por venda.`);
      return;
    }
    if (imagens.length > vagas) toast.info(`Só cabem mais ${vagas} foto(s); usei as primeiras.`);
    setPreparandoFotoVenda(true);
    try {
      const reduzidas = await Promise.all(imagens.slice(0, vagas).map((imagem) => reduzirImagemParaEnvio(imagem)));
      setFotosVenda((atuais) => [...atuais, ...reduzidas].slice(0, MAX_FOTOS_VENDA));
    } catch {
      toast.error('Não consegui abrir essa imagem. Tente outra foto.');
    } finally {
      setPreparandoFotoVenda(false);
    }
  };

  /** Selo no campo da revisão que veio da foto (some quando um aparelho do estoque é escolhido). */
  const seloDaFoto = (campo: CampoDaFoto) =>
    !selectedStockAparelhoId && leituraFotoVenda?.camposDaFoto.includes(campo) ? (
      <span className="ml-1 text-sky-400 text-[10px] font-mono">📷 DA FOTO</span>
    ) : null;

  const handleProcessarTextoVenda = async () => {
    if (!textoPedido.trim() && fotosVenda.length === 0) {
      toast.error('Cole o texto da venda ou adicione uma foto do aparelho.');
      return;
    }
    if (preparandoFotoVenda) {
      toast.info('Aguarde a foto terminar de carregar.');
      return;
    }

    setProcessingAiText(true);
    try {
      const res = await fetch('/api/ai/parse-venda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: textoPedido, imagens: fotosVenda }),
      });

      const result = await res.json();
      if (!res.ok || !result.ok) {
        throw new Error(result.error || 'Falha ao ler o texto com a IA.');
      }

      const parsed = result.data;
      const leituraFotos = result.fotos as { avisos: string[]; camposDaFoto: CampoDaFoto[]; imeis: string[] } | null;
      setShowImportarPedidoModal(false);
      // As fotos foram para a revisão; não podem ir junto na próxima venda.
      setFotosVenda([]);
      setLeituraFotoVenda(leituraFotos ? { avisos: leituraFotos.avisos, camposDaFoto: leituraFotos.camposDaFoto } : null);

      const faltantes = parsed.camposFaltantes || [];

      // Tenta encontrar e pré-selecionar o aparelho do estoque por Código/ID, IMEI ou Modelo
      let matchedStockId = '';
      const disponiveis = aparelhos;
      const codAi = String(parsed.aparelho?.codigo || '').toLowerCase().replace(/\D/g, '');
      if (codAi) {
        const apMatch = disponiveis.find(a => getAparelhoCodigo(a).includes(codAi));
        if (apMatch) matchedStockId = apMatch.id;
      }
      if (!matchedStockId && (parsed.aparelho?.imei || parsed.aparelho?.modelo)) {
        // Mesma regra da finalização: nunca pré-seleciona outro aparelho só pelo modelo.
        const escolha = escolherAparelhoParaVendaIA<Aparelho>({ aparelhos: disponiveis, ...parsed.aparelho });
        if (escolha.tipo === 'estoque') matchedStockId = escolha.aparelho.id;
      }
      // A foto pode trazer IMEI 1 e IMEI 2; o estoque pode ter qualquer um dos dois.
      for (const imei of leituraFotos?.imeis ?? []) {
        if (matchedStockId) break;
        const escolha = escolherAparelhoParaVendaIA<Aparelho>({ aparelhos: disponiveis, ...parsed.aparelho, imei });
        if (escolha.tipo === 'estoque') {
          matchedStockId = escolha.aparelho.id;
          parsed.aparelho.imei = imei;
        }
      }

      // Leitura de foto e vendas com Upgrade sempre passam pela revisão para conferência do lojista.
      if (faltantes.length > 0 || leituraFotos || parsed.isUpgrade) {
        setAiParsedData(parsed);
        const apPreSel = matchedStockId ? disponiveis.find(a => a.id === matchedStockId) : null;
        const isUp = Boolean(parsed.isUpgrade || (parsed.tradeIn && parsed.tradeIn.modelo));
        const vTot = apPreSel ? Number(apPreSel.preco) : parsed.aparelho?.preco ? Number(parsed.aparelho.preco) : parsed.valorTotal ? Number(parsed.valorTotal) : 0;
        const vEntrada = parsed.tradeIn?.valor ? Number(parsed.tradeIn.valor) : parsed.valorEntradaTroca ? Number(parsed.valorEntradaTroca) : 0;
        const vVoltaCalc = parsed.valorVolta ? Number(parsed.valorVolta) : (vTot > 0 && vEntrada > 0 ? Math.max(0, vTot - vEntrada) : vTot);

        const pagamentosIniciais: Array<{ id: string; metodo: string; valor: string; parcelas?: number }> =
          Array.isArray(parsed.pagamentos) && parsed.pagamentos.length > 0
            ? parsed.pagamentos.map((p: any, idx: number) => ({
                id: String(idx + 1),
                metodo: p.metodo || p.forma || 'pix',
                valor: p.valor !== undefined && p.valor !== null ? String(p.valor) : '',
                parcelas: Number(p.parcelas) || 1,
              }))
            : [
                {
                  id: '1',
                  metodo: parsed.formaPagamento || 'pix',
                  valor: vVoltaCalc > 0 ? String(vVoltaCalc) : (vTot > 0 ? String(vTot) : ''),
                  parcelas: 1,
                },
              ];

        setDadosFaltantesForm({
          clienteNome: parsed.cliente?.nome || '',
          clienteTelefone: parsed.cliente?.telefone || '',
          clienteEmail: parsed.cliente?.email || '',
          marca: inferirMarcaPorModelo(apPreSel ? apPreSel.modelo : parsed.aparelho?.modelo, apPreSel ? apPreSel.marca : parsed.aparelho?.marca),
          modelo: apPreSel ? apPreSel.modelo : parsed.aparelho?.modelo || '',
          capacidade: apPreSel ? (apPreSel.capacidade || '128GB') : parsed.aparelho?.capacidade || '128GB',
          cor: apPreSel ? (apPreSel.cor || '') : parsed.aparelho?.cor || '',
          condicao: (apPreSel ? apPreSel.condicao : parsed.aparelho?.condicao === 'novo' ? 'novo' : 'seminovo') as 'seminovo' | 'novo',
          imei: apPreSel ? (apPreSel.imei || apPreSel.numeroSerie || '') : parsed.aparelho?.imei || '',
          bateria: apPreSel
            ? String(apPreSel.saudeBateria || apPreSel.saude_bateria || '')
            : parsed.aparelho?.saudeBateria ? String(parsed.aparelho.saudeBateria) : '',
          preco: vTot > 0 ? String(vTot) : '',
          custo: apPreSel ? String(custoEfetivo(apPreSel as any)) : parsed.aparelho?.custo ? String(parsed.aparelho.custo) : '',
          isUpgrade: isUp,
          tradeInMarca: inferirMarcaPorModelo(parsed.tradeIn?.modelo, parsed.tradeIn?.marca),
          tradeInModelo: parsed.tradeIn?.modelo || '',
          tradeInCapacidade: parsed.tradeIn?.capacidade || '128GB',
          tradeInCor: parsed.tradeIn?.cor || '',
          tradeInImei: parsed.tradeIn?.imei || '',
          tradeInBateria: parsed.tradeIn?.bateria ? String(parsed.tradeIn.bateria) : '',
          tradeInValor: vEntrada > 0 ? String(vEntrada) : '',
          tradeInEntrarNoEstoque: true,
          valorVolta: vVoltaCalc > 0 ? String(vVoltaCalc) : '',
          vendedor: parsed.vendedor || posDados.vendedor || '',
          formaPagamento: pagamentosIniciais[0]?.metodo || parsed.formaPagamento || 'pix',
          pagamentos: pagamentosIniciais,
          dataVenda: (() => {
            const nascNorm = (parsed.cliente?.dataNascimento || (parsed.cliente as any)?.data_nascimento || '').replace(/\D/g, '');
            const rawVenda = parsed.dataVenda ? String(parsed.dataVenda).slice(0, 10) : '';
            const ano = parseInt(rawVenda.slice(0, 4), 10);
            if (rawVenda && (!nascNorm || rawVenda.replace(/\D/g, '') !== nascNorm) && (isNaN(ano) || ano >= 2020)) {
              return rawVenda;
            }
            return new Date().toISOString().slice(0, 10);
          })(),
          observacoes: parsed.observacoes || '',
        });
        setSelectedStockAparelhoId(matchedStockId);
        setShowDadosFaltantesModal(true);
      } else {
        await aplicarVendaAI(parsed);
      }
    } catch (err: any) {
      toast.error(err.message || 'Erro ao processar texto por IA');
    } finally {
      setProcessingAiText(false);
    }
  };

  const handleFinalizarVenda = async () => {
    try {
      if (savingVenda) return;
      if (carrinho.length === 0) {
        alert('Adicione pelo menos um item ao carrinho.');
        return;
      }
      if (!posDados.clienteId) {
        alert('Selecione um cliente.');
        return;
      }

      setSavingVenda(true);

      // Cálculos Finais
      const totalProdutos = carrinho.reduce((acc, item) => acc + item.total, 0);
      
      let descontoGlobalValor = 0;
      if (posPagamento.tipoDescontoGlobal === '%') {
        descontoGlobalValor = totalProdutos * (posPagamento.descontoGlobal / 100);
      } else {
        descontoGlobalValor = posPagamento.descontoGlobal;
      }

      const valorFinal = totalProdutos - descontoGlobalValor;
      const custoTotal = carrinho.reduce((acc, item) => acc + (item.valorInterno * item.quantidade), 0);
      const lucro = valorFinal - custoTotal;
      const percentualLucro = valorFinal > 0 ? (lucro / valorFinal) * 100 : 0;
      const metodoPrincipal = posPagamento.pagamentos[0]?.metodo || posPagamento.metodo;
      const statusFinal = pagamentosTotal >= valorFinal ? posPagamento.status : 'pendente';

      const dataPagamentoFinalIso = obterDataHoraVenda(posDados.dataVenda);

      const vendaDados = {
        clienteId: posDados.clienteId || null,
        clienteNome: posDados.clienteNome,
        vendedor: posDados.vendedor,
        tipoEntrega: posDados.tipoEntrega,
        itens: carrinho,
        valor: valorFinal,
        custo: custoTotal,
        lucro,
        percentualLucro,
        dataPagamento: dataPagamentoFinalIso,
        status: statusFinal,
        metodo: metodoPrincipal,
        descricao: `Venda PDV - ${carrinho.length} itens`,
        garantia: posPagamento.garantia,
        descontoTotal: descontoGlobalValor,
        pagamentos: posPagamento.pagamentos.map((pagamento) => ({
          id: pagamento.id,
          metodo: pagamento.metodo,
          valor: Number(pagamento.valor) || 0,
          parcelas: Number(pagamento.parcelas) || 1,
        })),
        loja_id: usuario?.lojaId || null
      };

      const aparelhosIds = carrinho
        .map((item) => item.aparelhoId)
        .filter((id): id is string => Boolean(id));

      // Quem já estava fora do estoque nesta tela foi escolhido de propósito (vincular venda
      // antiga). Quem estava no estoque aqui e saiu no banco (outro terminal) recusa a venda.
      const permitirForaDoEstoque = aparelhosIds.filter(
        (id) => !estaNoEstoque(aparelhos.find((a) => a.id === id) as unknown as EstadoCicloAparelho | undefined)
      );

      // A troca só entra numa venda nova: salvar de novo uma venda editada duplicava o aparelho.
      const temPagamentoTradeIn = posPagamento.pagamentos.some((p) => p.metodo === ('trade_in' as any));
      const tradeIn =
        !editingId && temPagamentoTradeIn && tradeInVenda && tradeInVenda.valor >= 0
          ? {
              marca: /iphone|ipad|apple/i.test(tradeInVenda.modelo) ? 'Apple' : null,
              modelo: tradeInVenda.modelo,
              capacidade: tradeInVenda.capacidade || null,
              cor: tradeInVenda.cor || null,
              imei: tradeInVenda.imei || null,
              saude_bateria: tradeInVenda.bateria ? `${tradeInVenda.bateria}%` : null,
              condicao: 'seminovo',
              custo: tradeInVenda.valor,
              preco: Math.round(tradeInVenda.valor * 1.3),
              precoAtacado: Math.round(tradeInVenda.valor * 1.15),
              preco_atacado: Math.round(tradeInVenda.valor * 1.15),
              // Troca sem valor (só a volta foi informada): entra com custo pendente para ser ajustado depois.
              observacoes: [
                `Recebido como troca (trade-in) no PDV de ${posDados.clienteNome || 'cliente'}`,
                tradeInVenda.valor > 0 ? '' : MARCADORES.custoPendente,
              ]
                .filter(Boolean)
                .join(' | '),
            }
          : null;

      // Venda, baixa do estoque e aparelho da troca numa transação só: se um aparelho já
      // saiu do estoque ou algo falhar no meio, nada é gravado.
      const resultadoVenda = await registrarVendaAtomica(supabase, {
        venda: vendaDados,
        vendaId: editingId || null,
        aparelhoIds: aparelhosIds,
        permitirForaDoEstoque,
        tradeIn,
        avaliacaoId: tradeIn ? tradeInVenda?.avaliacaoId || null : null,
        origem: 'venda',
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: editingId ? 'Venda PDV editada' : 'Venda PDV',
      });
      const vendaSalva: any = resultadoVenda.venda;

      if (aparelhosIds.length > 0 || resultadoVenda.tradeInId) await fetchAparelhos();
      if (resultadoVenda.upgradePendenteId) toast.success('Upgrade enviado para conferência.');
      else if (resultadoVenda.tradeInId && tradeInVenda) {
        toast.success(`Aparelho da troca (${tradeInVenda.modelo}) entrou no estoque.`);
      }
      if (!editingId && posPagamento.pagamentos.some((p) => p.metodo === 'crediario' && Number(p.valor) > 0)) {
        toast.info('Venda no crediário: gere o carnê na aba Crediário (ela já aparece lá aguardando).', { duration: 9000 });
      }

      const clienteVenda = clientes.find(c => c.id === posDados.clienteId);
      
      if (clienteVenda && clienteVenda.email && clienteVenda.email !== 'sem@email.com') {
        
        // 1. Monta as linhas da tabela igualzinho a sua notinha A4
        const itensHtmlA4 = carrinho.map(item => `
          <tr>
            <td style="border: 1px solid #000; padding: 6px; text-align: left;">
              ${item.descricao} <br><small style="color: #666;">${item.observacao || ''}</small>
            </td>
            <td style="border: 1px solid #000; padding: 6px; text-align: center;">${item.quantidade}</td>
            <td style="border: 1px solid #000; padding: 6px; text-align: right;">R$ ${item.valorExibir.toFixed(2).replace('.', ',')}</td>
            <td style="border: 1px solid #000; padding: 6px; text-align: right;">R$ ${(item.desconto || 0).toFixed(2).replace('.', ',')}</td>
            <td style="border: 1px solid #000; padding: 6px; text-align: right; font-weight: bold;">R$ ${item.total.toFixed(2).replace('.', ',')}</td>
          </tr>
        `).join('');

        // 2. Monta o corpor do email com cara de Nota Fiscal Impressa
        const htmlDoRecibo = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <title>Recibo de Venda</title>
          </head>
          <body style="font-family: Arial, sans-serif; background-color: #f4f4f5; padding: 20px; color: #000;">
            <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #ccc; padding: 30px; border-radius: 4px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
              
              <!-- Cabeçalho da Loja -->
              <div style="text-align: center; border-bottom: 2px dashed #000; padding-bottom: 15px; margin-bottom: 20px;">
                <h1 style="margin: 0; font-size: 22px; text-transform: uppercase;">${config?.nomeLoja || 'PHONE CENTER'}</h1>
                <p style="margin: 5px 0 0 0; font-size: 12px; color: #555;">Assistência Técnica e Vendas</p>
                <p style="margin: 2px 0 0 0; font-size: 12px; font-weight: bold;">RECIBO DE VENDA N° ${vendaSalva?.id ? vendaSalva.id.slice(-6).toUpperCase() : '000000'}</p>
              </div>

              <!-- Dados da Venda e Cliente -->
              <table style="width: 100%; margin-bottom: 20px; font-size: 13px; line-height: 1.5;">
                <tr>
                  <td style="width: 50%; vertical-align: top;">
                    <b>Cliente:</b> ${clienteVenda.nome}<br>
                    <b>Telefone:</b> ${clienteVenda.telefone || 'N/A'}<br>
                    <b>CPF:</b> ${clienteVenda.cpf || 'N/A'}
                  </td>
                  <td style="width: 50%; text-align: right; vertical-align: top;">
                    <b>Data:</b> ${new Date().toLocaleDateString('pt-BR')}<br>
                    <b>Vendedor:</b> ${posDados.vendedor || 'Padrão'}<br>
                    <b>Forma de Pagto:</b> ${posPagamento.pagamentos[0]?.metodo.toUpperCase().replace('_', ' ')}
                  </td>
                </tr>
              </table>

              <!-- Tabela de Produtos -->
              <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px;">
                <thead>
                  <tr style="background-color: #f0f0f0;">
                    <th style="border: 1px solid #000; padding: 8px; text-align: left;">Produto</th>
                    <th style="border: 1px solid #000; padding: 8px; text-align: center;">Qtd</th>
                    <th style="border: 1px solid #000; padding: 8px; text-align: right;">Vlr Unit.</th>
                    <th style="border: 1px solid #000; padding: 8px; text-align: right;">Desc.</th>
                    <th style="border: 1px solid #000; padding: 8px; text-align: right;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${itensHtmlA4}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="4" style="border: 1px solid #000; padding: 10px; text-align: right; font-weight: bold; font-size: 14px;">TOTAL:</td>
                    <td style="border: 1px solid #000; padding: 10px; text-align: right; font-weight: bold; font-size: 14px;">R$ ${valorFinal.toFixed(2).replace('.', ',')}</td>
                  </tr>
                </tfoot>
              </table>

              <!-- Termos de Garantia (Igualzinho o seu) -->
              <div style="border: 1px solid #000; padding: 15px; font-size: 11px; margin-bottom: 20px; background-color: #fafafa;">
                <p style="margin: 0 0 8px 0; font-weight: bold; text-align: center; font-size: 13px;">TERMO DE GARANTIA</p>
                <p style="margin: 0 0 5px 0;">Garantia de <b>${posPagamento.garantia}</b> a partir da data da compra. Válida somente para serviços e peças fornecidos pela empresa.</p>
                <p style="margin: 0 0 3px 0;"><b>Esta garantia não cobre:</b></p>
                <ul style="margin: 0; padding-left: 20px;">
                  <li>Queda, umidade, líquidos ou danos acidentais;</li>
                  <li>Uso indevido, instalação incorreta ou violação do produto;</li>
                  <li>Abertura ou tentativa de conserto por terceiros não autorizados;</li>
                  <li>Não pode molhar e não pode abrir o aparelho.</li>
                </ul>
              </div>

              <div style="text-align: center; font-weight: bold; font-size: 14px; margin-top: 30px;">
                OBRIGADO PELA PREFERÊNCIA!
              </div>

            </div>
          </body>
          </html>
        `;

        // Envia o recibo em formato PDF em anexo no e-mail
        dispararEmailReciboComPdf(vendaSalva, clienteVenda);
      } else {
        console.log('Cliente sem email cadastrado. Pula envio de recibo por e-mail.');
      }

      const foiEdicao = Boolean(editingId);

      // Disparo em background da emissão fiscal NFC-e (não bloqueia venda nem PDV)
      if (vendaSalva?.id && !foiEdicao) {
        fetch('/api/fiscal/emitir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            vendaId: vendaSalva.id,
            tipo: 'nfce',
            lojaId: usuario?.lojaId || (vendaSalva as any).loja_id,
            destinatario: clienteVenda ? {
              nome: clienteVenda.nome,
              cpfCnpj: (clienteVenda as any).cpf || (clienteVenda as any).cnpj || '',
              email: clienteVenda.email !== 'sem@email.com' ? clienteVenda.email : undefined
            } : undefined
          })
        })
          .then(r => r.json())
          .then(resFiscal => {
            if (resFiscal?.sucesso && resFiscal?.status === 'autorizada') {
              toast.success('NFC-e autorizada pela SEFAZ!', {
                action: resFiscal?.urlDanfe ? {
                  label: 'Ver DANFE',
                  onClick: () => window.open(resFiscal.urlDanfe, '_blank')
                } : undefined
              });
            } else if (resFiscal?.configurado && resFiscal?.status === 'processando') {
              toast.info('NFC-e enviada para a SEFAZ (processando)');
            }
          })
          .catch(eF => console.warn('Aviso emissão fiscal PDV:', eF));
      }

      // Se for venda de atacado realizada no PDV, notifica o lojista automaticamente no WhatsApp
      const isAtacadoPDV = 
        posDados.tipoEntrega?.toLowerCase().includes('atacado') || 
        posDados.tipoVenda?.toLowerCase().includes('atacado');

      if (isAtacadoPDV && vendaSalva?.id && !foiEdicao) {
        try {
          fetch('/api/atacado/notificar-venda', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lojaId: usuario?.lojaId || (vendaSalva as any).loja_id,
              compradorNome: posDados.clienteNome,
              compradorTelefone: clienteVenda?.telefone || undefined,
              itens: carrinho.map((item) => ({
                modelo: item.descricao,
                valor: item.total || item.valorExibir,
              })),
              valorTotal: valorFinal,
              formaPagamento: metodoPrincipal,
            }),
          })
            .then(async (r) => {
              const j = await r.json();
              if (j.enviado) {
                toast.success(`📲 Comprovante e saldo devedor enviados no WhatsApp de ${posDados.clienteNome}!`, { duration: 6000 });
              }
            })
            .catch((eW) => console.warn('Aviso notificação WhatsApp atacado PDV:', eW));
        } catch (eW) {
          console.warn('Erro ao disparar notificação WhatsApp atacado PDV:', eW);
        }
      }

      await carregarVendas();
      setShowSaleCelebration(true);
      playSaleSuccessSound();
      toast.success(foiEdicao ? 'Venda atualizada com sucesso.' : 'Venda finalizada com sucesso.');

      if (foiEdicao && vendaSalva) {
        setVendaEditadaNotinha(vendaSalva);
        setShowReenviarNotinhaPrompt(true);
      } else if (vendaSalva) {
        handleGerarReciboA4(vendaSalva);
        void enviarReciboWhatsApp(vendaSalva as Venda, clienteVenda);
      }

      successTimerRef.current = setTimeout(() => {
        closePOSModal();
      }, SALE_SUCCESS_MS);
    } catch (error) {
      console.error('Erro ao salvar venda:', error);
      toast.error('Nao foi possivel salvar a venda.', { description: (error as { message?: string })?.message });
    } finally {
      setSavingVenda(false);
    }
  };

  const resetPOS = () => {
    setPosDados({ tipoVenda: 'Venda', clienteId: '', clienteNome: '', vendedor: '', tipoEntrega: 'Retirada', dataVenda: formatForDatetimeLocal() });
    setCart([]);
    setPosItem({ quantidade: 1, valorInterno: 0, valorExibir: 0, desconto: 0, tipoDesconto: 'R$', observacao: '' });
    setPosPagamento(createInitialPosPagamento(garantiaPadrao));
    setTradeInVenda(null);
    setEditingId(null);
  };

  const handleEdit = (venda: Venda) => {
    // Salvar por cima de uma venda cancelada baixava de novo os aparelhos dela, que já
    // tinham voltado ao estoque (caso da venda #106952).
    if (vendaCancelada(venda)) {
      toast.error('Venda cancelada não pode ser editada.', { description: 'Para vender de novo, lance uma venda nova.' });
      return;
    }
    setPosDados({
      tipoVenda: 'Venda',
      clienteId: venda.clienteId || '',
      clienteNome: venda.clienteNome,
      vendedor: venda.vendedor || '',
      tipoEntrega: venda.tipoEntrega || 'Retirada',
      dataVenda: formatForDatetimeLocal(venda.dataPagamento || (venda as any).created_at)
    });
    
    // Se for venda antiga sem itens, cria um item fictício
    const itens = venda.itens && venda.itens.length > 0 ? venda.itens : [{
      id: 'legacy',
      aparelhoId: '',
      descricao: venda.descricao || 'Item legado',
      quantidade: 1,
      valorInterno: venda.custo,
      valorExibir: venda.valor,
      desconto: 0,
      tipoDesconto: 'R$',
      total: venda.valor,
      observacao: ''
    } as VendaItem];

    setCart(itens);
    const pagamentosExistentes = Array.isArray((venda as any).pagamentos) ? (venda as any).pagamentos : [];
    const pagamentosNormalizados = pagamentosExistentes.length > 0
      ? pagamentosExistentes.map((pagamento: any, index: number) => createPagamentoItem({
          id: String(pagamento.id || `${venda.id}-pag-${index}`),
          metodo: pagamento.metodo || venda.metodo,
          valor: Number(pagamento.valor || 0),
          parcelas: Number(pagamento.parcelas || 1),
        }))
      : [createPagamentoItem({ metodo: venda.metodo, valor: venda.valor, parcelas: 1 })];

    const updatedPagamento: PosPagamentoState = {
      ...createInitialPosPagamento(),
      metodo: venda.metodo,
      status: venda.status,
      garantia: venda.garantia || garantiaPadrao,
      descontoGlobal: venda.descontoTotal || 0,
      pagamentos: pagamentosNormalizados,
    };

    setPosPagamento(updatedPagamento);

    setEditingId(venda.id);
    openPOSModal();
  };

  /**
   * Desfaz a venda: devolve os aparelhos ao estoque e remove o registro.
   * Usada tanto pelo botão da linha quanto pelo menu de ações.
   */
  const desfazerVenda = async (venda: Venda) => {
    setDesfazendoVenda(true);
    try {
      const { data: vendaBanco, error: erroBusca } = await supabase
        .from('vendas')
        .select('*, itens')
        .eq('id', venda.id)
        .single();
      if (erroBusca) throw erroBusca;
      if (vendaCancelada(vendaBanco)) throw new Error('Esta venda já está cancelada.');

      const itens = Array.isArray(vendaBanco?.itens) ? vendaBanco.itens : [];
      const itensComAparelho = itens.filter((i: any) => i?.aparelhoId);

      // Devolve cada aparelho ao estoque limpando as marcas que a venda deixou
      // nas observações. Quem já está no estoque (ou em manutenção) fica como está.
      let devolvidos = 0;
      let jaNoEstoque = 0;
      let falhasDevolucao = 0;
      let erroAuditoriaDevolucao: string | undefined;
      const loteDevolucao = gerarLoteId();
      if (itensComAparelho.length > 0) {
        const ids = itensComAparelho.map((i: any) => i.aparelhoId);
        const { data: aparelhosVenda } = await supabase
          .from('aparelhos')
          .select('id, observacoes, condicao')
          .in('id', ids);

        const atuaisPorId = new Map((aparelhosVenda || []).map((a) => [a.id, a]));

        for (const item of itensComAparelho) {
          const atual = atuaisPorId.get(item.aparelhoId);
          if (!atual) continue;

          const obsLimpa = limparObservacoesDeVenda(atual.observacoes);
          // Baixas antigas gravavam 'vendido' em `condicao`: só nesses casos a
          // condição física precisa ser recuperada do que a venda registrou.
          const condicaoReparada = condicaoAoDevolver(atual.condicao, item);

          try {
            const resultado = await aplicarMudancaEstoque(supabase, {
              ids: [item.aparelhoId],
              patch: {
                cliente: null,
                clienteId: null,
                observacoes: obsLimpa,
                ...(condicaoReparada ? { condicao: condicaoReparada } : {}),
                ...patchRestauracao(),
              },
              tipo: 'restauracao',
              origem: 'devolucao',
              loteId: loteDevolucao,
              lojaId: usuario?.lojaId || null,
              usuarioId: usuario?.id || null,
              usuarioNome: usuario?.nome || null,
              observacao: `Venda #${venda.id.slice(-6).toUpperCase()} desfeita.`,
              filtroElegivel: (estado) => !estaNoEstoque(estado),
            });
            if (resultado.afetados > 0) devolvidos += 1;
            else jaNoEstoque += 1;
            if (!resultado.auditoriaRegistrada) {
              erroAuditoriaDevolucao = resultado.erroAuditoria || 'Falha ao gravar a movimentação.';
            }
          } catch (erroDevolucao) {
            console.error('Erro ao devolver aparelho ao estoque:', erroDevolucao);
            falhasDevolucao += 1;
          }
        }
      }

      // Com aparelho que não voltou, apagar a venda o deixaria vendido sem venda nenhuma.
      if (falhasDevolucao > 0) {
        throw new Error(
          `${falhasDevolucao} aparelho(s) não puderam voltar ao estoque. A venda foi mantida: tente desfazer de novo.`
        );
      }

      // A venda fica no histórico como cancelada (quem, quando, por quê), em vez de sumir.
      const { error: erroCancelar } = await supabase
        .from('vendas')
        .update(montarCancelamento('Venda desfeita no painel', usuario?.nome))
        .eq('id', venda.id);
      if (erroCancelar) throw erroCancelar;

      await registrarLog({
        loja_id: usuario?.lojaId || (usuario as any)?.loja_id,
        tipo_evento: 'venda',
        acao: 'Venda Desfeita',
        detalhes:
          `Venda #${venda.id.slice(-6).toUpperCase()} (${vendaBanco?.clienteNome || 'Cliente'}) ` +
          `no valor de R$ ${vendaBanco?.valor || 0} desfeita. ` +
          `${devolvidos} aparelho(s) devolvido(s) ao estoque.`,
      });

      const semAparelho = itensComAparelho.length - devolvidos - jaNoEstoque;
      const avisosDevolucao = [
        semAparelho > 0 ? `${semAparelho} item(ns) não estavam mais no estoque e foram ignorados.` : '',
        jaNoEstoque > 0 ? `${jaNoEstoque} aparelho(s) já estavam no estoque.` : '',
      ].filter(Boolean);
      toast.success(
        devolvidos > 0
          ? `Venda desfeita. ${devolvidos} aparelho(s) de volta ao estoque.`
          : 'Venda desfeita.',
        avisosDevolucao.length > 0
          ? { description: avisosDevolucao.join(' ') }
          : undefined
      );
      if (erroAuditoriaDevolucao) {
        avisarAuditoriaPendente(
          { auditoriaRegistrada: false, erroAuditoria: erroAuditoriaDevolucao },
          'Aparelhos devolvidos ao estoque'
        );
      }

      setVendaParaDesfazer(null);
      await carregarVendas();
      await fetchAparelhos();
    } catch (error: any) {
      console.error('Erro ao desfazer venda:', error);
      toast.error('Erro ao desfazer venda: ' + (error?.message || 'Falha no servidor'));
    } finally {
      setDesfazendoVenda(false);
    }
  };

  const handleConfirmarExcluirVendaCancelada = async () => {
    if (!vendaParaExcluirCancelada) return;
    setExcluindoVendaCancelada(true);

    try {
      const venda = vendaParaExcluirCancelada;

      const { error } = await supabase
        .from('vendas')
        .delete()
        .eq('id', venda.id);

      if (error) throw error;

      await registrarLog({
        loja_id: usuario?.lojaId || (usuario as any)?.loja_id,
        tipo_evento: 'venda',
        acao: 'Venda Cancelada Excluída',
        detalhes: `Venda #${venda.id.slice(-6).toUpperCase()} (${venda.clienteNome || 'Cliente'}) de R$ ${venda.valor || 0} excluída permanentemente.`,
      });

      toast.success('Venda cancelada excluída permanentemente!');
      setVendaParaExcluirCancelada(null);
      await carregarVendas();
    } catch (error: any) {
      console.error('Erro ao excluir venda cancelada:', error);
      toast.error('Erro ao excluir venda cancelada: ' + (error?.message || 'Falha no servidor'));
    } finally {
      setExcluindoVendaCancelada(false);
    }
  };

  const handleConfirmarDescancelarVenda = async () => {
    if (!vendaParaDescancelar) return;
    setDescancelandoVenda(true);

    try {
      const venda = vendaParaDescancelar;

      const { error } = await supabase
        .from('vendas')
        .update({
          status: 'pago',
          cancelada_em: null,
          motivo_cancelamento: null,
          cancelada_por: null,
        })
        .eq('id', venda.id);

      if (error) throw error;

      await registrarLog({
        loja_id: usuario?.lojaId || (usuario as any)?.loja_id,
        tipo_evento: 'venda',
        acao: 'Venda Reativada',
        detalhes: `Venda #${venda.id.slice(-6).toUpperCase()} (${venda.clienteNome || 'Cliente'}) de R$ ${venda.valor || 0} reativada (descancelada).`,
      });

      toast.success('Venda reativada (descancelada) com sucesso!');
      setVendaParaDescancelar(null);
      await carregarVendas();
    } catch (error: any) {
      console.error('Erro ao reativar venda:', error);
      toast.error('Erro ao reativar venda: ' + (error?.message || 'Falha no servidor'));
    } finally {
      setDescancelandoVenda(false);
    }
  };

  // Função auxiliar para gerar o HTML do recibo A4
  const getReciboA4Html = (venda: Venda, clienteVenda?: Cliente, isForEmail: boolean = false, overrideStoreData?: any) => {
    const storeObj = overrideStoreData || {
      nome: config?.nomeLoja || 'Phone Center',
      endereco: config?.enderecoLoja || '',
      cnpj: config?.cnpjLoja || '',
      telefone: config?.telefoneLoja || '',
      email: config?.emailLoja || '',
      logo_url: config?.logoLoja || null,
      assinatura_url: config?.assinaturaLoja || null,
    };
    return generateReciboA4Html(venda, storeObj, clienteVenda, isForEmail);
  };

  /**
   * Gera o recibo em PDF na própria página e manda para o WhatsApp do cliente pela
   * Evolution. Nunca atrapalha a venda: qualquer falha vira só um aviso.
   */
  const postarReciboWhatsApp = async (venda: Venda, clienteVenda?: Cliente | null): Promise<ResultadoReciboWhatsApp> => {
    const html = escoparHtmlRecibo(getReciboA4Html(venda, clienteVenda || undefined, true));
    const html2pdf = (await import('html2pdf.js')).default as any;
    const container = document.createElement('div');
    container.innerHTML = html;
    const pdfBase64: string = await html2pdf()
      .set({
        margin: 6,
        image: { type: 'jpeg', quality: 0.9 },
        html2canvas: {
          scale: 1.5,
          useCORS: true,
          backgroundColor: '#ffffff',
          // Sem o CSS do sistema na cópia: as cores oklch do Tailwind quebravam o html2canvas.
          onclone: (copia: Document) => {
            removerEstilosDoSistema(copia);
          },
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      })
      .from(container)
      .outputPdf('datauristring');

    const resposta = await fetch('/api/whatsapp/enviar-recibo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendaId: venda.id, pdfBase64 }),
    });
    const resultado = await resposta.json().catch(() => ({}));
    return {
      enviado: Boolean(resultado?.enviado),
      motivo: resultado?.motivo,
      erro: resposta.ok ? undefined : resultado?.error || `Erro ${resposta.status}`,
    };
  };

  const enviarReciboWhatsApp = async (venda: Venda, clienteVenda?: Cliente | null) => {
    if (!reciboWhatsappAtivo || !venda?.id) return;
    const digitos = String(clienteVenda?.telefone || '').replace(/\D/g, '');
    if (digitos.length < 10 || /^0/.test(digitos)) return;

    try {
      const resultado = await postarReciboWhatsApp(venda, clienteVenda);
      if (resultado.enviado) {
        toast.success(`📲 Recibo enviado no WhatsApp de ${clienteVenda?.nome || venda.clienteNome}.`);
      } else if (resultado.erro) {
        toast.warning('Venda salva, mas o recibo não foi enviado no WhatsApp.', { description: resultado.erro });
      }
    } catch (erro: any) {
      toast.warning('Venda salva, mas o recibo não foi enviado no WhatsApp.', { description: erro?.message });
    }
  };

  const dispararEmailReciboComPdf = async (venda: Venda, clienteVenda: Cliente) => {
    try {
      const publicLink = `${window.location.origin}/recibo/${venda.id}`;
      const nomeLoja = config?.nomeLoja || 'Phone Center';
      const logoHtml = config?.logoLoja ? `<img src="${config.logoLoja}" style="max-height: 60px; margin-bottom: 12px; display: block; margin-left: auto; margin-right: auto;" />` : '';

      const emailCorpoHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 20px;">
            ${logoHtml}
            <h2 style="color: #0f172a; margin: 0 0 6px 0; font-size: 20px;">${nomeLoja}</h2>
            <p style="color: #64748b; margin: 0; font-size: 13px;">Comprovante Digital de Venda #${venda.id.slice(-6).toUpperCase()}</p>
          </div>
          
          <div style="background-color: #f8fafc; padding: 18px; border-radius: 12px; border: 1px solid #cbd5e1; margin-bottom: 24px; font-size: 14px; color: #334155; line-height: 1.6;">
            <p style="margin: 0 0 10px 0;">Olá, <b>${clienteVenda.nome}</b>!</p>
            <p style="margin: 0 0 10px 0;">Obrigado por comprar na <b>${nomeLoja}</b>!</p>
            <p style="margin: 0;">Seu comprovante de venda digital e termo de garantia estão disponíveis para visualização e impressão a qualquer momento no botão abaixo:</p>
          </div>

          <div style="text-align: center; margin: 28px 0;">
            <a href="${publicLink}" target="_blank" style="display: inline-block; background-color: #059669; color: #ffffff; padding: 14px 28px; border-radius: 10px; font-weight: bold; text-decoration: none; font-size: 15px; box-shadow: 0 4px 6px -1px rgba(5, 150, 105, 0.2);">
              📱 Visualizar Recibo Digital Online
            </a>
          </div>

          <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 11px; color: #94a3b8; text-align: center;">
            Este e-mail foi enviado automaticamente por ${nomeLoja}. Por favor, mantenha este comprovante para efeito de garantia.
          </div>
        </div>
      `;

      const resposta = await fetch('/api/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          para: clienteVenda.email,
          assunto: `Recibo de Compra #${venda.id.slice(-6).toUpperCase()} - ${nomeLoja}`,
          mensagem: emailCorpoHtml,
        }),
      });
      return resposta.ok;
    } catch (err) {
      console.error('Erro ao enviar e-mail:', err);
      return false;
    }
  };

  /** Reenvia o recibo por e-mail, WhatsApp ou os dois ao mesmo tempo. */
  const handleReenviarRecibo = async (venda: Venda, canal: CanalRecibo) => {
    const clienteVenda = venda.clienteId ? clientes.find((c) => c.id === venda.clienteId) : undefined;
    if (!clienteVenda) {
      toast.error('Esta venda não tem cliente cadastrado para receber o recibo.');
      return;
    }

    const temEmail = Boolean(clienteVenda.email) && clienteVenda.email !== 'sem@email.com';
    const digitos = String(clienteVenda.telefone || '').replace(/\D/g, '');
    const temTelefone = digitos.length >= 10 && !/^0/.test(digitos);
    const querEmail = canal !== 'whatsapp';
    const querWhatsApp = canal !== 'email';

    if (canal === 'email' && !temEmail) {
      toast.error('Cliente sem e-mail cadastrado.');
      return;
    }
    if (canal === 'whatsapp' && !temTelefone) {
      toast.error('Cliente sem WhatsApp cadastrado.');
      return;
    }
    if (canal === 'todos' && !temEmail && !temTelefone) {
      toast.error('Cliente sem e-mail e sem WhatsApp cadastrados.');
      return;
    }

    const toastId = toast.loading(
      canal === 'email' ? 'Enviando recibo por e-mail...' : canal === 'whatsapp' ? 'Enviando recibo no WhatsApp...' : 'Enviando recibo por e-mail e WhatsApp...'
    );

    const [emailOk, whatsapp] = await Promise.all([
      querEmail && temEmail ? dispararEmailReciboComPdf(venda, clienteVenda) : Promise.resolve(null),
      querWhatsApp && temTelefone
        ? postarReciboWhatsApp(venda, clienteVenda).catch(
            (erro: any): ResultadoReciboWhatsApp => ({ enviado: false, erro: erro?.message || 'Falha ao gerar o PDF.' })
          )
        : Promise.resolve(null),
    ]);

    const enviados: string[] = [];
    const falhas: string[] = [];
    if (querEmail) {
      if (!temEmail) falhas.push('e-mail: cliente sem e-mail');
      else if (emailOk) enviados.push('e-mail');
      else falhas.push('e-mail: falha no envio');
    }
    if (querWhatsApp) {
      if (!temTelefone) falhas.push('WhatsApp: cliente sem telefone');
      else if (whatsapp?.enviado) enviados.push('WhatsApp');
      else falhas.push(`WhatsApp: ${whatsapp?.erro || MOTIVOS_RECIBO_WHATSAPP[whatsapp?.motivo ?? ''] || 'não enviado'}`);
    }

    const descricao = falhas.length ? falhas.join(' · ') : undefined;
    if (enviados.length && !falhas.length) {
      toast.success(`Recibo enviado por ${enviados.join(' e ')}.`, { id: toastId });
    } else if (enviados.length) {
      toast.warning(`Recibo enviado por ${enviados.join(' e ')}.`, { id: toastId, description: descricao });
    } else {
      toast.error('Recibo não enviado.', { id: toastId, description: descricao });
    }
  };

  /** Abre o modal "Completar com Formulário" para uma venda específica. */
  const abrirCompletarFormulario = (venda: Venda) => {
    setVendaParaCompletarFormulario(venda);
    setTextoFormularioPedido('');
    setShowCompletarFormularioModal(true);
  };

  /**
   * Processa o formulário de pedido via IA (Groq), atualiza os dados da venda
   * no Supabase e dispara o envio do recibo por WhatsApp + e-mail.
   */
  const handleSubmitCompletarFormulario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendaParaCompletarFormulario) return;
    if (!textoFormularioPedido.trim()) {
      toast.error('Cole o formulário de pedido antes de continuar.');
      return;
    }

    setProcessandoFormulario(true);
    const toastId = toast.loading('IA lendo o formulário…');

    try {
      // 1. Enviar para a IA extrair os dados estruturados
      const res = await fetch('/api/ai/parse-venda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: textoFormularioPedido, imagens: [] }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error(result.error || 'Falha ao ler o formulário com a IA.');

      const parsed = result.data;

      // 2. Montar o payload de atualização da venda
      const clienteNomeNovo = parsed.cliente?.nome?.trim() || vendaParaCompletarFormulario.clienteNome || '';
      const clienteTelNovo = parsed.cliente?.telefone?.trim() || '';
      const valorTotalNovo = parsed.valorTotal ? Number(parsed.valorTotal) : vendaParaCompletarFormulario.valor;
      const metodoPgtoNovo = parsed.formaPagamento || vendaParaCompletarFormulario.metodo || 'pix';

      const isUp = Boolean(parsed.isUpgrade || (parsed.tradeIn && parsed.tradeIn.modelo));
      const tradeInBruto = isUp ? parsed.tradeIn : null;
      const valorEntradaTroca = tradeInBruto ? Number(tradeInBruto.valor || parsed.valorEntradaTroca || 0) : 0;
      const valorVolta = isUp && valorEntradaTroca > 0
        ? (parsed.valorVolta ? Number(parsed.valorVolta) : Math.max(0, valorTotalNovo - valorEntradaTroca))
        : valorTotalNovo;

      const pagamentosAtualizados = isUp && valorEntradaTroca > 0
        ? [
            { id: Date.now().toString(), metodo: 'trade_in' as const, valor: valorEntradaTroca, parcelas: 1 },
            { id: (Date.now() + 1).toString(), metodo: metodoPgtoNovo, valor: valorVolta, parcelas: 1 }
          ]
        : (vendaParaCompletarFormulario.pagamentos || [{ id: Date.now().toString(), metodo: metodoPgtoNovo, valor: valorTotalNovo, parcelas: 1 }]);

      const tradeInPayload = isUp && valorEntradaTroca > 0 && tradeInBruto?.modelo
        ? {
            marca: tradeInBruto.marca || (/iphone|apple/i.test(tradeInBruto.modelo) ? 'Apple' : null),
            modelo: tradeInBruto.modelo,
            capacidade: tradeInBruto.capacidade || null,
            cor: tradeInBruto.cor || null,
            imei: tradeInBruto.imei || null,
            condicao: 'seminovo',
            custo: valorEntradaTroca,
            preco: Math.round(valorEntradaTroca * 1.3),
            precoAtacado: Math.round(valorEntradaTroca * 1.15),
            observacoes: `Recebido como troca no pedido de ${clienteNomeNovo || 'cliente'}`
          }
        : null;

      const vendaId = vendaParaCompletarFormulario.id;

      // 3. Atualizar dados na tabela 'vendas'
      const { error: errVenda } = await supabase
        .from('vendas')
        .update({
          clienteNome: clienteNomeNovo || undefined,
          valor: valorTotalNovo,
          metodo: metodoPgtoNovo,
          pagamentos: pagamentosAtualizados,
          dados_cliente_pendente: false,
          ...(tradeInPayload ? { tradeIn: tradeInPayload, trade_in: tradeInPayload } : {}),
          ...(parsed.observacoes ? { descricao: parsed.observacoes } : {}),
        })
        .eq('id', vendaId);

      if (errVenda) throw new Error(`Erro ao atualizar venda: ${errVenda.message}`);

      // 4. Se a IA retornou um telefone e o cliente está cadastrado, atualizar o cliente
      if (clienteTelNovo && vendaParaCompletarFormulario.clienteId) {
        await supabase
          .from('clientes')
          .update({ nome: clienteNomeNovo || undefined, telefone: clienteTelNovo })
          .eq('id', vendaParaCompletarFormulario.clienteId)
          .then(({ error: errCli }) => {
            if (errCli) console.warn('Aviso ao atualizar cliente:', errCli.message);
          });
      }

      toast.success('Dados da venda atualizados!', { id: toastId });

      // 5. Recarregar lista de vendas para obter o objeto atualizado
      await carregarVendas();

      // 6. Fechar o modal e enviar o recibo
      setShowCompletarFormularioModal(false);

      // Busca a venda atualizada na lista para ter o clienteId correto
      const vendaAtualizada: Venda = {
        ...vendaParaCompletarFormulario,
        clienteNome: clienteNomeNovo || vendaParaCompletarFormulario.clienteNome,
        valor: valorTotalNovo,
        metodo: metodoPgtoNovo,
        pagamentos: pagamentosAtualizados,
        tradeIn: tradeInPayload || (vendaParaCompletarFormulario as any).tradeIn,
      };

      void handleReenviarRecibo(vendaAtualizada, 'todos');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao processar formulário.', { id: toastId });
    } finally {
      setProcessandoFormulario(false);
    }
  };

  // Cancelar e desfazer são a mesma operação; abre a confirmação detalhada.
  const handleCancelarVenda = (venda: Venda) => {
    setVendaParaDesfazer(venda);
  };

  const handleTrocarItem = (venda: Venda) => {
    handleEdit(venda); // Abre o PDV em modo de edição
  };

  const handleOpenDeleteAllModal = () => {
    setConfirmDeleteEmail(usuario?.email || '');
    setConfirmDeletePassword('');
    setShowDeleteAllModal(true);
  };

  const handleCancelDeleteAll = () => {
    setShowDeleteAllModal(false);
    setConfirmDeletePassword('');
  };

  const handleDeleteAllVendas = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!usuario?.lojaId) {
      alert('Loja não identificada para exclusão em massa.');
      return;
    }

    if (!confirmDeleteEmail || !confirmDeletePassword) {
      alert('Informe email e senha para confirmar.');
      return;
    }

    try {
      setDeletingAllVendas(true);

      const { error: authError } = await supabase.auth.signInWithPassword({
        email: confirmDeleteEmail.trim(),
        password: confirmDeletePassword,
      });

      if (authError) {
        alert('Falha na confirmação de login. Verifique email e senha.');
        return;
      }

      const { error: deleteError } = await supabase
        .from('vendas')
        .delete()
        .eq('loja_id', usuario.lojaId);

      if (deleteError) {
        throw deleteError;
      }

      await carregarVendas();
      setShowDeleteAllModal(false);
      setConfirmDeletePassword('');
      alert('Todas as vendas da loja foram apagadas com sucesso.');
    } catch (error: any) {
      console.error('Erro ao apagar todas as vendas:', error);
      alert(`Erro ao apagar vendas: ${error?.message || 'Falha desconhecida'}`);
    } finally {
      setDeletingAllVendas(false);
    }
  };

  const metodoLabel = (metodo: Venda['metodo']) => {
    if (metodo === 'cartao_credito') return 'Cartão Crédito';
    if (metodo === 'cartao_debito') return 'Cartão Débito';
    if (metodo === 'dinheiro') return 'Dinheiro';
    if (metodo === 'pix') return 'PIX';
    return 'Boleto';
  };

  const statusLabel = (status: Venda['status']) => {
    if (status === 'pago') return 'Pago';
    if (status === 'pendente') return 'Pendente';
    return 'Cancelado';
  };

  // Helper robusto para identificar se a venda é do canal Atacado / Lojista
  const isAtacadoVenda = isVendaAtacado;

  // Helper robusto para identificar vendas com dados de cliente pendentes ou genéricos ("Comum", "Consumidor", etc.)
  const verificarVendaDadosPendentes = (venda: Venda, listaClientes?: Cliente[]): boolean => {
    return diagnosticarVendaPendente(venda, listaClientes, aparelhos).isPendente;
  };

  /** Abre o modal unificado de edição rápida (cliente, notinha, produto, custos e pagamento) */
  const abrirModalEdicaoRapidaVenda = (venda: Venda, modoCompletar: boolean = false) => {
    const itemPrincipal = venda.itens?.[0];
    const apInfo = extrairAparelhoEImeiDaVenda(venda, aparelhos);
    setVendaRegistroParaEditar({
      id: venda.id,
      vendaId: venda.id,
      aparelhoId: itemPrincipal?.aparelhoId,
      clienteId: venda.clienteId || null,
      data: venda.dataPagamento || (venda as any).data || new Date().toISOString(),
      dataVencimento: venda.dataVencimento,
      comprador: venda.clienteNome || '',
      modelo: apInfo.nomeAparelho || itemPrincipal?.descricao || venda.descricao || 'Item Venda',
      imei: apInfo.imei || '',
      valorVenda: venda.valor || 0,
      custo: venda.custo || 0,
      metodoPgto: venda.metodo || 'pix',
      parcelas: Number(venda.pagamentos?.[0]?.parcelas || 1) || 1,
      tipoVenda: isAtacadoVenda(venda) ? 'Atacado' : 'Varejo',
      vendedor: venda.vendedor || '',
      garantia: venda.garantia || '',
      status: venda.status,
      valorPago: venda.valorPago,
      observacoes: itemPrincipal?.observacao || '',
      itens: venda.itens,
      raw: venda,
      modoCompletar,
    });
  };

  // Um intervalo de datas explícito nos Filtros Avançados tem precedência sobre
  // o seletor de período, para os dois não brigarem entre si.
  const inicioDoMesAtual = useMemo(() => {
    const agora = new Date();
    return new Date(agora.getFullYear(), agora.getMonth(), 1, 0, 0, 0, 0);
  }, []);

  const dentroDoPeriodo = useCallback(
    (venda: Venda) => {
      if (filtroPeriodo === 'todos') return true;
      if (filtroDataInicio || filtroDataFim) return true;
      const data = getVendaDataExibicao(venda);
      return data.getTime() >= inicioDoMesAtual.getTime();
    },
    [filtroPeriodo, filtroDataInicio, filtroDataFim, inicioDoMesAtual]
  );

  const vendasFiltradas = useMemo(() => {
    const vendasBase = vendas.filter((venda) => {
      if (!dentroDoPeriodo(venda)) return false;

      // Filtro por Canal de Venda (Varejo x Dados Pendentes x Atacado x Todos)
      const isAtacado = isAtacadoVenda(venda);
      const isPendente = !isAtacado && verificarVendaDadosPendentes(venda, clientes);

      if (filtroCanal === 'varejo' && (isAtacado || isPendente)) return false;
      if (filtroCanal === 'pendentes' && !isPendente) return false;
      if (filtroCanal === 'atacado' && !isAtacado) return false;

      const cliente = venda.clienteNome || '';
      const vendedor = venda.vendedor || '';
      const busca = filtroBusca.trim().toLowerCase();

      const clienteInfo = clientes.find((c) => c.id === venda.clienteId || c.nome === venda.clienteNome);
      const itensVenda = venda.itens || [];
      const imeisDaVenda = itensVenda
        .map((item) => aparelhos.find((a) => a.id === item.aparelhoId)?.imei || '')
        .join(' ');

      const textoLivre = [
        venda.id,
        venda.clienteNome,
        clienteInfo?.telefone,
        clienteInfo?.email,
        clienteInfo?.cpf,
        venda.vendedor,
        venda.descricao,
        venda.garantia,
        venda.tipoEntrega,
        metodoLabel(venda.metodo),
        statusLabel(venda.status),
        new Date(venda.dataPagamento).toLocaleDateString('pt-BR'),
        ...itensVenda.map((item) => `${item.descricao} ${item.observacao || ''}`),
        imeisDaVenda,
        String(venda.valor),
        String(venda.lucro)
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      const tokensBusca = busca.split(/\s+/).filter(Boolean);
      const matchBusca = tokensBusca.length === 0 || tokensBusca.every((t) => textoLivre.includes(t));
      const matchStatus = !filtroStatus || venda.status === filtroStatus;
      const matchMetodo = !filtroMetodo || venda.metodo === filtroMetodo;
      const matchVendedor = !filtroVendedor || vendedor.toLowerCase().includes(filtroVendedor.toLowerCase());

      const dataVenda = venda.dataPagamento ? new Date(venda.dataPagamento) : null;
      const matchDataInicio = !filtroDataInicio || (dataVenda && dataVenda >= new Date(`${filtroDataInicio}T00:00:00`));
      const matchDataFim = !filtroDataFim || (dataVenda && dataVenda <= new Date(`${filtroDataFim}T23:59:59`));

      return !!(matchBusca && matchStatus && matchMetodo && matchVendedor && matchDataInicio && matchDataFim);
    });

    const statusRank: Record<Venda['status'], number> = {
      pago: 0,
      parcial: 1,
      pendente: 2,
      cancelado: 3
    };

    const sorted = [...vendasBase].sort((a, b) => {
      let comparison = 0;

      if (ordenarPor === 'data') {
        const timeA = getVendaDataExibicao(a).getTime();
        const timeB = getVendaDataExibicao(b).getTime();
        comparison = timeA - timeB;
      } else if (ordenarPor === 'cliente') {
        comparison = (a.clienteNome || '').localeCompare(b.clienteNome || '', 'pt-BR');
      } else if (ordenarPor === 'valor') {
        comparison = a.valor - b.valor;
      } else if (ordenarPor === 'lucro') {
        comparison = a.lucro - b.lucro;
      } else if (ordenarPor === 'status') {
        comparison = statusRank[a.status] - statusRank[b.status];
      } else if (ordenarPor === 'metodo') {
        comparison = (metodoLabel(a.metodo) || '').localeCompare(metodoLabel(b.metodo) || '', 'pt-BR');
      }

      return direcaoOrdenacao === 'asc' ? comparison : -comparison;
    });

    return sorted;
  }, [vendas, filtroCanal, filtroBusca, filtroStatus, filtroMetodo, filtroVendedor, filtroDataInicio, filtroDataFim, ordenarPor, direcaoOrdenacao, clientes, aparelhos, dentroDoPeriodo]);

  const contagemCanais = useMemo(() => {
    let varejo = 0;
    let pendentes = 0;
    let atacado = 0;
    let total = 0;
    vendas.forEach((v) => {
      if (!dentroDoPeriodo(v)) return;
      total++;
      const isAtacado = isAtacadoVenda(v);
      const isPendente = !isAtacado && verificarVendaDadosPendentes(v, clientes);
      if (isPendente) pendentes++;
      else if (isAtacado) atacado++;
      else varejo++;
    });
    return { varejo, pendentes, atacado, total };
  }, [vendas, clientes, dentroDoPeriodo]);

  const resumoVendasPeriodo = useMemo(
    () => calcularResumoVendas(vendas.filter((v) => dentroDoPeriodo(v))),
    [vendas, dentroDoPeriodo]
  );

  const handleNovoClienteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoClienteData.nome || !novoClienteData.telefone) {
      alert('Nome e telefone são obrigatórios');
      return;
    }
    const clientePayload: Omit<Cliente, 'id' | 'dataCadastro' | 'lojaId'> = {
      ...novoClienteData,
      email: novoClienteData.email || 'sem@email.com',
      ativo: true,
    };
    const cliente = await criarCliente(clientePayload as Parameters<typeof criarCliente>[0]);
    if (cliente) {
      setPosDados(prev => ({ ...prev, clienteId: cliente.id, clienteNome: cliente.nome }));
      setShowNovoCliente(false);
      setNovoClienteData({ nome: '', email: '', telefone: '', cpf: '' });
      await fetchClientes();
    }
  };

  const focoAntesDoCadastroRef = useRef<HTMLElement | null>(null);

  const abrirCadastroRapido = (inicial?: { identificador?: string; modelo?: string } | null) => {
    focoAntesDoCadastroRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCadastroRapidoInicial(inicial || null);
    setShowNovoAparelho(true);
  };

  const fecharCadastroRapido = () => {
    setShowNovoAparelho(false);
    setCadastroRapidoInicial(null);
    // O foco cairia no body e o próximo Enter (ou bip do leitor) finalizaria a venda.
    enterLiberadoApartirDeRef.current = Date.now() + 800;
    const anterior = focoAntesDoCadastroRef.current;
    window.setTimeout(() => {
      if (anterior && document.body.contains(anterior)) anterior.focus();
    }, 0);
  };

  /** O cadastro rápido registra a própria entrada no estoque e precisa da mensagem real do banco. */
  const criarAparelhoParaCadastroRapido = async (payload: PayloadCadastroRapido): Promise<Aparelho> => {
    const criado = await criarAparelho(payload as unknown as Parameters<typeof criarAparelho>[0], {
      registrarEntrada: false,
      lancarErro: true,
    });
    if (!criado) throw new Error('Não foi possível cadastrar o aparelho.');
    return criado;
  };

  const adicionarAparelhoAoCarrinho = (aparelho: Aparelho): boolean => {
    if (carrinho.some((item) => item.aparelhoId === aparelho.id)) {
      toast.error('Este aparelho já está no carrinho.');
      return false;
    }
    const preco = aparelho.preco || 0;
    const novoItem: VendaItem = {
      id: `${Date.now()}`,
      aparelhoId: aparelho.id,
      descricao: [aparelho.marca, aparelho.modelo, aparelho.capacidade, aparelho.cor]
        .filter((parte) => parte && parte !== 'N/A')
        .join(' '),
      quantidade: 1,
      valorInterno: resolveAparelhoCusto(aparelho) || 0,
      valorExibir: preco,
      desconto: 0,
      tipoDesconto: 'R$',
      total: preco,
      observacao: '',
      imei: aparelho.imei || aparelho.numeroSerie || '',
    };
    setCart((atual) => [...atual, novoItem]);
    return true;
  };

  /** Lançado por engano: sai do carrinho e do estoque como baixa auditada. */
  const desfazerCadastroNoPdv = async (aparelho: Aparelho) => {
    setCart((atual) => atual.filter((item) => item.aparelhoId !== aparelho.id));
    setPosItem((atual) =>
      atual.aparelhoId === aparelho.id ? { ...atual, aparelhoId: '', descricao: '', valorExibir: 0, valorInterno: 0 } : atual
    );
    if (!usuario?.lojaId) return;
    try {
      const resultado = await desfazerCadastroRapido(supabase, aparelho, {
        lojaId: usuario.lojaId,
        usuarioId: usuario.id,
        usuarioNome: usuario.nome,
      });
      toast.message(
        resultado.afetados > 0
          ? 'Cadastro desfeito: o aparelho saiu do estoque.'
          : 'O aparelho já não estava no estoque; nada foi alterado.'
      );
      await fetchAparelhos();
    } catch (erro: any) {
      toast.error('Não foi possível desfazer o cadastro.', { description: erro?.message });
    }
  };

  const concluirCadastroRapido = (aparelho: Aparelho, modo: 'adicionar' | 'cadastrar') => {
    fecharCadastroRapido();
    const nome = [aparelho.modelo, aparelho.capacidade].filter(Boolean).join(' ');
    const desfazer = { label: 'Desfazer', onClick: () => void desfazerCadastroNoPdv(aparelho) };

    if (modo === 'adicionar' && adicionarAparelhoAoCarrinho(aparelho)) {
      const custo = resolveAparelhoCusto(aparelho) || 0;
      const lucro = (aparelho.preco || 0) - custo;
      toast.success(`${nome} adicionado à venda`, {
        description:
          canViewFinancials(usuario) && custo > 0
            ? `Lucro ${lucro.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
            : undefined,
        duration: 6000,
        action: desfazer,
      });
      return;
    }

    // Só cadastrar: pré-seleciona na linha de item, como o popup antigo fazia.
    setPosItem((atual) => ({
      ...atual,
      aparelhoId: aparelho.id,
      descricao: `${aparelho.marca} ${aparelho.modelo}`,
      valorExibir: aparelho.preco || 0,
      valorInterno: resolveAparelhoCusto(aparelho) || 0,
    }));
    toast.success(`${nome} cadastrado no estoque`, { duration: 6000, action: desfazer });
  };

  const handleAddItem = () => {
    if (!posItem.aparelhoId && !posItem.descricao) {
      alert('Selecione um aparelho ou descreva o item.');
      return;
    }
    if (posItem.aparelhoId && carrinho.some((item) => item.aparelhoId === posItem.aparelhoId)) {
      toast.error('Este aparelho já está no carrinho.');
      return;
    }

    const qtd = posItem.quantidade || 1;
    const valor = posItem.valorExibir || 0;

    const custoDoEstoque = posItem.aparelhoId
      ? resolveAparelhoCusto(aparelhos.find((a) => a.id === posItem.aparelhoId))
      : 0;
    let desconto = 0;

    if (posItem.tipoDesconto === '%') {
      desconto = valor * ((posItem.desconto || 0) / 100);
    } else {
      desconto = posItem.desconto || 0;
    }

    const total = (valor - desconto) * qtd;

    const apEncontrado = posItem.aparelhoId ? aparelhos.find((a) => a.id === posItem.aparelhoId) : null;
    const imeiEncontrado = apEncontrado ? (apEncontrado.imei || apEncontrado.numeroSerie || (apEncontrado as any).codigo) : '';

    const newItem: VendaItem = {
      id: Date.now().toString(),
      aparelhoId: posItem.aparelhoId || '',
      descricao: posItem.descricao || 'Item Avulso',
      quantidade: qtd,
      valorInterno: posItem.valorInterno || custoDoEstoque || 0,
      valorExibir: valor,
      desconto: posItem.desconto || 0,
      tipoDesconto: posItem.tipoDesconto as 'R$' | '%',
      total: total,
      observacao: posItem.observacao || '',
      imei: imeiEncontrado || (posItem as any).imei || ''
    };

    setCart([...carrinho, newItem]);
    setPosItem({ quantidade: 1, valorInterno: 0, valorExibir: 0, desconto: 0, tipoDesconto: 'R$', observacao: '', aparelhoId: '', descricao: '' });
  };

  const handleRemoveItem = (id: string) => {
    setCart(carrinho.filter(item => item.id !== id));
    if (itemEditando?.id === id) setItemEditando(null);
  };

  // Edição de item já no carrinho: antes só dava para apagar e lançar de novo.
  const [itemEditando, setItemEditando] = useState<VendaItem | null>(null);

  const salvarEdicaoItem = () => {
    if (!itemEditando) return;
    const original = carrinho.find((item) => item.id === itemEditando.id);
    if (!original) {
      setItemEditando(null);
      return;
    }
    const atualizado = aplicarEdicaoItem(original, itemEditando);
    setCart(carrinho.map((item) => (item.id === atualizado.id ? atualizado : item)));
    setItemEditando(null);
  };

  const handleAddPagamento = () => {
    setPosPagamento((current) => ({
      ...current,
      // A nova forma já vem com o que falta pagar.
      pagamentos: adicionarForma(
        current.pagamentos,
        totalFinal,
        createPagamentoItem({
          metodo: [...current.pagamentos].reverse().find((p) => p.metodo !== ('trade_in' as any))?.metodo || 'pix',
        })
      ),
    }));
  };

  const handleUpdatePagamento = (pagamentoId: string, patch: Partial<PosPagamentoItem>) => {
    setPosPagamento((current) => ({
      ...current,
      pagamentos: current.pagamentos.map((pagamento) => (
        pagamento.id === pagamentoId ? { ...pagamento, ...patch } : pagamento
      )),
    }));
  };

  const handleRemovePagamento = (pagamentoId: string) => {
    setPosPagamento((current) => {
      const nextPagamentos = current.pagamentos.filter((pagamento) => pagamento.id !== pagamentoId);
      return {
        ...current,
        pagamentos: nextPagamentos.length > 0 ? nextPagamentos : [createPagamentoItem()],
      };
    });
  };

  const handleReceberValorTotal = () => {
    setPosPagamento((current) => ({
      ...current,
      // Mantém o aparelho da troca e coloca o restante numa forma só.
      pagamentos: receberRestante(current.pagamentos, totalFinal, createPagamentoItem({ metodo: current.metodo })),
    }));
  };

  // Cálculos do PDV em tempo real
  // Ao editar uma venda, todos os campos aparecem: ela pode ter dados que o Lite esconde.
  const pdvCompleto = !isModoLite || pdvMaisOpcoes || !!editingId;
  const subtotalCarrinho = carrinho.reduce((acc, item) => acc + item.total, 0);
  const descontoGlobalValor = posPagamento.tipoDescontoGlobal === '%' 
    ? subtotalCarrinho * (posPagamento.descontoGlobal / 100) 
    : posPagamento.descontoGlobal;
  const totalFinal = subtotalCarrinho - descontoGlobalValor;
  const pagamentosTotal = useMemo(() => posPagamento.pagamentos.reduce((sum, pagamento) => sum + (Number(pagamento.valor) || 0), 0), [posPagamento.pagamentos]);
  const troco = Math.max(0, pagamentosTotal - totalFinal);
  const saldo = Math.max(0, totalFinal - pagamentosTotal);
  const valorTradeInManualFinal =
    modoTradeInManual === 'volta' ? valorTrocaPelaVolta(totalFinal, voltaTradeInManual) : Math.max(0, valorTradeInManual || 0);

  const VENDA_COLUMNS: ExportColumn[] = [
    { key: 'id', label: 'ID' },
    { key: 'clienteNome', label: 'Cliente' },
    { key: 'vendedor', label: 'Vendedor' },
    { key: 'dataPagamento', label: 'Data Pagamento' },
    { key: 'metodo', label: 'Metodo' },
    { key: 'valor', label: 'Valor' },
    { key: 'status', label: 'Status' },
  ];

  const REGEX_DATA_BARRA = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

  /**
   * Descobre se um arquivo com datas "a/b/aaaa" está em DD/MM (brasileiro) ou
   * MM/DD (americano), olhando o conjunto inteiro em vez de cada linha isolada.
   *
   * Existe porque um arquivo em MM/DD foi importado como DD/MM e trocou o dia
   * pelo mês em ~850 vendas. Quando os dois componentes são <= 12 a linha
   * sozinha é ambígua e o erro passa silencioso: 08/05 vira 05/08 sem nada
   * parecer errado. Basta uma linha com componente > 12 para desfazer o empate.
   */
  const detectarOrdemDataArquivo = (valores: string[]): 'dia-mes' | 'mes-dia' | 'ambiguo' => {
    let primeiroMaiorQue12 = 0;
    let segundoMaiorQue12 = 0;

    for (const bruto of valores) {
      const m = String(bruto || '').trim().match(REGEX_DATA_BARRA);
      if (!m) continue;
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a > 12 && b <= 12) primeiroMaiorQue12 += 1;
      if (b > 12 && a <= 12) segundoMaiorQue12 += 1;
    }

    if (primeiroMaiorQue12 > 0 && segundoMaiorQue12 === 0) return 'dia-mes';
    if (segundoMaiorQue12 > 0 && primeiroMaiorQue12 === 0) return 'mes-dia';
    return 'ambiguo';
  };

  const parseImportedDate = (rawValue: string, ordem: 'dia-mes' | 'mes-dia' | 'ambiguo' = 'dia-mes'): string => {
    const value = String(rawValue || '').trim();
    if (!value) return new Date().toISOString();

    // Se já estiver em formato ISO ou YYYY-MM-DD HH:mm:ss
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
      const isoLike = value.replace(' ', 'T');
      const d = new Date(isoLike);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }

    const matchBarra = value.match(REGEX_DATA_BARRA);
    if (matchBarra) {
      const [, a, b, anoBruto, hh = '12', min = '00', ss = '00'] = matchBarra;
      const yyyy = anoBruto.length === 2 ? `20${anoBruto}` : anoBruto;

      // Um componente > 12 só pode ser o dia: decide a linha sozinha, mesmo que
      // o arquivo inteiro seja ambíguo.
      let dd = a;
      let mm = b;
      if (Number(b) > 12 && Number(a) <= 12) {
        dd = b;
        mm = a;
      } else if (Number(a) <= 12 && Number(b) <= 12 && ordem === 'mes-dia') {
        dd = b;
        mm = a;
      }

      const parsed = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), Number(ss));
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }

    const nativeDate = new Date(value);
    if (!Number.isNaN(nativeDate.getTime())) {
      return nativeDate.toISOString();
    }

    return new Date().toISOString();
  };

  const mapImportedStatus = (rawStatus: string): 'pendente' | 'pago' | 'cancelado' => {
    const status = String(rawStatus || '').toLowerCase();
    if (status.includes('cancel')) return 'cancelado';
    if (status.includes('pend')) return 'pendente';
    return 'pago';
  };

  const mapImportedMetodo = (rawMetodo: string): Venda['metodo'] => {
    const metodo = String(rawMetodo || '').toLowerCase();
    if (metodo.includes('credito') || metodo.includes('crédito')) return 'cartao_credito';
    if (metodo.includes('debito') || metodo.includes('débito')) return 'cartao_debito';
    if (metodo.includes('boleto')) return 'boleto';
    if (metodo.includes('dinheiro') || metodo.includes('especie') || metodo.includes('espécie')) return 'dinheiro';
    if (metodo.includes('fiado') || metodo.includes('promissoria') || metodo.includes('promissória')) return 'fiado';
    if (metodo.includes('trade') || metodo.includes('troca')) return 'trade_in';
    return 'pix';
  };

  const handleExportVendas = async () => {
    if (vendas.length === 0) {
      alert('Nenhuma venda para exportar.');
      return;
    }

    const formatoEscolhido = window
      .prompt('Formato para exportar vendas: csv ou xls', 'csv')
      ?.toLowerCase()
      .trim() as ExportFormat | undefined;

    if (!formatoEscolhido || !['csv', 'xls'].includes(formatoEscolhido)) {
      alert('Formato invalido. Use csv ou xls.');
      return;
    }

    await exportDataset({
      fileNameBase: `vendas_${new Date().toISOString().slice(0, 10)}`,
      title: 'Exportacao de Vendas',
      format: formatoEscolhido,
      columns: VENDA_COLUMNS,
      rows: vendas.map((venda) => ({
        id: venda.id,
        clienteNome: venda.clienteNome,
        vendedor: venda.vendedor || '',
        dataPagamento: new Date(venda.dataPagamento).toLocaleString('pt-BR'),
        metodo: venda.metodo,
        valor: venda.valor,
        status: venda.status,
      })),
    });
  };

  const handleOpenImportVendas = () => {
    importInputRef.current?.click();
  };

  const handleImportVendas = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!usuario?.lojaId) {
      alert('Sessão sem loja ativa para importar vendas.');
      return;
    }

    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const importedRows = await parseImportFile(file);

      if (importedRows.length === 0) {
        alert('Arquivo sem dados válidos para importação.');
        return;
      }

      // Paginado: acima de 1000 vendas, a importação não via as antigas e duplicava.
      const lojaDaImportacao = usuario.lojaId;
      const existentes = await buscarTodasPaginas((de, ate) =>
        supabase.from('vendas').select('descricao, clienteNome, dataPagamento, valor').eq('loja_id', lojaDaImportacao).order('id').range(de, ate)
      );

      const chavesExistentes = new Set(
        (existentes || []).map((item: any) => {
          const cliente = String(item.clienteNome || '').trim().toLowerCase();
          const data = String(item.dataPagamento || '').slice(0, 10);
          const valor = Number(item.valor || 0).toFixed(2);
          const ref =
            /Referencia\s+(\S+)/i.exec(String(item.descricao || ''))?.[1] ||
            /#(\S+)/i.exec(String(item.descricao || ''))?.[1] ||
            '';
          return `${ref}|${cliente}|${data}|${valor}`;
        })
      );

      // Agrupa itens por Venda (suporta vendas multi-itens do MercadoPhone e linhas individuais)
      const salesMap = new Map<string, {
        clienteNome: string;
        vendedor: string;
        tipoEntrega: string;
        itens: Array<{
          id: string;
          descricao: string;
          modelo: string;
          imei: string;
          condicao: string;
          bateria: string;
          quantidade: number;
          valorInterno: number;
          valorExibir: number;
          precoUnitario: number;
          custoUnitario: number;
          desconto: number;
          tipoDesconto: 'R$';
          total: number;
          observacao: string;
        }>;
        valor: number;
        custo: number;
        dataPagamento: string;
        status: 'pago' | 'pendente' | 'cancelado';
        metodo: Venda['metodo'];
        idOrigem: string;
        origem: string;
      }>();

      // Decide DD/MM vs MM/DD olhando o arquivo inteiro, antes de converter
      // linha a linha: sozinha, "08/05" não diz qual é o dia.
      const ordemDataArquivo = detectarOrdemDataArquivo(
        importedRows.map((row) =>
          findByAliases(row, ['datapagamento', 'data', 'datavenda', 'created_at', '_col3', '_col4'])
        )
      );

      if (ordemDataArquivo === 'mes-dia') {
        toast.info('Datas do arquivo estão no formato americano (MM/DD). Convertendo para DD/MM.');
      } else if (ordemDataArquivo === 'ambiguo') {
        console.warn('[Importação] Não foi possível determinar a ordem das datas; assumindo DD/MM.');
      }

      importedRows.forEach((row, idx) => {
        const idOrigem = findByAliases(row, ['id', 'numero', 'codigo', 'idorigem', '_col1']);
        const clienteNome = findByAliases(row, ['cliente', 'clientenome', 'nomecliente', 'comprador', 'nome', '_col2']);
        const dataPagamentoRaw = findByAliases(row, ['datapagamento', 'data', 'datavenda', 'created_at', '_col3', '_col4']);
        const statusRaw = findByAliases(row, ['status', 'situacao', 'estado', '_col5', '_col7']);
        const modelo = findByAliases(row, ['modelo', 'aparelho', 'descricao', 'produto', 'item', '_col7', '_col6']);
        const imei = findByAliases(row, ['imei', 'serial', 'numeroserie', 'sn', '_col8']);
        const condicao = findByAliases(row, ['condicao', 'estado_aparelho', '_col9']);
        const origem = findByAliases(row, ['origem', 'canal', 'metodo', 'formapagamento', 'pagamento', '_col10', '_col5']);
        const valor = parseCurrencyLike(findByAliases(row, ['valor', 'total', 'valorfinal', 'valortotal', 'preco', '_col11', '_col6']));
        const custo = parseCurrencyLike(findByAliases(row, ['custo', 'desconto', '_col12']));
        const vendedor = findByAliases(row, ['vendedor', 'tecnico', 'atendente', '_col13', '_col3']) || 'Padrão';
        const bateria = findByAliases(row, ['bateria', 'saudebateria', '_col16']);

        if (!clienteNome && !modelo) return;

        const groupKey = idOrigem
          ? `ID_${idOrigem}`
          : `ROW_${idx}_${clienteNome.trim().toLowerCase()}_${dataPagamentoRaw}`;

        const itemObj = {
          id: `item-${Date.now()}-${idx + 1}`,
          descricao: imei ? `${modelo || 'Aparelho'} (IMEI: ${imei})` : (modelo || 'Aparelho'),
          modelo: modelo || '',
          imei: imei || '',
          condicao: condicao || '',
          bateria: bateria ? `${bateria}%` : '',
          quantidade: 1,
          valorInterno: valor,
          valorExibir: valor,
          precoUnitario: valor,
          custoUnitario: custo,
          desconto: 0,
          tipoDesconto: 'R$' as const,
          total: valor,
          observacao: [condicao, bateria ? `Bateria: ${bateria}%` : ''].filter(Boolean).join(' • '),
        };

        if (!salesMap.has(groupKey)) {
          const dataPagamento = parseImportedDate(dataPagamentoRaw, ordemDataArquivo);
          const status = mapImportedStatus(statusRaw);
          const metodo = mapImportedMetodo(origem);

          salesMap.set(groupKey, {
            clienteNome: clienteNome || 'Cliente Não Informado',
            vendedor,
            tipoEntrega: 'Retirada',
            itens: [itemObj],
            valor,
            custo,
            dataPagamento,
            status,
            metodo,
            idOrigem,
            origem,
          });
        } else {
          const existing = salesMap.get(groupKey)!;
          existing.itens.push(itemObj);
        }
      });

      const chavesNoLote = new Set<string>();
      const payload: any[] = [];

      for (const sale of salesMap.values()) {
        const idOrigem = sale.idOrigem;
        const clienteNome = sale.clienteNome;
        const dataPagamento = sale.dataPagamento;
        const valor = sale.valor;
        const custo = sale.custo;
        const lucro = valor - custo;
        const percentualLucro = valor > 0 ? Math.round(((valor - custo) / valor) * 100) : 0;

        const chave = `${idOrigem}|${clienteNome.trim().toLowerCase()}|${dataPagamento.slice(0, 10)}|${Number(valor || 0).toFixed(2)}`;
        if (!clienteNome || chavesExistentes.has(chave) || chavesNoLote.has(chave)) {
          continue;
        }

        chavesNoLote.add(chave);

        const resumoItens = sale.itens
          .map((i) => (i.imei ? `${i.modelo} (IMEI: ${i.imei})` : i.modelo || 'Item'))
          .join(', ');

        const descricao = idOrigem
          ? `Importado via Lista Simples #${idOrigem} - ${resumoItens}`
          : `Importado - ${resumoItens}`;

        payload.push({
          clienteNome,
          vendedor: sale.vendedor,
          tipoEntrega: sale.tipoEntrega,
          itens: sale.itens,
          valor,
          custo,
          lucro,
          percentualLucro,
          dataPagamento,
          status: sale.status,
          metodo: sale.metodo,
          descricao,
          garantia: garantiaPadrao,
          descontoTotal: 0,
          taxa_cartao: 0,
          loja_id: usuario.lojaId,
        });
      }

      if (payload.length === 0) {
        alert('Nenhuma venda nova para importar. Todas já estavam cadastradas no sistema.');
        return;
      }

      // Inserção em lotes de 100 para evitar sobrecarga de payload
      const BATCH_SIZE = 100;
      for (let i = 0; i < payload.length; i += BATCH_SIZE) {
        const chunk = payload.slice(i, i + BATCH_SIZE);
        const { error: insertError } = await supabase.from('vendas').insert(chunk);
        if (insertError) throw insertError;
      }

      await carregarVendas();
      toast.success(`Importação concluída com sucesso: ${payload.length} vendas importadas!`);
    } catch (importError: any) {
      console.error('Erro ao importar vendas:', importError);
      alert(`Erro ao importar vendas: ${importError?.message || 'Falha desconhecida'}`);
    } finally {
      event.target.value = '';
    }
  };

  const handleGerarCupomTermico = async (venda: Venda) => {
    try {
      // Busca dados completos da loja no banco ou do config
      let storeData = {
        nomeLoja: config?.nomeLoja || 'Phone Center',
        enderecoLoja: config?.enderecoLoja && config.enderecoLoja !== 'Endereço não configurado' ? config.enderecoLoja : '',
        cnpjLoja: config?.cnpjLoja && config.cnpjLoja !== 'Não informado' ? config.cnpjLoja : '',
        telefoneLoja: config?.telefoneLoja && config.telefoneLoja !== 'Não informado' ? config.telefoneLoja : '',
        emailLoja: config?.emailLoja || '',
        logoLoja: config?.logoLoja || null,
        assinaturaLoja: config?.assinaturaLoja || null,
      };

      const targetLojaId = (venda as any).loja_id || (venda as any).lojaId || usuario?.lojaId;
      let dbLoja: any = null;
      if (targetLojaId) {
        const { data: found } = await supabase
          .from('lojas')
          .select('*')
          .eq('id', targetLojaId)
          .maybeSingle();
        dbLoja = found;
      }

      if (dbLoja) {
        storeData = {
          nomeLoja: dbLoja.nome || storeData.nomeLoja,
          enderecoLoja: dbLoja.endereco || storeData.enderecoLoja,
          cnpjLoja: dbLoja.cnpj || storeData.cnpjLoja,
          telefoneLoja: dbLoja.telefone || storeData.telefoneLoja,
          emailLoja: dbLoja.email || storeData.emailLoja,
          logoLoja: dbLoja.logo_url || storeData.logoLoja,
          assinaturaLoja: dbLoja.assinatura_url || storeData.assinaturaLoja,
        };
      }

      const logoHtml = storeData.logoLoja ? `<img src="${storeData.logoLoja}" style="max-height: 54px; max-width: 130px; margin: 0 auto 8px auto; display: block;" />` : '';
      const assinaturaEmpresaUrl = storeData.assinaturaLoja;
      const itensHtml = (venda.itens && venda.itens.length > 0 ? venda.itens : [{ descricao: venda.descricao || 'Produto/serviço', quantidade: 1, valorExibir: venda.valor, total: venda.valor, desconto: venda.descontoTotal || 0, observacao: '' }])
        .map(item => `
          <div style="margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px dashed #222;">
            <div style="display: flex; justify-content: space-between; gap: 8px; font-weight: 600;">
              <span>${item.descricao}</span>
              <span>R$ ${item.total.toFixed(2).replace('.', ',')}</span>
            </div>
            <div style="font-size: 10px; color: #444; margin-top: 3px;">
              ${item.quantidade}x R$ ${item.valorExibir.toFixed(2).replace('.', ',')} ${(item.desconto > 0 ? `| Desc. R$ ${item.desconto.toFixed(2).replace('.', ',')}` : '')}
            </div>
            ${item.observacao ? `<div style="font-size: 10px; color: #666; margin-top: 2px;">${item.observacao}</div>` : ''}
          </div>
        `).join('');

      const formatarMetodoCupom = (m: string) => {
        const map: Record<string, string> = {
          pix: 'PIX',
          dinheiro: 'DINHEIRO',
          cartao_credito: 'CARTÃO DE CRÉDITO',
          cartao_debito: 'CARTÃO DE DÉBITO',
          parcelado: 'PARCELADO',
          trade_in: '🔁 APARELHO NA TROCA',
          outros: 'OUTROS',
        };
        return map[String(m || '').toLowerCase()] || String(m || 'PIX').toUpperCase();
      };

      // Identifica se há Trade-In / Aparelho na Troca
      const tradeInPagamentoCupom = (venda as any).pagamentos && Array.isArray((venda as any).pagamentos)
        ? (venda as any).pagamentos.find((p: any) => p.metodo === 'trade_in' || String(p.metodo || '').toLowerCase().includes('troca'))
        : null;

      const tradeInInfoCupom = (venda as any).tradeIn || (venda as any).trade_in || (venda as any).aparelhoTroca || (tradeInPagamentoCupom ? {
        modelo: tradeInPagamentoCupom.descricao || tradeInPagamentoCupom.observacao || 'Aparelho na Troca',
        valor: Number(tradeInPagamentoCupom.valor || 0),
        imei: tradeInPagamentoCupom.imei || null,
      } : null);

      const valorEntradaCupom = Number(tradeInInfoCupom?.valor || tradeInPagamentoCupom?.valor || (venda as any).valorEntradaTroca || 0);
      const isUpgradeCupom = Boolean(valorEntradaCupom > 0 || (tradeInInfoCupom && tradeInInfoCupom.modelo));
      const valorTotalCupom = Number(venda.valorTotal || venda.valor || 0);
      const valorVoltaCupom = isUpgradeCupom && valorEntradaCupom > 0
        ? ((venda as any).valorVolta ? Number((venda as any).valorVolta) : Math.max(0, valorTotalCupom - valorEntradaCupom))
        : valorTotalCupom;

      const pagamentosCupomTexto = (venda as any).pagamentos && Array.isArray((venda as any).pagamentos) && (venda as any).pagamentos.length > 0
        ? (venda as any).pagamentos.map((p: any) => {
            const label = formatarMetodoCupom(p.metodo);
            const valorStr = p.valor ? ` R$ ${Number(p.valor).toFixed(2).replace('.', ',')}` : '';
            const parcStr = p.parcelas && p.parcelas > 1 ? ` (${p.parcelas}x)` : '';
            return `${label}${parcStr}${valorStr}`;
          }).join(' + ')
        : formatarMetodoCupom(venda.metodo || (venda as any).formaPagamento || 'PIX');

      const tradeInCupomHtml = isUpgradeCupom && valorEntradaCupom > 0
        ? `
          <div style="margin-bottom: 8px; padding: 6px; border: 1px dashed #166534; background: #f0fdf4; border-radius: 4px;">
            <div style="font-weight: 700; font-size: 10px; color: #166534;">🔁 ENTRADA: APARELHO RECEBIDO NA TROCA</div>
            <div style="display: flex; justify-content: space-between; gap: 8px; font-weight: 600; font-size: 11px;">
              <span>${[tradeInInfoCupom?.marca, tradeInInfoCupom?.modelo || 'Aparelho na Troca', tradeInInfoCupom?.capacidade, tradeInInfoCupom?.cor].filter(Boolean).join(' ')}</span>
              <span style="color: #166534;">- R$ ${valorEntradaCupom.toFixed(2).replace('.', ',')}</span>
            </div>
            ${tradeInInfoCupom?.imei ? `<div style="font-size: 9px; color: #444;">IMEI: ${tradeInInfoCupom.imei}</div>` : ''}
          </div>
        `
        : '';

      const publicReceiptUrl = `${window.location.origin}/recibo/${venda.id}`;
      const qrData = encodeURIComponent(publicReceiptUrl);
      const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${qrData}`;

      const cupomHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Recibo de Venda #${venda.id.slice(-6).toUpperCase()}</title>
          <style>
            html { color-scheme: light; background: #fff !important; }
            body { font-family: 'Courier New', Courier, monospace; font-size: 12px; color: #000; background: #fff !important; margin: 0; padding: 12px; width: 100%; max-width: 320px; }
            @page { size: 80mm auto; margin: 3mm; }
            @media print { body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; } }
            .center { text-align: center; }
            .bold { font-weight: 700; }
            .divider { border-top: 1px dashed #000; margin: 8px 0; }
            .small { font-size: 10px; }
            .signature-image { max-width: 120px; max-height: 44px; object-fit: contain; margin: 0 auto -8px auto; display: block; }
            .signature-box { text-align: center; margin-top: 8px; }
            .signature-label { font-size: 10px; font-weight: 700; }
          </style>
        </head>
        <body>
          <div class="center">
            ${logoHtml}
            <div class="bold" style="font-size: 16px;">${storeData.nomeLoja}</div>
            ${storeData.enderecoLoja ? `<div class="small">${storeData.enderecoLoja}</div>` : ''}
            ${(storeData.cnpjLoja || storeData.telefoneLoja) ? `<div class="small">${storeData.cnpjLoja ? `CNPJ: ${storeData.cnpjLoja}` : ''} ${storeData.telefoneLoja ? `| Tel: ${storeData.telefoneLoja}` : ''}</div>` : ''}
            <div class="small" style="margin-top: 2px;">Assistência Técnica e Vendas</div>
          </div>
          <div class="divider"></div>
          <div class="bold">RECIBO DE VENDA</div>
          <div class="small">Nº ${venda.id.slice(-6).toUpperCase()}</div>
          <div class="small">Data: ${new Date(venda.dataPagamento).toLocaleString('pt-BR')}</div>
          <div class="small">Cliente: ${venda.clienteNome || 'Não informado'}</div>
          <div class="small">Vendedor: ${venda.vendedor || 'Não informado'}</div>
          <div class="small">Forma(s) de Pagto: <b>${pagamentosCupomTexto}</b></div>
          <div class="divider"></div>
          ${itensHtml}
          ${tradeInCupomHtml}
          <div class="divider"></div>
          ${isUpgradeCupom && valorEntradaCupom > 0 ? `
            <div style="display: flex; justify-content: space-between; font-size: 11px; color: #444;">
              <span>Subtotal:</span>
              <span>R$ ${valorTotalCupom.toFixed(2).replace('.', ',')}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 11px; color: #166534;">
              <span>(-) Entrada Troca:</span>
              <span>- R$ ${valorEntradaCupom.toFixed(2).replace('.', ',')}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; margin-top: 4px;">
              <span>(=) VOLTA PAGA:</span>
              <span>R$ ${valorVoltaCupom.toFixed(2).replace('.', ',')}</span>
            </div>
          ` : `
            <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 700;">
              <span>TOTAL:</span>
              <span>R$ ${valorTotalCupom.toFixed(2).replace('.', ',')}</span>
            </div>
          `}
          ${(venda.descontoTotal && venda.descontoTotal > 0) ? `<div class="small" style="text-align: right;">Desconto: R$ ${venda.descontoTotal.toFixed(2).replace('.', ',')}</div>` : ''}
          <div class="divider"></div>
          <div class="center" style="margin: 10px 0;">
            <img src="${qrCodeUrl}" alt="QR Code" style="width: 130px; height: 130px; object-fit: contain; margin: 0 auto; display: block;" />
            <div class="small bold" style="margin-top: 4px;">Recibo Digital & Garantia Online</div>
            <div class="small" style="font-size: 9px; color: #444;">Escaneie o QR Code para acessar no celular</div>
          </div>
          <div class="bold center">GARANTIA</div>
          <div class="small center">Válida por ${venda.garantia || '90 dias'} a partir da data da compra.</div>
          <div class="small center">Não pode molhar. Não pode abrir o aparelho.</div>
          <div class="small center">Apresente este recibo para qualquer atendimento de garantia.</div>
          <div class="divider"></div>
          <div class="signature-box">
            ${assinaturaEmpresaUrl ? `<img src="${assinaturaEmpresaUrl}" alt="Assinatura da loja" class="signature-image" onerror="this.style.display='none'" />` : ''}
            <div class="signature-label">Assinatura / Carimbo da Loja</div>
          </div>
          <div class="center small">Obrigado pela preferência!</div>
          <script>window.onload = function() { window.print(); window.onafterprint = function(){ window.close(); } }</script>
        </body>
        </html>
      `;

      const printWindow = window.open('', '_blank', 'width=380,height=700');
      if (printWindow) {
        printWindow.document.write(cupomHtml);
        printWindow.document.close();
      } else {
        alert('Por favor, permita pop-ups para imprimir o comprovante.');
      }
    } catch (err) {
      console.error('Erro ao gerar recibo térmico:', err);
      alert('Erro ao gerar comprovante de venda.');
    }
  };

  const handleEmitirFiscalManual = async (venda: Venda, tipo: 'nfce' | 'nfe' = 'nfce') => {
    try {
      toast.info(`Enviando ${tipo.toUpperCase()} para a SEFAZ...`);
      const clienteVenda = clientes.find(c => c.id === venda.clienteId);
      const res = await fetch('/api/fiscal/emitir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendaId: venda.id,
          tipo,
          lojaId: (venda as any).loja_id || usuario?.lojaId,
          destinatario: clienteVenda ? {
            nome: clienteVenda.nome,
            cpfCnpj: (clienteVenda as any).cpf || (clienteVenda as any).cnpj || '',
            email: clienteVenda.email !== 'sem@email.com' ? clienteVenda.email : undefined
          } : undefined
        })
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.mensagem || 'Falha na emissão fiscal');
      }

      if (json.sucesso && json.status === 'autorizada') {
        toast.success(`${tipo.toUpperCase()} autorizada com sucesso!`);
        if (json.urlDanfe) {
          window.open(json.urlDanfe, '_blank');
        }
      } else if (json.configurado === false) {
        toast.warning('Configure os dados fiscais da loja em Configurações > Fiscal antes de emitir.');
      } else if (json.status === 'processando') {
        toast.info(`${tipo.toUpperCase()} enviada e em processamento na SEFAZ.`);
      } else {
        toast.error(json.mensagem || 'Erro na autorização da SEFAZ.');
      }
    } catch (err: any) {
      console.error('Erro ao emitir nota fiscal:', err);
      toast.error(err?.message || 'Erro ao emitir nota fiscal.');
    }
  };

  const handleConsultarFiscalManual = async (venda: Venda) => {
    try {
      toast.info('Consultando status fiscal na SEFAZ...');
      const res = await fetch(`/api/fiscal/status/${venda.id}`);
      const json = await res.json();

      if (!res.ok) {
        toast.warning(json.mensagem || 'Nenhuma nota fiscal encontrada para esta venda.');
        return;
      }

      if (json.status === 'autorizada') {
        toast.success(`Nota Autorizada! Chave: ${json.chaveAcesso ? json.chaveAcesso.slice(-8) : ''}`);
        if (json.urlDanfe) {
          window.open(json.urlDanfe, '_blank');
        }
      } else if (json.status === 'processando') {
        toast.info('Nota em processamento na SEFAZ. Aguarde alguns instantes.');
      } else if (json.status === 'erro_autorizacao') {
        toast.error(`Erro SEFAZ: ${json.mensagem || 'Rejeição na autorização'}`);
      } else {
        toast.info(`Status atual: ${json.status || 'Pendente'}`);
      }
    } catch (err: any) {
      console.error('Erro ao consultar nota:', err);
      toast.error('Erro ao consultar status da nota fiscal.');
    }
  };

  const handleGerarReciboA4 = async (venda: Venda, clienteOverride?: Cliente | null) => {
    try {
      const nomeVendaLower = (venda.clienteNome || '').trim().toLowerCase();
      const clienteVenda =
        clienteOverride ||
        (venda.clienteId ? clientes.find((c) => c.id === venda.clienteId) : undefined) ||
        (nomeVendaLower ? clientes.find((c) => (c.nome || '').trim().toLowerCase() === nomeVendaLower) : undefined);
      
      let storeData = {
        nomeLoja: config?.nomeLoja || 'Phone Center',
        enderecoLoja: config?.enderecoLoja && config.enderecoLoja !== 'Endereço não configurado' ? config.enderecoLoja : '',
        cnpjLoja: config?.cnpjLoja && config.cnpjLoja !== 'Não informado' ? config.cnpjLoja : '',
        telefoneLoja: config?.telefoneLoja && config.telefoneLoja !== 'Não informado' ? config.telefoneLoja : '',
        emailLoja: config?.emailLoja || '',
        logoLoja: config?.logoLoja || null,
        assinaturaLoja: config?.assinaturaLoja || null,
      };

      const targetLojaId = (venda as any).loja_id || (venda as any).lojaId || usuario?.lojaId;
      let dbLoja: any = null;
      if (targetLojaId) {
        const { data: found } = await supabase
          .from('lojas')
          .select('*')
          .eq('id', targetLojaId)
          .maybeSingle();
        dbLoja = found;
      }

      if (dbLoja) {
        storeData = {
          nomeLoja: dbLoja.nome || storeData.nomeLoja,
          enderecoLoja: dbLoja.endereco || storeData.enderecoLoja,
          cnpjLoja: dbLoja.cnpj || storeData.cnpjLoja,
          telefoneLoja: dbLoja.telefone || storeData.telefoneLoja,
          emailLoja: dbLoja.email || storeData.emailLoja,
          logoLoja: dbLoja.logo_url || storeData.logoLoja,
          assinaturaLoja: dbLoja.assinatura_url || storeData.assinaturaLoja,
        };
      }

      const conteudoHtml = getReciboA4Html(venda, clienteVenda, false, storeData);

      const printWindow = window.open('', '_blank');
      if (printWindow) { 
        printWindow.document.write(conteudoHtml); 
        printWindow.document.close(); 
      } else { 
        alert("Por favor, permita pop-ups no navegador para imprimir o comprovante."); 
      }
    } catch (err) {
      console.error("Erro ao gerar nota:", err);
      alert("Erro ao gerar comprovante de venda.");
    }
  };

  const temFiltroVendaAtivo = Boolean(
    filtroBusca ||
      filtroStatus ||
      filtroMetodo ||
      filtroVendedor ||
      filtroDataInicio ||
      filtroDataFim ||
      ordenarPor !== 'data' ||
      direcaoOrdenacao !== 'desc'
  );

  const limparFiltrosVenda = () => {
    setFiltroBusca('');
    setFiltroStatus('');
    setFiltroMetodo('');
    setFiltroVendedor('');
    setFiltroDataInicio('');
    setFiltroDataFim('');
    setOrdenarPor('data');
    setDirecaoOrdenacao('desc');
  };

  const formatarMoedaVendaKpi = (valor: number) =>
    Number(valor || 0).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 0,
    });

  return (
    <div className="panel-shell relative min-h-[calc(100dvh-12.625rem)] sm:min-h-[calc(100dvh-13.125rem)] space-y-3 pt-1 pb-40 sm:pb-8 transition-all duration-300">
      {/* Cabeçalho mobile compacto e limpo */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Vendas
            </h1>
            <span className="shrink-0 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 tabular-nums">
              {resumoVendasPeriodo.totalValidas}{' '}
              {filtroPeriodo === 'mes' ? 'no mês' : 'total'}
            </span>
          </div>

          <Button
            onClick={() => {
              openPOSModal();
              if (editingId) setEditingId(null);
            }}
            className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-extrabold rounded-xl px-3.5 h-9 text-xs sm:text-sm shadow-lg shadow-emerald-950/30 flex items-center gap-1.5 border border-emerald-300/30 transition-all active:scale-[0.98] shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>Nova Venda</span>
          </Button>
        </div>

        {/* Fica FORA do dropdown de propósito: dentro dele o Radix desmonta o
            input ao fechar o menu, e importInputRef.current?.click() vira no-op. */}
        <input
          ref={importInputRef}
          type="file"
          accept=".csv,.xls,.xlsx"
          onChange={handleImportVendas}
          className="hidden"
        />

        {/* Ações secundárias em faixa horizontal compacta */}
        <div className="scroll-row no-scrollbar w-full flex items-center gap-1.5 overflow-x-auto touch-pan-x overscroll-contain pb-0.5">
          {podeVerFinanceiro && (
            <button
              type="button"
              onClick={() => setModoBalcao((prev) => !prev)}
              title={
                modoBalcao
                  ? 'Modo Balcão ativo (lucro e faturamento ocultos). Clique para mostrar.'
                  : 'Ativar Modo Balcão para ocultar lucro e faturamento na frente do cliente'
              }
              className={cn(
                'h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer backdrop-blur-md',
                modoBalcao
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-300 border-white/10'
              )}
            >
              {modoBalcao ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{modoBalcao ? 'Oculto' : 'Balcão'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVincularVendidoModal(true)}
            className="h-8 px-2.5 rounded-xl bg-slate-900/60 hover:bg-slate-800/80 text-cyan-300 border border-cyan-500/25 text-[11px] font-bold flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer backdrop-blur-md"
            title="Vincular aparelho já baixado do estoque a um cliente para gerar notinha"
          >
            <Repeat className="h-3.5 w-3.5 text-cyan-400" />
            <span>Vincular Vendido</span>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-8 px-2.5 rounded-xl bg-slate-900/60 hover:bg-slate-800/80 text-slate-300 border border-white/10 text-[11px] font-bold flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer backdrop-blur-md"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-blue-400" />
                <span>Importar / Exportar</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56 bg-slate-900/95 border border-white/10 text-slate-100 p-1.5 rounded-2xl shadow-2xl backdrop-blur-xl z-[1000]"
            >
              <DropdownMenuItem
                onClick={handleExportVendas}
                className="rounded-xl hover:bg-slate-800 cursor-pointer"
              >
                <Download className="mr-2 h-4 w-4 text-blue-400" />
                Exportar vendas
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={handleOpenImportVendas}
                className="rounded-xl hover:bg-slate-800 cursor-pointer"
              >
                <Upload className="mr-2 h-4 w-4 text-cyan-400" />
                Importar CSV
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setShowImportarPedidoModal(true)}
                className="rounded-xl hover:bg-slate-800 cursor-pointer"
              >
                <FileInput className="mr-2 h-4 w-4 text-emerald-400" />
                Importar pedido
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-white/10 my-1" />
              <DropdownMenuItem
                onClick={handleOpenDeleteAllModal}
                disabled={vendas.length === 0}
                className="rounded-xl text-rose-400 focus:bg-rose-500/10 focus:text-rose-300 cursor-pointer"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Apagar todas
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* KPIs super compactos em grade enxuta */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => {
            setFiltroCanal('todos');
            setFiltroStatus('');
          }}
          className={cn(
            'relative overflow-hidden text-left rounded-2xl p-2.5 sm:p-3 border transition-all duration-200 backdrop-blur-xl cursor-pointer',
            filtroCanal === 'todos' && !filtroStatus
              ? 'bg-slate-900/80 border-cyan-500/50 shadow-md shadow-cyan-950/20'
              : 'bg-slate-900/60 border-white/10 hover:border-white/20'
          )}
        >
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
              {ocultarLucro ? 'Realizadas' : 'Faturamento'}
            </span>
            <div className="w-6 h-6 rounded-lg bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
              {ocultarLucro ? (
                <ShoppingBag className="w-3.5 h-3.5" />
              ) : (
                <DollarSign className="w-3.5 h-3.5" />
              )}
            </div>
          </div>
          <p className="text-base sm:text-xl font-black text-white tabular-nums truncate leading-tight">
            {ocultarLucro
              ? resumoVendasPeriodo.totalValidas
              : formatarMoedaVendaKpi(resumoVendasPeriodo.faturamentoTotal)}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
            {ocultarLucro
              ? `${resumoVendasPeriodo.totalVarejo} var. • ${resumoVendasPeriodo.totalAtacado} atac.`
              : `${resumoVendasPeriodo.totalValidas} vendas • Ticket ${formatarMoedaVendaKpi(resumoVendasPeriodo.ticketMedio)}`}
          </p>
        </button>

        {!ocultarLucro ? (
          <div className="text-left rounded-2xl p-2.5 sm:p-3 border bg-slate-900/60 border-white/10 backdrop-blur-xl">
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
                Lucro Líq.
              </span>
              <div className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
            </div>
            <p
              className={cn(
                'text-base sm:text-xl font-black tabular-nums truncate leading-tight',
                resumoVendasPeriodo.lucroTotal >= 0
                  ? 'text-emerald-300'
                  : 'text-rose-400'
              )}
            >
              {formatarMoedaVendaKpi(resumoVendasPeriodo.lucroTotal)}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5 truncate">
              Margem {resumoVendasPeriodo.margemMedia.toFixed(1)}%
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setFiltroCanal('todos');
              setFiltroStatus((prev) => (prev === 'pago' ? '' : 'pago'));
            }}
            className={cn(
              'text-left rounded-2xl p-2.5 sm:p-3 border transition-all duration-200 backdrop-blur-xl cursor-pointer',
              filtroStatus === 'pago'
                ? 'bg-slate-900/80 border-emerald-500/50 shadow-md shadow-emerald-950/20'
                : 'bg-slate-900/60 border-white/10 hover:border-white/20'
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
                Pagas
              </span>
              <div className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
            </div>
            <p className="text-base sm:text-xl font-black text-white tabular-nums leading-tight">
              {resumoVendasPeriodo.vendasPagas}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5 truncate">
              {resumoVendasPeriodo.vendasEmAberto} em aberto
            </p>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            setFiltroCanal((prev) => (prev === 'pendentes' ? 'varejo' : 'pendentes'))
          }
          className={cn(
            'text-left rounded-2xl p-2.5 sm:p-3 border transition-all duration-200 backdrop-blur-xl cursor-pointer',
            filtroCanal === 'pendentes'
              ? 'bg-slate-900/80 border-amber-500/50 shadow-md shadow-amber-950/20'
              : contagemCanais.pendentes > 0
                ? 'bg-slate-900/60 border-amber-500/30 hover:border-amber-500/50'
                : 'bg-slate-900/60 border-white/10 hover:border-white/20'
          )}
        >
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
              Pendentes
            </span>
            <div className="w-6 h-6 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className={cn(
            'text-base sm:text-xl font-black tabular-nums leading-tight',
            contagemCanais.pendentes > 0 ? 'text-amber-300' : 'text-white'
          )}>
            {contagemCanais.pendentes}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
            {contagemCanais.pendentes > 0
              ? 'Notinhas p/ completar'
              : 'Tudo completo'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            if (resumoVendasPeriodo.vendasEmAberto > 0 || filtroStatus === 'pendente') {
              setFiltroCanal('todos');
              setFiltroStatus((prev) => (prev === 'pendente' ? '' : 'pendente'));
            } else if (resumoVendasPeriodo.totalCanceladas > 0) {
              setFiltroCanal('todos');
              setFiltroStatus((prev) => (prev === 'cancelado' ? '' : 'cancelado'));
            } else {
              setFiltroCanal('atacado');
            }
          }}
          className={cn(
            'text-left rounded-2xl p-2.5 sm:p-3 border transition-all duration-200 backdrop-blur-xl cursor-pointer',
            filtroStatus === 'pendente' || filtroStatus === 'cancelado'
              ? 'bg-slate-900/80 border-blue-500/50 shadow-md shadow-blue-950/20'
              : 'bg-slate-900/60 border-white/10 hover:border-white/20'
          )}
        >
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
              {resumoVendasPeriodo.vendasEmAberto > 0
                ? 'Em Aberto'
                : resumoVendasPeriodo.totalCanceladas > 0
                  ? 'Canceladas'
                  : 'Atacado'}
            </span>
            <div className="w-6 h-6 rounded-lg bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
              {resumoVendasPeriodo.vendasEmAberto > 0 ? (
                <Clock className="w-3.5 h-3.5" />
              ) : resumoVendasPeriodo.totalCanceladas > 0 ? (
                <XCircle className="w-3.5 h-3.5" />
              ) : (
                <Package className="w-3.5 h-3.5" />
              )}
            </div>
          </div>
          <p className="text-base sm:text-xl font-black text-white tabular-nums leading-tight">
            {resumoVendasPeriodo.vendasEmAberto > 0
              ? resumoVendasPeriodo.vendasEmAberto
              : resumoVendasPeriodo.totalCanceladas > 0
                ? resumoVendasPeriodo.totalCanceladas
                : resumoVendasPeriodo.totalAtacado}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
            {resumoVendasPeriodo.vendasEmAberto > 0
              ? !ocultarLucro && resumoVendasPeriodo.valorEmAberto > 0
                ? `Receber ${formatarMoedaVendaKpi(resumoVendasPeriodo.valorEmAberto)}`
                : 'Aguard. pagto'
              : resumoVendasPeriodo.totalCanceladas > 0
                ? 'Fora do total'
                : 'Lojistas'}
          </p>
        </button>
      </div>

        {/* Modal PDV Completo */}
        {isClient && (showPOS || closingPOS) && createPortal(
            <div
             className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-hidden transition-opacity duration-300 ${closingPOS ? 'opacity-0' : 'opacity-100'}`}
            >
             <div className={`relative flex flex-col w-full max-w-[1360px] max-h-full overflow-hidden rounded-[1.5rem] bg-white/10 dark:bg-slate-900/60 backdrop-blur-3xl border border-white/20 shadow-[0_0_50px_rgba(0,0,0,0.5)] transition-all duration-300 will-change-transform ${closingPOS ? 'scale-95 opacity-0' : 'scale-100 opacity-100'}`}>
              {showSaleCelebration && (
                <div className="sale-success-overlay">
                  <div className="sale-success-badge">🎉 PARABENS PELA VENDA 🎉</div>
                  {SALE_EMOJIS.map((emoji, index) => (
                    <span
                      key={`${emoji}-${index}`}
                      className="sale-success-emoji"
                      style={{
                        ['--emoji-x' as const]: `${12 + index * 14}`,
                        ['--emoji-delay' as const]: `${index * 70}`,
                      } as React.CSSProperties}
                    >
                      {emoji}
                    </span>
                  ))}
                  {Array.from({ length: 18 }).map((_, index) => (
                    <span
                      key={index}
                      className="sale-confetti"
                      style={{
                        ['--confetti-x' as const]: `${6 + index * 5}`,
                        ['--confetti-delay' as const]: `${index * 32}`,
                        ['--confetti-rotate' as const]: `${(index % 6) * 24}`,
                        ['--confetti-drift' as const]: `${(index % 2 === 0 ? 1 : -1) * (28 + index * 3)}`,
                        ['--confetti-hue' as const]: `${200 + (index % 5) * 22}`,
                      } as React.CSSProperties}
                    />
                  ))}
                </div>
              )}
              
              {/* Header do PDV */}
              <div className="modal-header !py-2.5 !px-4 backdrop-blur-xl">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-5 h-5 text-blue-500" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="modal-title leading-tight">{editingId ? 'Editar Venda' : 'Nova Venda'}</h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {carrinho.length === 0 ? 'Adicione os itens e depois o pagamento' : `${carrinho.length} ${carrinho.length === 1 ? 'item' : 'itens'} · ${brl(totalFinal)}`}
                    </p>
                  </div>
                </div>
                <Button variant="ghost" size="icon" onClick={() => closePOSModal()} title="Fechar">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <div className="modal-body modal-scrollbar !pt-2 !pb-1.5 !px-2.5 flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-start">
                  <div className="xl:col-span-8 space-y-2.5">
                
                {/* Seção 1: Dados da Venda */}
                <GlassCard className="!p-3 bg-white/40 dark:bg-white/5 rounded-2xl border-white/10">
                  <h3 className={PDV_TITULO}>
                    <User className="w-4 h-4" /> Cliente e venda
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="col-span-2 min-w-0">
                      <label className={PDV_ROTULO}>Cliente</label>
                      <div className="flex gap-2 min-w-0">
                        <select
                          className="input-glass min-w-0 flex-1"
                          value={posDados.clienteId}
                          onChange={(e) => {
                            const cliente = clientes.find(c => c.id === e.target.value);
                            setPosDados({ ...posDados, clienteId: e.target.value, clienteNome: cliente?.nome || '' });
                          }}
                        >
                          <option value="">Cliente</option>
                          {clientes.map(c => (
                            <option key={c.id} value={c.id}>{c.nome}</option>
                          ))}
                        </select>
                        <Button type="button" size="icon" variant="outline" onClick={() => setShowNovoCliente(true)} title="Cadastrar cliente" className="h-11 w-11 shrink-0 bg-white/50 backdrop-blur">
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <label className={PDV_ROTULO}>Vendedor</label>
                      <select
                        className="input-glass"
                        value={posDados.vendedor}
                        onChange={e => setPosDados({...posDados, vendedor: e.target.value})}
                      >
                        <option value="">Vendedor</option>
                        {tecnicos.map(t => <option key={t.id} value={t.nome}>{t.nome}</option>)}
                      </select>
                    </div>

                    {pdvCompleto && (<>
                    <div className="min-w-0">
                      <label className={PDV_ROTULO}>Tipo</label>
                      <select
                        className="input-glass"
                        value={posDados.tipoVenda}
                        onChange={e => setPosDados({...posDados, tipoVenda: e.target.value})}
                      >
                        <option>Venda</option>
                        <option>Orçamento</option>
                        <option>Troca</option>
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label className={PDV_ROTULO}>Entrega</label>
                      <select
                        className="input-glass"
                        value={posDados.tipoEntrega}
                        onChange={e => setPosDados({...posDados, tipoEntrega: e.target.value})}
                      >
                        <option>Retirada</option>
                        <option>Entrega</option>
                        <option>Correios</option>
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label className={PDV_ROTULO}>Data</label>
                      <input
                        type="date"
                        title="Data da Venda"
                        className="input-glass h-11 px-2"
                        value={posDados.dataVenda ? posDados.dataVenda.split('T')[0] : new Date().toISOString().split('T')[0]}
                        onChange={e => {
                          const novaData = e.target.value;
                          const horaAtual = posDados.dataVenda && posDados.dataVenda.includes('T')
                            ? posDados.dataVenda.split('T')[1].slice(0, 5)
                            : new Date().toTimeString().slice(0, 5);
                          setPosDados({ ...posDados, dataVenda: `${novaData}T${horaAtual}` });
                        }}
                      />
                    </div>

                    <div className="min-w-0">
                      <label className={PDV_ROTULO}>Hora</label>
                      <input
                        type="time"
                        title="Horário da Venda"
                        className="input-glass h-11 px-2"
                        value={posDados.dataVenda && posDados.dataVenda.includes('T')
                          ? posDados.dataVenda.split('T')[1].slice(0, 5)
                          : new Date().toTimeString().slice(0, 5)}
                        onChange={e => {
                          const novaHora = e.target.value;
                          const dataAtual = posDados.dataVenda
                            ? posDados.dataVenda.split('T')[0]
                            : new Date().toISOString().split('T')[0];
                          setPosDados({ ...posDados, dataVenda: `${dataAtual}T${novaHora}` });
                        }}
                      />
                    </div>
                    </>)}
                  </div>
                  {isModoLite && !editingId && (
                    <button type="button" onClick={() => setPdvMaisOpcoes((v) => !v)} className="mt-2.5 text-xs font-semibold text-cyan-500 hover:text-cyan-400 underline underline-offset-2 cursor-pointer self-start">
                      {pdvMaisOpcoes ? 'Menos opções' : 'Mais opções (data, entrega, custo, desconto por item, garantia)'}
                    </button>
                  )}
                </GlassCard>

                {/* Seção 2: Itens da Venda */}
                {/* Div comum, não GlassCard: o GlassCard corta o que passa da borda, e a lista de produtos abre para fora. */}
                <div className="relative z-20 glass !p-3 bg-white/40 dark:bg-white/5 rounded-2xl border-white/10">
                  <h3 className={PDV_TITULO}>
                    <ShoppingCart className="w-4 h-4" /> Itens
                  </h3>
                  <div className="space-y-2.5">
                    {/* Input de Item */}
                    <div className="rounded-xl border border-white/10 bg-white/30 dark:bg-black/30 p-2.5 space-y-2.5">
                      <div>
                      <label className={PDV_ROTULO}>Produto (busque por modelo, IMEI ou código)</label>
                      <div className="flex gap-2 min-w-0">
                        <ProdutoCombobox
                          aparelhos={aparelhos}
                          value={posItem.aparelhoId || ''}
                          onCadastrarNovo={(termo) =>
                            abrirCadastroRapido(/^[\d\s-]+$/.test(termo) ? { identificador: termo } : { modelo: termo })
                          }
                          onChange={(aparelhoId) => {
                            const aparelho = aparelhos.find(a => a.id === aparelhoId);
                            const custo = resolveAparelhoCusto(aparelho);
                            setPosItem({
                              ...posItem,
                              aparelhoId,
                              descricao: aparelho ? `${aparelho.marca} ${aparelho.modelo}` : '',
                              valorExibir: aparelho ? aparelho.preco : 0,
                              valorInterno: aparelho ? custo : 0
                            });
                          }}
                        />
                        <Button type="button" size="icon" variant="outline" onClick={() => setShowBarcodeScanner(true)} title="Escanear Código de Barras / Câmera" className="h-11 w-11 shrink-0 bg-cyan-500/20 text-cyan-400 border-cyan-500/40 hover:bg-cyan-500/30 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
                          <Camera className="h-5 w-5" />
                        </Button>
                        <Button type="button" size="icon" variant="outline" onClick={() => abrirCadastroRapido()} title="Cadastrar aparelho (F4)" className="h-11 w-11 shrink-0 bg-white/50 backdrop-blur transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                      </div>

                      <div className={pdvCompleto ? "grid grid-cols-2 sm:grid-cols-[72px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] gap-2 items-end" : "grid grid-cols-2 sm:grid-cols-[72px_minmax(0,1fr)_auto] gap-2 items-end"}>
                      <div>
                        <label className={PDV_ROTULO}>Qtd</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          min="1"
                          className="input-glass h-11 transition-all duration-200 hover:shadow-md focus:shadow-lg"
                          value={posItem.quantidade}
                          onChange={e => setPosItem({...posItem, quantidade: parseInt(e.target.value.replace(/\D/g, '')) || 1})}
                        />
                      </div>

                      <div className={pdvCompleto ? undefined : 'hidden'}>
                        <label className={PDV_ROTULO}>Custo (R$)</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          className="input-glass h-11 border-blue-500/30 transition-all duration-200 hover:shadow-md focus:shadow-lg"
                          placeholder="0,00"
                          value={formatCurrencyField(posItem.valorInterno || 0)}
                          onChange={e => setPosItem({...posItem, valorInterno: parseCurrencyField(e.target.value)})}
                        />
                      </div>

                      <div>
                        <label className={`${PDV_ROTULO} !text-emerald-500`}>Preço de venda (R$)</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          className="input-glass h-11 border-emerald-500/40 font-bold transition-all duration-200 hover:shadow-md focus:shadow-lg"
                          placeholder="0,00"
                          value={formatCurrencyField(posItem.valorExibir || 0)}
                          onChange={e => setPosItem({...posItem, valorExibir: parseCurrencyField(e.target.value)})}
                        />
                      </div>

                      <div className={pdvCompleto ? undefined : 'hidden'}>
                        <label className={PDV_ROTULO}>Desconto no item</label>
                        <div className="flex h-11 overflow-hidden rounded-xl border border-white/10 bg-white/20 dark:bg-black/20 transition-all duration-200 focus-within:border-blue-500/50 focus-within:ring-2 focus-within:ring-blue-500/15">
                          <input
                            type="text"
                            inputMode="numeric"
                            className="min-w-0 flex-1 border-0 bg-transparent px-3 text-sm outline-none placeholder:text-gray-400 dark:placeholder:text-gray-500"
                            placeholder="0,00"
                            value={formatCurrencyField(posItem.desconto || 0)}
                            onChange={e => setPosItem({...posItem, desconto: parseCurrencyField(e.target.value)})}
                          />
                          <div className="flex shrink-0 items-center gap-1 border-l border-white/10 px-1.5">
                            <button
                              type="button"
                              onClick={() => setPosItem({...posItem, tipoDesconto: 'R$'})}
                              className={`h-7 min-w-7 rounded-full px-2 text-[10px] font-bold transition-all duration-200 ${posItem.tipoDesconto === 'R$' ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25' : 'bg-white/70 text-slate-700 hover:bg-white dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20'}`}
                            >
                              R$
                            </button>
                            <button
                              type="button"
                              onClick={() => setPosItem({...posItem, tipoDesconto: '%'})}
                              className={`h-7 min-w-7 rounded-full px-2 text-[10px] font-bold transition-all duration-200 ${posItem.tipoDesconto === '%' ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25' : 'bg-white/70 text-slate-700 hover:bg-white dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20'}`}
                            >
                              %
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="col-span-2 sm:col-span-1">
                        <Button onClick={handleAddItem} className="w-full h-11 px-4 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-500/20">
                          <Plus className="w-4 h-4" /> Adicionar
                        </Button>
                      </div>
                      </div>
                    </div>

                    {/* Tabela de Itens */}
                    {carrinho.length > 0 ? (
                      <div className="border border-white/10 rounded-xl overflow-x-auto">
                        <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-white/20 dark:bg-black/20 text-xs uppercase text-gray-500">
                          <tr>
                            <th className="p-1.5 text-left">Produto</th>
                            <th className="p-1.5 text-center">Qtd</th>
                            <th className="p-1.5 text-right">Custo Unit.</th>
                            <th className="p-1.5 text-right">Vlr Unit.</th>
                            <th className="p-1.5 text-right">Desc.</th>
                            <th className="p-1.5 text-right">Total</th>
                            <th className="p-1.5 text-center">Ação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {carrinho.map(item => itemEditando?.id === item.id ? (
                            <tr key={item.id} className="bg-blue-500/5">
                              <td className="p-1.5 space-y-1">
                                <input
                                  className="input-glass h-8 w-full text-xs"
                                  value={itemEditando.descricao}
                                  onChange={(e) => setItemEditando({ ...itemEditando, descricao: e.target.value })}
                                  placeholder="Produto"
                                  aria-label="Produto"
                                />
                                <input
                                  className="input-glass h-7 w-full text-[11px]"
                                  value={itemEditando.observacao}
                                  onChange={(e) => setItemEditando({ ...itemEditando, observacao: e.target.value })}
                                  placeholder="IMEI: ... / observação"
                                  aria-label="IMEI ou observação"
                                />
                              </td>
                              <td className="p-1.5 text-center">
                                <input
                                  type="number"
                                  min={1}
                                  className="input-glass h-8 w-14 text-center text-xs"
                                  value={itemEditando.quantidade}
                                  onChange={(e) => setItemEditando({ ...itemEditando, quantidade: Number(e.target.value) || 1 })}
                                  aria-label="Quantidade"
                                />
                              </td>
                              <td className="p-1.5 text-right">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="input-glass h-8 w-24 text-right text-xs"
                                  value={formatCurrencyField(itemEditando.valorInterno)}
                                  onChange={(e) => setItemEditando({ ...itemEditando, valorInterno: parseCurrencyField(e.target.value) })}
                                  aria-label="Custo unitário"
                                />
                              </td>
                              <td className="p-1.5 text-right">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="input-glass h-8 w-24 text-right text-xs"
                                  value={formatCurrencyField(itemEditando.valorExibir)}
                                  onChange={(e) => setItemEditando({ ...itemEditando, valorExibir: parseCurrencyField(e.target.value) })}
                                  aria-label="Valor unitário"
                                />
                              </td>
                              <td className="p-1.5 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    className="input-glass h-8 w-16 text-right text-xs"
                                    value={formatCurrencyField(itemEditando.desconto)}
                                    onChange={(e) => setItemEditando({ ...itemEditando, desconto: parseCurrencyField(e.target.value) })}
                                    aria-label="Desconto"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setItemEditando({ ...itemEditando, tipoDesconto: itemEditando.tipoDesconto === '%' ? 'R$' : '%' })}
                                    className="h-7 min-w-7 rounded-full px-1.5 text-[10px] font-bold bg-white/10 hover:bg-white/20"
                                    title="Alternar desconto em R$ ou %"
                                  >
                                    {itemEditando.tipoDesconto}
                                  </button>
                                </div>
                              </td>
                              <td className="p-1.5 text-right font-bold">
                                {brl(aplicarEdicaoItem(item, itemEditando).total)}
                              </td>
                              <td className="p-1.5 text-center">
                                <div className="flex items-center justify-center gap-2">
                                  <button type="button" onClick={salvarEdicaoItem} className="text-emerald-500 hover:text-emerald-400" title="Salvar item">
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button type="button" onClick={() => setItemEditando(null)} className="text-slate-400 hover:text-white" title="Cancelar edição">
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            <tr key={item.id} className="hover:bg-white/5">
                              <td className="p-2 font-semibold">{item.descricao} <span className="text-[10px] font-normal text-gray-400 block">{item.observacao}</span></td>
                              <td className="p-2 text-center tabular-nums">{item.quantidade}</td>
                              <td className="p-2 text-right text-slate-500 dark:text-slate-400 tabular-nums">{brl(item.valorInterno)}</td>
                              <td className="p-2 text-right tabular-nums">{brl(item.valorExibir)}</td>
                              <td className="p-1.5 text-right text-red-500">
                                {item.desconto > 0 ? `-${item.tipoDesconto === 'R$' ? 'R$' : ''}${item.desconto}${item.tipoDesconto === '%' ? '%' : ''}` : '-'}
                              </td>
                              <td className="p-2 text-right font-bold tabular-nums">{brl(item.total)}</td>
                              <td className="p-1.5 text-center">
                                <div className="flex items-center justify-center gap-2">
                                  <button type="button" onClick={() => setItemEditando({ ...item })} className="text-blue-400 hover:text-blue-300" title="Editar item">
                                    <Edit className="w-4 h-4" />
                                  </button>
                                  <button type="button" onClick={() => handleRemoveItem(item.id)} className="text-red-500 hover:text-red-700" title="Remover item">
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-white/10 dark:bg-black/10 font-bold">
                          <tr>
                            <td colSpan={5} className="p-2 text-right">Subtotal</td>
                            <td className="p-2 text-right tabular-nums">{brl(subtotalCarrinho)}</td>
                            <td></td>
                          </tr>
                        </tfoot>
                        </table>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-white/20 bg-white/20 dark:bg-black/20 px-3 py-6 text-center text-sm text-gray-500">
                        <ShoppingCart className="w-6 h-6 mx-auto mb-1.5 opacity-50" />
                        Nenhum item ainda. Busque o produto acima e toque em Adicionar.
                      </div>
                    )}

                  </div>
                </div>

                  </div>

                {/* Seção 3: Pagamento */}
                <div className="xl:col-span-4 space-y-2.5 xl:sticky xl:top-0">
                <GlassCard className="!p-3 bg-white/40 dark:bg-white/5 rounded-2xl border-white/10">
                  <h3 className={PDV_TITULO}>
                    <CreditCard className="w-4 h-4" /> Pagamento
                  </h3>
                  <div className="space-y-3">
                    {/* Resumo: subtotal, desconto e total */}
                    <div className="rounded-xl border border-white/10 bg-white/30 dark:bg-black/30 p-3 space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-500 dark:text-slate-400">Subtotal ({carrinho.length} {carrinho.length === 1 ? 'item' : 'itens'})</span>
                        <span className="font-semibold tabular-nums">{brl(subtotalCarrinho)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-slate-500 dark:text-slate-400">Desconto na venda</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label="Desconto na venda"
                            className="w-24 input-glass py-1 h-8 text-right"
                            value={formatCurrencyField(posPagamento.descontoGlobal)}
                            onChange={e => setPosPagamento((current): PosPagamentoState => ({...current, descontoGlobal: parseCurrencyField(e.target.value)}))}
                          />
                          <div className="flex border border-white/20 rounded-lg overflow-hidden">
                            <button
                              type="button"
                              className={`h-8 px-2 text-xs font-bold ${posPagamento.tipoDescontoGlobal === 'R$' ? 'bg-blue-600 text-white' : 'bg-white/50 dark:bg-black/50'}`}
                              onClick={() => setPosPagamento((current): PosPagamentoState => ({...current, tipoDescontoGlobal: 'R$'}))}
                            >R$</button>
                            <button
                              type="button"
                              className={`h-8 px-2 text-xs font-bold ${posPagamento.tipoDescontoGlobal === '%' ? 'bg-blue-600 text-white' : 'bg-white/50 dark:bg-black/50'}`}
                              onClick={() => setPosPagamento((current): PosPagamentoState => ({...current, tipoDescontoGlobal: '%'}))}
                            >%</button>
                          </div>
                        </div>
                      </div>
                      {descontoGlobalValor > 0 && (
                        <div className="flex items-center justify-between text-xs text-red-500">
                          <button type="button" onClick={() => setPosPagamento((current): PosPagamentoState => ({...current, descontoGlobal: 0}))} className="underline cursor-pointer">Tirar desconto</button>
                          <span className="font-semibold tabular-nums">− {brl(descontoGlobalValor)}</span>
                        </div>
                      )}
                      <div className="flex items-end justify-between border-t border-white/10 pt-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Total</span>
                        <span className="text-2xl font-black tabular-nums leading-none">{brl(totalFinal)}</span>
                      </div>
                    </div>

                    {/* Formas de pagamento */}
                    <div className="space-y-2">
                      <p className={PDV_ROTULO}>Como o cliente paga</p>
                      {posPagamento.pagamentos.map((pagamento) => (
                        <div key={pagamento.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_36px] gap-2 items-center bg-white/20 dark:bg-black/20 rounded-xl border border-white/10 p-2 animate-in fade-in slide-in-from-top-2 duration-200">
                          <select
                            aria-label="Forma de pagamento"
                            className="input-glass bg-slate-950/80 text-white border border-white/20 focus:bg-slate-950 focus:text-white"
                            value={pagamento.metodo}
                            onChange={(e) => handleUpdatePagamento(pagamento.id, { metodo: e.target.value as Venda['metodo'] })}
                          >
                            <option value="dinheiro">Dinheiro</option>
                            <option value="pix">PIX</option>
                            <option value="cartao_credito">Cartão de crédito</option>
                            <option value="cartao_debito">Cartão de débito</option>
                            <option value="boleto">Boleto</option>
                            <option value="crediario">Crediário (carnê da loja)</option>
                            <option value="trade_in">Aparelho na troca</option>
                          </select>
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label="Valor"
                            className="input-glass text-right font-bold text-emerald-400 bg-slate-950/90 border border-white/20 focus:bg-slate-950 focus:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                            placeholder="0,00"
                            value={formatCurrencyField(pagamento.valor || 0)}
                            onChange={(e) => handleUpdatePagamento(pagamento.id, { valor: parseCurrencyField(e.target.value) })}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Tirar esta forma"
                            onClick={() => handleRemovePagamento(pagamento.id)}
                            className="h-9 w-9 text-red-500 hover:bg-red-500/10"
                            disabled={posPagamento.pagamentos.length === 1}
                          >
                            <X className="h-4 w-4" />
                          </Button>

                          {pagamento.metodo === 'pix' && Number(pagamento.valor) > 0 && (
                            <div className="col-span-full">
                              <button
                                type="button"
                                onClick={() => {
                                  const copiaECola = gerarPixCopiaECola({
                                    chave: config?.chavePix || '',
                                    valor: Number(pagamento.valor),
                                    nome: config?.nomeLoja || 'Loja',
                                    identificador: `PDV${Date.now().toString(36)}`,
                                  });
                                  if (!copiaECola) {
                                    toast.error('Cadastre a chave Pix da loja em Configurações para gerar o QR Code.');
                                    return;
                                  }
                                  setPixNaTela({ copiaECola, valor: Number(pagamento.valor) });
                                }}
                                className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-bold cursor-pointer"
                              >
                                Mostrar QR Code do Pix ({brl(Number(pagamento.valor))})
                              </button>
                            </div>
                          )}

                          {pagamento.metodo === 'cartao_credito' && (
                            <div className="col-span-full flex items-center gap-2">
                              <span className="text-xs text-slate-500 dark:text-slate-400">Parcelas</span>
                              <select
                                aria-label="Parcelas"
                                className="input-glass h-9 w-24 bg-slate-950/80 text-white border border-white/20 focus:bg-slate-950 focus:text-white"
                                value={pagamento.parcelas}
                                onChange={(e) => handleUpdatePagamento(pagamento.id, { parcelas: parseInt(e.target.value) })}
                              >
                                {[1, 2, 3, 4, 5, 6, 10, 12].map((parcela) => <option key={parcela} value={parcela}>{parcela}x</option>)}
                              </select>
                            </div>
                          )}

                          {pagamento.metodo === ('trade_in' as any) && (
                            <div className="col-span-full">
                              <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Repeat className="w-4 h-4 text-emerald-400 shrink-0" />
                                  <span className="text-emerald-300 font-bold truncate">
                                    {tradeInVenda
                                      ? `${tradeInVenda.modelo} ${tradeInVenda.capacidade} (${tradeInVenda.valor > 0 ? `entrada de ${brl(tradeInVenda.valor)}` : 'sem valor · custo pendente'})`
                                      : 'Nenhum aparelho configurado para a troca'}
                                  </span>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={handleAbrirModalTradeIn}
                                  className="h-7 px-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] rounded-lg shrink-0 cursor-pointer"
                                >
                                  {tradeInVenda ? 'Alterar' : 'Configurar troca'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}

                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={handleAddPagamento} className="h-9 gap-1.5 rounded-xl text-xs font-bold">
                          <Plus className="h-4 w-4" /> Outra forma
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAbrirModalTradeIn}
                          className="h-9 gap-1.5 border-emerald-500/40 text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 font-bold text-xs rounded-xl cursor-pointer"
                        >
                          <Repeat className="h-3.5 w-3.5" /> Aparelho na troca
                        </Button>
                      </div>
                    </div>

                    {/* Situação do pagamento */}
                    {saldo > 0.004 ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-500">Falta receber</p>
                          <p className="text-lg font-black tabular-nums text-amber-500 leading-tight">{brl(saldo)}</p>
                        </div>
                        <Button type="button" size="sm" onClick={handleReceberValorTotal} className="h-9 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs">
                          Completar o valor
                        </Button>
                      </div>
                    ) : troco > 0.004 ? (
                      <div className="rounded-xl border border-blue-500/40 bg-blue-500/10 px-3 py-2.5">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-blue-400">Troco para o cliente</p>
                        <p className="text-lg font-black tabular-nums text-blue-400 leading-tight">{brl(troco)}</p>
                      </div>
                    ) : totalFinal > 0 ? (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-sm font-bold text-emerald-500">
                        <CheckCircle2 className="w-4 h-4" /> Pagamento completo
                      </div>
                    ) : null}

                    <div className={pdvCompleto ? "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2.5" : "hidden"}>
                      <div>
                        <label className={PDV_ROTULO}>Garantia</label>
                        <input
                          type="text"
                          className="input-glass"
                          value={posPagamento.garantia}
                          onChange={e => setPosPagamento((current): PosPagamentoState => ({...current, garantia: e.target.value}))}
                        />
                      </div>
                      <div>
                        <label className={PDV_ROTULO}>Observação do pagamento</label>
                        <input
                          type="text"
                          className="input-glass"
                          value={posPagamento.detalhes}
                          onChange={e => setPosPagamento((current): PosPagamentoState => ({...current, detalhes: e.target.value}))}
                        />
                      </div>
                    </div>
                  </div>
                </GlassCard>
                </div>

                </div>

              </div>

              {/* Rodapé: total sempre à vista e o botão de finalizar */}
              <div className="shrink-0 px-3 sm:px-4 py-2.5 border-t border-white/10 bg-white/20 dark:bg-white/5 backdrop-blur-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-end gap-5">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Total</p>
                    <p className="text-xl font-black tabular-nums leading-tight">{brl(totalFinal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Pago</p>
                    <p className="text-sm font-bold tabular-nums leading-tight">{brl(pagamentosTotal)}</p>
                  </div>
                  {saldo > 0.004 && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-500">Falta</p>
                      <p className="text-sm font-bold tabular-nums leading-tight text-amber-500">{brl(saldo)}</p>
                    </div>
                  )}
                  {troco > 0.004 && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-blue-400">Troco</p>
                      <p className="text-sm font-bold tabular-nums leading-tight text-blue-400">{brl(troco)}</p>
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => closePOSModal()} className="h-11 gap-2 bg-white/50 hover:bg-white/80 border-white/20">
                    <Ban className="w-4 h-4" /> Cancelar
                  </Button>
                  <Button onClick={handleFinalizarVenda} disabled={savingVenda} className="h-11 flex-1 sm:flex-none sm:min-w-[220px] bg-green-600 hover:bg-green-700 text-white font-bold gap-2 shadow-lg shadow-green-500/20 disabled:opacity-70">
                    <Save className="w-4 h-4" /> {savingVenda ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Finalizar venda'}
                  </Button>
                </div>
              </div>
            </div>

            {/* MODAL DE TRADE-IN / UPGRADE NA VENDA */}
            {showTradeInModal && (
              <div className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 max-w-lg w-full space-y-4 shadow-2xl animate-in zoom-in-95">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                        <Repeat className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-extrabold text-white">Inserir Aparelho na Troca (Trade-In)</h3>
                        <p className="text-xs text-slate-400">Abater valor de aparelho usado como entrada nesta venda</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTradeInModal(false)}
                      className="text-slate-400 hover:text-white p-1 rounded-lg text-lg cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Sub-abas do Modal */}
                  <div className="flex items-center gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAbaModalTradeIn('avaliacoes')}
                      className={cn(
                        "flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer",
                        abaModalTradeIn === 'avaliacoes' ? "bg-cyan-500 text-slate-950 font-black" : "text-slate-400 hover:text-white"
                      )}
                    >
                      Propostas Salvas ({avaliacoesUpgradeDisponiveis.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAbaModalTradeIn('manual')}
                      className={cn(
                        "flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer",
                        abaModalTradeIn === 'manual' ? "bg-cyan-500 text-slate-950 font-black" : "text-slate-400 hover:text-white"
                      )}
                    >
                      Informar na Hora (Manual)
                    </button>
                  </div>

                  {/* ABA 1: Propostas Salvas */}
                  {abaModalTradeIn === 'avaliacoes' && (
                    <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
                      {carregandoAvaliacoesTradeIn ? (
                        <div className="p-8 text-center text-xs text-slate-400">Carregando avaliações...</div>
                      ) : avaliacoesUpgradeDisponiveis.length === 0 ? (
                        <div className="p-8 text-center bg-slate-950/60 border border-slate-800 rounded-2xl space-y-1">
                          <p className="text-xs font-bold text-slate-300">Nenhuma proposta de upgrade pendente</p>
                          <p className="text-[11px] text-slate-500">Alterne para a aba "Informar na Hora" para cadastrar o aparelho trazido pelo cliente.</p>
                        </div>
                      ) : (
                        avaliacoesUpgradeDisponiveis.map((av) => (
                          <div
                            key={av.id}
                            className="p-3 bg-slate-950 border border-slate-800 rounded-2xl flex items-center justify-between gap-3 hover:border-slate-700 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-extrabold text-xs text-white truncate">{av.cliente_nome}</span>
                                <span className="text-[10px] font-mono text-cyan-400 font-bold">{av.protocolo}</span>
                              </div>
                              <p className="text-xs font-bold text-slate-300">{av.modelo} {av.capacidade}</p>
                              <span className="text-[11px] text-emerald-400 font-extrabold">
                                Valor: R$ {(av.valor_aprovado || av.valor_avaliado || 0).toFixed(2)}
                              </span>
                            </div>

                            <Button
                              type="button"
                              size="sm"
                              onClick={() => aplicarTradeInNaVenda({
                                avaliacaoId: av.id,
                                modelo: av.modelo,
                                capacidade: av.capacidade,
                                valor: av.valor_aprovado || av.valor_avaliado || 0,
                                bateria: av.bateria_saude || 85,
                                cor: av.cor || 'Preto',
                              })}
                              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl h-8 px-3 shrink-0 cursor-pointer"
                            >
                              Usar na Troca ➔
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* ABA 2: Manual */}
                  {abaModalTradeIn === 'manual' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-bold text-slate-400 block mb-1">Modelo do Aparelho</label>
                          <input
                            type="text"
                            placeholder="Ex: iPhone 12 Pro"
                            value={modeloTradeInManual}
                            onChange={(e) => setModeloTradeInManual(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-400 block mb-1">Capacidade</label>
                          <input
                            type="text"
                            placeholder="Ex: 128GB"
                            value={capacidadeTradeInManual}
                            onChange={(e) => setCapacidadeTradeInManual(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                        {([
                          { id: 'valor', label: 'Sei o valor do aparelho' },
                          { id: 'volta', label: 'Só sei a volta' },
                        ] as const).map((modo) => (
                          <button
                            key={modo.id}
                            type="button"
                            onClick={() => setModoTradeInManual(modo.id)}
                            className={cn(
                              "flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer",
                              modoTradeInManual === modo.id ? "bg-emerald-500 text-slate-950 font-black" : "text-slate-400 hover:text-white"
                            )}
                          >
                            {modo.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          {modoTradeInManual === 'valor' ? (
                            <>
                              <label className="text-[11px] font-bold text-slate-400 block mb-1">Valor de Entrada / Troca (R$)</label>
                              <input
                                type="number"
                                min={0}
                                placeholder="0.00"
                                value={valorTradeInManual || ''}
                                onChange={(e) => setValorTradeInManual(Math.max(0, parseFloat(e.target.value) || 0))}
                                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-emerald-400 font-extrabold outline-none"
                              />
                              <p className="text-[10px] text-slate-500 mt-1">Pode deixar em branco: o aparelho entra sem valor e você ajusta o custo depois.</p>
                            </>
                          ) : (
                            <>
                              <label className="text-[11px] font-bold text-slate-400 block mb-1">Volta paga pelo cliente (R$)</label>
                              <input
                                type="number"
                                min={0}
                                placeholder="0.00"
                                value={voltaTradeInManual || ''}
                                onChange={(e) => setVoltaTradeInManual(Math.max(0, parseFloat(e.target.value) || 0))}
                                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-emerald-400 font-extrabold outline-none"
                              />
                              <p className="text-[10px] text-slate-500 mt-1">
                                {totalFinal > 0
                                  ? `Venda de R$ ${totalFinal.toFixed(2)} − volta de R$ ${voltaTradeInManual.toFixed(2)} = aparelho entra por R$ ${valorTrocaPelaVolta(totalFinal, voltaTradeInManual).toFixed(2)}.`
                                  : 'Adicione o produto ao carrinho antes, para calcular o valor do aparelho.'}
                              </p>
                            </>
                          )}
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-400 block mb-1">Bateria (%)</label>
                          <input
                            type="number"
                            value={bateriaTradeInManual}
                            onChange={(e) => setBateriaTradeInManual(parseInt(e.target.value) || 85)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-400 block mb-1">IMEI ou Número de Série (Opcional)</label>
                        <input
                          type="text"
                          placeholder="Para já cadastrar no estoque..."
                          value={imeiTradeInManual}
                          onChange={(e) => setImeiTradeInManual(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                        />
                      </div>

                      <Button
                        type="button"
                        onClick={() => {
                          if (!modeloTradeInManual.trim()) {
                            toast.error('Informe o modelo do aparelho da troca.');
                            return;
                          }
                          if (modoTradeInManual === 'volta') {
                            if (totalFinal <= 0) {
                              toast.error('Adicione o produto ao carrinho antes de informar a volta.');
                              return;
                            }
                            if (voltaTradeInManual > totalFinal) {
                              toast.error(`A volta (R$ ${voltaTradeInManual.toFixed(2)}) é maior que a venda (R$ ${totalFinal.toFixed(2)}). Confira o preço do produto.`);
                              return;
                            }
                          }
                          aplicarTradeInNaVenda({
                            modelo: modeloTradeInManual.trim(),
                            capacidade: capacidadeTradeInManual.trim(),
                            valor: valorTradeInManualFinal,
                            bateria: bateriaTradeInManual,
                            imei: imeiTradeInManual.trim(),
                          });
                        }}
                        className="w-full bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 font-black text-xs py-2.5 rounded-xl cursor-pointer"
                      >
                        {valorTradeInManualFinal > 0
                          ? `Confirmar Aparelho de Entrada (R$ ${valorTradeInManualFinal.toFixed(2)}) ➔`
                          : 'Confirmar Aparelho de Entrada (sem valor) ➔'}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}

        {/* Área Principal de Vendas e Filtros Integrados */}
        <div className="relative rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 p-3 sm:p-5 shadow-xl shadow-black/20 overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent opacity-40 pointer-events-none" />
          <div className="space-y-3">
            {/* Barra de Busca destacada */}
            <div className="relative w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar vendas por cliente, IMEI, aparelho ou valor..."
                value={filtroBusca}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFiltroBusca(e.target.value)}
                className="w-full h-11 pl-10 pr-9 rounded-2xl bg-slate-950/75 border border-white/10 text-xs sm:text-sm text-white placeholder:text-slate-500 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-all"
              />
              {filtroBusca && (
                <button
                  type="button"
                  onClick={() => setFiltroBusca('')}
                  aria-label="Limpar busca"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Abas de Canal (chips horizontais limpos) + Período/Visualização */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-contain">
                {(
                  [
                    { id: 'varejo', label: 'Varejo', count: contagemCanais.varejo, icon: Smartphone, isAlert: false },
                    { id: 'pendentes', label: 'Pendentes', count: contagemCanais.pendentes, icon: AlertCircle, isAlert: true },
                    { id: 'atacado', label: 'Atacado', count: contagemCanais.atacado, icon: Package, isAlert: false },
                    { id: 'todos', label: 'Todas', count: contagemCanais.total, icon: ShoppingBag, isAlert: false },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const ativo = filtroCanal === tab.id;
                  const alertaPendente = tab.isAlert && tab.count > 0 && !ativo;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFiltroCanal(tab.id)}
                      className={cn(
                        'shrink-0 whitespace-nowrap px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border',
                        ativo
                          ? tab.isAlert
                            ? 'bg-amber-600 text-white border-amber-500 shadow-sm shadow-amber-950/30'
                            : 'bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-950/30'
                          : alertaPendente
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                            : 'bg-slate-950/60 hover:bg-slate-800 text-slate-300 border-white/10'
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-md text-[10px] tabular-nums leading-none',
                          ativo
                            ? 'bg-white/20 text-white'
                            : alertaPendente
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'bg-white/10 text-slate-400'
                        )}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Período + Modo de visualização */}
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <div className="flex items-center bg-slate-950/60 border border-white/10 rounded-xl p-0.5 h-8">
                  {[
                    { id: 'mes' as const, label: 'Mês' },
                    { id: 'todos' as const, label: 'Tudo' },
                  ].map((opcao) => (
                    <button
                      key={opcao.id}
                      type="button"
                      onClick={() => setFiltroPeriodo(opcao.id)}
                      className={cn(
                        'px-2.5 h-6.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                        filtroPeriodo === opcao.id
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      )}
                    >
                      {opcao.label}
                    </button>
                  ))}
                </div>

                <div
                  className="flex items-center bg-slate-950/60 border border-white/10 rounded-xl p-0.5 h-8"
                  role="group"
                  aria-label="Modo de visualização"
                >
                  {(
                    [
                      { id: 'detailed', label: 'Lista', icon: LayoutList },
                      { id: 'compact', label: 'Compacto', icon: Rows3 },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    const ativo = viewMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setViewMode(mode.id)}
                        title={`Visualização: ${mode.label}`}
                        className={cn(
                          'px-2 h-6.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer',
                          ativo
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        )}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Filtros rápidos em linha horizontal */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <select
                aria-label="Filtrar por status"
                className="shrink-0 bg-slate-950/75 border border-white/10 rounded-xl px-2.5 text-[11px] font-semibold text-slate-200 focus:border-blue-500 outline-none cursor-pointer h-8"
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value)}
              >
                <option value="">Status: Todos</option>
                <option value="pago">Pago</option>
                <option value="parcial">Parcial</option>
                <option value="pendente">Pendente</option>
                <option value="cancelado">Cancelado</option>
              </select>

              <select
                aria-label="Filtrar por método de pagamento"
                className="shrink-0 bg-slate-950/75 border border-white/10 rounded-xl px-2.5 text-[11px] font-semibold text-slate-200 focus:border-blue-500 outline-none cursor-pointer h-8"
                value={filtroMetodo}
                onChange={(e) => setFiltroMetodo(e.target.value)}
              >
                <option value="">Método: Todos</option>
                <option value="pix">PIX</option>
                <option value="cartao_credito">Cartão Crédito</option>
                <option value="cartao_debito">Cartão Débito</option>
                <option value="dinheiro">Dinheiro</option>
                <option value="boleto">Boleto</option>
                <option value="fiado">Fiado</option>
                <option value="trade_in">Troca</option>
              </select>

              <button
                type="button"
                onClick={() => setMostrarFiltrosAvancados(!mostrarFiltrosAvancados)}
                className={cn(
                  'shrink-0 h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap',
                  mostrarFiltrosAvancados
                    ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                    : 'bg-slate-950/75 hover:bg-slate-800 text-slate-300 border-white/10'
                )}
              >
                <Filter className="w-3 h-3" />
                <span>{mostrarFiltrosAvancados ? 'Ocultar' : 'Mais filtros'}</span>
              </button>

              {temFiltroVendaAtivo && (
                <button
                  type="button"
                  onClick={limparFiltrosVenda}
                  className="shrink-0 h-8 px-2.5 rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Limpar</span>
                </button>
              )}
            </div>

            {/* Painel Expansível de Filtros Avançados */}
            {mostrarFiltrosAvancados && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 rounded-2xl bg-slate-950/70 border border-white/10 animate-in fade-in slide-in-from-top-1 duration-200">
                <div>
                  <label className="text-[10.5px] font-semibold text-slate-400 block mb-1">
                    Vendedor
                  </label>
                  <input
                    type="text"
                    placeholder="Nome do vendedor..."
                    value={filtroVendedor}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFiltroVendedor(e.target.value)}
                    className="input-glass text-xs h-9 w-full"
                  />
                </div>

                <div>
                  <label className="text-[10.5px] font-semibold text-slate-400 block mb-1">
                    Período De
                  </label>
                  <input
                    type="date"
                    value={filtroDataInicio}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFiltroDataInicio(e.target.value)}
                    className="input-glass text-xs h-9 w-full [color-scheme:dark]"
                  />
                </div>

                <div>
                  <label className="text-[10.5px] font-semibold text-slate-400 block mb-1">
                    Até
                  </label>
                  <input
                    type="date"
                    value={filtroDataFim}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFiltroDataFim(e.target.value)}
                    className="input-glass text-xs h-9 w-full [color-scheme:dark]"
                  />
                </div>

                <div>
                  <label className="text-[10.5px] font-semibold text-slate-400 block mb-1">
                    Ordenar por
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      className="bg-slate-900 border border-white/10 rounded-xl px-2.5 text-xs text-slate-200 h-9 flex-1 outline-none cursor-pointer"
                      value={ordenarPor}
                      onChange={(e) => setOrdenarPor(e.target.value as any)}
                    >
                      <option value="data">Data</option>
                      <option value="cliente">Cliente</option>
                      <option value="valor">Valor</option>
                      {!ocultarLucro && <option value="lucro">Lucro</option>}
                      <option value="status">Status</option>
                      <option value="metodo">Método</option>
                    </select>
                    <select
                      className="bg-slate-900 border border-white/10 rounded-xl px-2.5 text-xs text-slate-200 h-9 shrink-0 w-24 outline-none cursor-pointer"
                      value={direcaoOrdenacao}
                      onChange={(e) => setDirecaoOrdenacao(e.target.value as any)}
                    >
                      <option value="desc">Decres.</option>
                      <option value="asc">Cresc.</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Barra de contagem */}
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 px-0.5">
              <span>
                Mostrando <strong className="text-slate-200">{vendasFiltradas.length}</strong> de{' '}
                {contagemCanais.total} vendas
                {filtroPeriodo === 'mes' ? ' neste mês' : ' registradas'}
                {filtroPeriodo === 'mes' && vendas.length > contagemCanais.total && (
                  <span className="text-slate-500"> • {vendas.length} no histórico</span>
                )}
              </span>
            </div>

            {/* Lista de Vendas (Cards Estruturados / Compactos) */}
            <div className={viewMode === 'compact' ? 'space-y-1.5' : 'space-y-2'}>
              {loading && vendas.length === 0 ? (
                <div className="py-12 px-4 text-center bg-slate-950/50 rounded-2xl border border-white/10 space-y-2">
                  <Loader2 className="w-7 h-7 text-cyan-400 mx-auto animate-spin" />
                  <p className="text-sm text-slate-300 font-medium">
                    Carregando dados das vendas...
                  </p>
                </div>
              ) : vendasFiltradas.length === 0 ? (
                <div className="py-12 px-4 text-center bg-slate-950/50 rounded-2xl border border-dashed border-white/15 space-y-2">
                  <ShoppingBag className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm text-slate-300 font-medium">
                    {vendas.length === 0
                      ? 'Nenhuma venda registrada ainda. Clique em "Nova Venda" para começar.'
                      : 'Nenhuma venda encontrada com os filtros atuais.'}
                  </p>
                  <div className="flex items-center justify-center gap-3 pt-1">
                    {temFiltroVendaAtivo && (
                      <button
                        type="button"
                        onClick={limparFiltrosVenda}
                        className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    )}
                    {filtroPeriodo === 'mes' && vendas.length > contagemCanais.total && (
                      <button
                        type="button"
                        onClick={() => setFiltroPeriodo('todos')}
                        className="text-xs text-blue-400 hover:text-blue-300 font-semibold cursor-pointer"
                      >
                        Ver todo o período ({vendas.length})
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                vendasFiltradas.map((venda) => (
                  <VendaRowCard
                    key={venda.id}
                    venda={venda}
                    isAtacado={isAtacadoVenda(venda)}
                    clientes={clientes}
                    aparelhos={aparelhos}
                    density={viewMode}
                    ocultarLucro={ocultarLucro}
                    metodoLabel={metodoLabel}
                    onAbrirEdicaoRapida={abrirModalEdicaoRapidaVenda}
                    onReabrirPDV={handleEdit}
                    onCompletarFormulario={abrirCompletarFormulario}
                    onImprimirCupom={handleGerarCupomTermico}
                    onImprimirA4={handleGerarReciboA4}
                    onVerAnexos={setVendaAnexosModal}
                    onReenviarRecibo={handleReenviarRecibo}
                    onEmitirFiscal={(v) => handleEmitirFiscalManual(v, 'nfce')}
                    onConsultarFiscal={handleConsultarFiscalManual}
                    onTrocarItem={handleTrocarItem}
                    onDesfazer={setVendaParaDesfazer}
                    onCancelarMenu={handleCancelarVenda}
                    onDescancelar={setVendaParaDescancelar}
                    onExcluirCancelada={setVendaParaExcluirCancelada}
                  />
                ))
              )}
            </div>
          </div>
        </div>

      <VendasConfirmacaoModais
        isClient={isClient}
        vendaParaDesfazer={vendaParaDesfazer}
        desfazendoVenda={desfazendoVenda}
        onFecharDesfazer={() => setVendaParaDesfazer(null)}
        onConfirmarDesfazer={desfazerVenda}
        vendaParaExcluirCancelada={vendaParaExcluirCancelada}
        excluindoVendaCancelada={excluindoVendaCancelada}
        onFecharExcluirCancelada={() => setVendaParaExcluirCancelada(null)}
        onConfirmarExcluirCancelada={handleConfirmarExcluirVendaCancelada}
        vendaParaDescancelar={vendaParaDescancelar}
        descancelandoVenda={descancelandoVenda}
        onFecharDescancelar={() => setVendaParaDescancelar(null)}
        onConfirmarDescancelar={handleConfirmarDescancelarVenda}
        showReenviarNotinhaPrompt={showReenviarNotinhaPrompt}
        vendaEditadaNotinha={vendaEditadaNotinha}
        onFecharReenviarNotinha={() => setShowReenviarNotinhaPrompt(false)}
        onGerarCupomTermico={handleGerarCupomTermico}
        onGerarReciboA4={handleGerarReciboA4}
        onReenviarRecibo={handleReenviarRecibo}
        showNovoCliente={showNovoCliente}
        novoClienteData={novoClienteData}
        setNovoClienteData={setNovoClienteData}
        onFecharNovoCliente={() => setShowNovoCliente(false)}
        onSubmitNovoCliente={handleNovoClienteSubmit}
        showDeleteAllModal={showDeleteAllModal}
        confirmDeleteEmail={confirmDeleteEmail}
        setConfirmDeleteEmail={setConfirmDeleteEmail}
        confirmDeletePassword={confirmDeletePassword}
        setConfirmDeletePassword={setConfirmDeletePassword}
        deletingAllVendas={deletingAllVendas}
        onCancelDeleteAll={handleCancelDeleteAll}
        onSubmitDeleteAll={handleDeleteAllVendas}
      />

      <PixQrModal copiaECola={pixNaTela?.copiaECola ?? null} valor={pixNaTela?.valor ?? 0} onClose={() => setPixNaTela(null)} />

      {/* Cadastro rápido de aparelho no PDV */}
      <NovoAparelhoRapidoModal
        aberto={isClient && showNovoAparelho}
        onFechar={fecharCadastroRapido}
        aparelhos={aparelhos}
        carrinhoAparelhoIds={carrinho.map((item) => item.aparelhoId || '').filter(Boolean)}
        podeVerFinanceiro={canViewFinancials(usuario)}
        usuario={usuario}
        valoresIniciais={cadastroRapidoInicial}
        codigoEscaneado={codigoParaCadastro}
        scannerAberto={showBarcodeScanner}
        onAbrirScanner={() => {
          setScannerAlvo('novoAparelho');
          setShowBarcodeScanner(true);
        }}
        criarAparelho={criarAparelhoParaCadastroRapido}
        onUsarExistente={(aparelho) => {
          fecharCadastroRapido();
          if (adicionarAparelhoAoCarrinho(aparelho)) toast.success(`${aparelho.modelo} adicionado à venda`);
        }}
        onConcluido={concluirCadastroRapido}
      />

      <VendasIaModais
        isClient={isClient}
        showCompletarFormularioModal={showCompletarFormularioModal}
        vendaParaCompletarFormulario={vendaParaCompletarFormulario}
        textoFormularioPedido={textoFormularioPedido}
        setTextoFormularioPedido={setTextoFormularioPedido}
        processandoFormulario={processandoFormulario}
        onFecharCompletarFormulario={() => setShowCompletarFormularioModal(false)}
        onSubmitCompletarFormulario={handleSubmitCompletarFormulario}
        showImportarPedidoModal={showImportarPedidoModal}
        textoPedido={textoPedido}
        setTextoPedido={setTextoPedido}
        fotosVenda={fotosVenda}
        setFotosVenda={setFotosVenda}
        preparandoFotoVenda={preparandoFotoVenda}
        processingAiText={processingAiText}
        adicionarFotosVenda={adicionarFotosVenda}
        onFecharImportarPedido={() => setShowImportarPedidoModal(false)}
        onProcessarTextoVenda={handleProcessarTextoVenda}
        showDadosFaltantesModal={showDadosFaltantesModal}
        onFecharDadosFaltantes={() => {
          setShowDadosFaltantesModal(false);
          setSelectedStockAparelhoId('');
        }}
        aiParsedData={aiParsedData}
        leituraFotoVenda={leituraFotoVenda}
        aparelhos={aparelhos}
        tecnicos={tecnicos}
        selectedStockAparelhoId={selectedStockAparelhoId}
        setSelectedStockAparelhoId={setSelectedStockAparelhoId}
        dadosFaltantesForm={dadosFaltantesForm}
        setDadosFaltantesForm={setDadosFaltantesForm}
        seloDaFoto={seloDaFoto}
        aplicarVendaAI={aplicarVendaAI}
      />

      {/* Barcode Scanner Modal for POS Vendas */}
      <ModalPortal>
        <BarcodeScannerModal
          isOpen={showBarcodeScanner}
          onClose={() => {
            setShowBarcodeScanner(false);
            setScannerAlvo('item');
          }}
          onScan={(barcode) => {
            if (scannerAlvo === 'novoAparelho') {
              setCodigoParaCadastro({ valor: barcode, seq: Date.now() });
              setShowBarcodeScanner(false);
              setScannerAlvo('item');
              return;
            }
            selecionarAparelhoPorCodigo(barcode);
          }}
          title={scannerAlvo === 'novoAparelho' ? 'Ler IMEI do aparelho novo' : 'Scanner de Código de Barras PDV'}
          subtitle="Aponte a câmera ou bipe o código do aparelho com o leitor USB"
        />
      </ModalPortal>

      {/* Modal de Edição de Custos / Dados de Venda Retroativa */}
      <ModalPortal>
        <EditarVendaRegistroModal
          isOpen={!!vendaRegistroParaEditar}
          onClose={() => setVendaRegistroParaEditar(null)}
          venda={vendaRegistroParaEditar}
          lojaId={usuario?.lojaId || null}
          clientes={clientes}
          onSuccess={async () => {
            await Promise.all([carregarVendas(), fetchAparelhos(), fetchClientes()]);
          }}
          onEmitirNotinha={(vendaAtualizada, clienteAtualizado) => {
            void handleGerarReciboA4(vendaAtualizada, clienteAtualizado);
          }}
        />
      </ModalPortal>

      {/* Modal de Vincular Aparelho Já Vendido */}
      <ModalPortal>
        <VincularVendidoModal
          isOpen={showVincularVendidoModal}
          onClose={() => setShowVincularVendidoModal(false)}
          aparelhos={aparelhos}
          clientes={clientes}
          lojaId={usuario?.lojaId || null}
          onSuccess={async () => {
            await carregarVendas();
            await fetchAparelhos();
          }}
          onEmitirNotinha={(venda) => {
            handleGerarReciboA4(venda);
          }}
        />
      </ModalPortal>
      {vendaAnexosModal && (
        <ModalAnexosVenda
          vendaId={vendaAnexosModal.id}
          clienteNome={vendaAnexosModal.clienteNome}
          onClose={() => setVendaAnexosModal(null)}
          onAtualizado={() => {
            void carregarVendas();
          }}
        />
      )}
    </div>
  );
}
