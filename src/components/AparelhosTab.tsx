"use client";

import { OperacaoLoja } from "./OperacaoLoja";
import { checkIsStoreAdmin, checkIsSuperAdmin } from "@/lib/utils";
import { FilaUpgrades } from "./estoque/FilaUpgrades";
import { useState, useEffect, useRef, useMemo } from "react";
import { EdicaoMassaModal } from '@/components/estoque/EdicaoMassaModal';
import { CofresModal } from '@/components/estoque/CofresModal';
import type { Cofre } from '@/lib/estoque/cofres';
import { DesfazerLoteModal } from '@/components/estoque/DesfazerLoteModal';
import { conflitoPodeReentrar } from '@/lib/estoque/remontagem';
import { validarCadastroManual } from '@/lib/estoque/cadastroManual';
import { gerarCodigoEtiqueta } from '@/lib/pdv/cadastroRapido';
import { bateriaParaLista, observacaoParaLista, gerarListaEstoqueWhatsApp } from '@/lib/estoque/listaWhatsapp';
import { idsParaEtiquetar } from '@/lib/etiquetas/pendentes';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/GlassCard";
import { ModalPortal } from "@/components/ModalPortal";
import { Badge } from "@/components/ui/badge";
import { Smartphone, X, Plus, Download, Edit2, Search, Camera, FileText, History, ArrowUpRight, List, Trash2, ChevronDown, ChevronUp, FileSpreadsheet, MessageCircle, RotateCcw, RefreshCw, ShieldCheck, Package, ShoppingBag, Sparkles, Layers, Headphones, Tag, Settings, Wrench, Check, Undo2, PackageCheck, Loader2, SprayCan, Eye, EyeOff, ArrowUpDown, AlertCircle, DollarSign, LayoutList, Rows3, FolderKanban, Clock, Vault, SlidersHorizontal, MoreHorizontal } from "lucide-react";
import { AparelhoCard } from "@/components/aparelhos/AparelhoCard";
import { AparelhoGrupoCard } from "@/components/aparelhos/AparelhoGrupoCard";
import { AparelhoFiltros } from "@/components/aparelhos/AparelhoFiltros";
import { HistoricoSaidasModal } from "@/components/aparelhos/HistoricoSaidasModal";
import {
  construirHistoricoSaidas,
  type ItemSaidaHistorico,
} from "@/lib/estoque/historicoSaidas";
import {
  agruparAparelhosPorModelo,
  aplicarFiltroRapidoEstoque,
  calcularResumoEstoque,
  ordenarAparelhosEstoque,
  type FiltroRapidoEstoque,
  type OrdenacaoEstoque,
} from "@/lib/estoque/resumoEstoque";
import { BarcodeScannerModal } from "@/components/BarcodeScannerModal";
import { ConferenciaEstoqueModal } from "@/components/ConferenciaEstoqueModal";
import { EditarValoresAtacadoModal } from "@/components/EditarValoresAtacadoModal";
import { ExportarMercadoPhoneModal } from "@/components/ExportarMercadoPhoneModal";
import { exportarCsvEstoqueParaMercadoPhone } from "@/lib/estoque/exportarMercadoPhone";
import { BackupEstoqueModal, salvarSnapshotBackup } from "@/components/BackupEstoqueModal";
import { MarcarVendidoModal } from "@/components/MarcarVendidoModal";
import { EditarVendaRegistroModal, VendaEditavelData } from "@/components/EditarVendaRegistroModal";
import { EnviarManutencaoModal } from "@/components/EnviarManutencaoModal";
import { RetornarManutencaoModal } from "@/components/RetornarManutencaoModal";
import { extrairDadosManutencao, isAparelhoEmManutencao } from "@/lib/manutencao";
import { useAparelhos } from "@/hooks/useAparelhos";
import { useClientes } from "@/hooks/useClientes";
import { useAuth } from "@/hooks/useAuth";
import { useStoreConfig } from "@/hooks/useStoreConfig";
import { Aparelho } from "@/lib/db/types";
import { supabase } from "@/lib/supabaseClient";
import { getAparelhoCodigo, cn, canViewFinancials } from "@/lib/utils";
import { devolverAparelhoAoEstoque } from "@/lib/devolucaoEstoque";
import { filtrarESortearAparelhos } from "@/lib/buscaEstoque";
import { ConfirmarAcaoEstoqueModal, type AcaoConfirmacao, type LinhaResumo } from "@/components/ConfirmarAcaoEstoqueModal";
import { registrarLog } from "@/lib/logger";
import { estaNoEstoque, patchRestauracao, patchSaida } from "@/lib/estoque/ciclo";
import { aplicarMudancaEstoque, gerarLoteId, registrarEntradaEstoque } from "@/lib/estoque/movimentacoes";
import {
  executarPlanoRemontagem,
  planejarRemontagem,
  type AparelhoRemontagem,
  type ItemListaImportada,
  type PlanoRemontagem,
} from "@/lib/estoque/remontagem";
import { selecionarCandidatosRestauracao, type SelecaoRestauracao } from "@/lib/estoque/restauracao";
import { parseMercadoPhoneList } from "@/lib/estoque/listaSimples";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { precosPeloCusto } from "@/lib/estoque/precificacao";
import { AdicionarServicoModal } from "@/components/AdicionarServicoModal";

export function AparelhosTab({ onGerarEtiquetas }: { onGerarEtiquetas?: (ids: string[]) => void } = {}) {
  const { usuario } = useAuth();
  const { config: storeConfig } = useStoreConfig(usuario?.lojaId);
  const {
    aparelhos,
    loading,
    fetchAparelhos,
    criarAparelho,
    atualizarAparelho,
    criarAparelhoComResultado,
    atualizarAparelhoComResultado,
    deletarAparelho,
  } = useAparelhos();
  // Erro do formulário de cadastro/edição: a mensagem real do banco, sem fechar o modal.
  const [erroFormulario, setErroFormulario] = useState<string | null>(null);
  const [showDesfazerLote, setShowDesfazerLote] = useState(false);
  const [confirmacaoFornecedor, setConfirmacaoFornecedor] = useState<{ aparelhos: any[] } | null>(null);
  const { clientes, fetchClientes, criarCliente } = useClientes();
  const [showForm, setShowForm] = useState(false);
  const [categoriaFiltro, setCategoriaFiltro] = useState<'todos' | 'aparelho' | 'perfume' | 'acessorio' | 'outro'>('todos');
  const [limiteExibicao, setLimiteExibicao] = useState(40);
  const [showConferenciaModal, setShowConferenciaModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showAtacadoModal, setShowAtacadoModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showEdicaoMassa, setShowEdicaoMassa] = useState(false);
  const [showCofres, setShowCofres] = useState(false);
  const [cofres, setCofres] = useState<Cofre[]>([]);
  const [cofresVersao, setCofresVersao] = useState(0);
  const lojaIdCofres = usuario?.lojaId || (usuario as any)?.loja_id || null;
  useEffect(() => {
    if (!lojaIdCofres) {
      setCofres([]);
      return;
    }
    let ativo = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('estoque_cofres')
          .select('id, nome')
          .eq('loja_id', lojaIdCofres)
          .order('nome');
        if (ativo && !error && Array.isArray(data)) {
          setCofres(data as Cofre[]);
        }
      } catch {
        // Falha silenciosa ao carregar cofres para não interromper o estoque
      }
    })();
    return () => {
      ativo = false;
    };
  }, [lojaIdCofres, cofresVersao]);
  // Conferência de um cofre só: as unidades dele no momento em que o botão foi clicado.
  const [conferenciaCofre, setConferenciaCofre] = useState<{ id: string; nome: string; unidades: any[]; outras: any[] } | null>(null);
  const [aparelhoParaVenda, setAparelhoParaVenda] = useState<Aparelho | null>(null);
  const [aparelhoParaManutencao, setAparelhoParaManutencao] = useState<Aparelho | null>(null);
  const [aparelhoParaRetorno, setAparelhoParaRetorno] = useState<Aparelho | null>(null);
  const [aparelhoParaServico, setAparelhoParaServico] = useState<Aparelho | null>(null);
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'loja' | 'manutencao'>('todos');
  const [saidaParaEditar, setSaidaParaEditar] = useState<VendaEditavelData | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [showNovoClientePopup, setShowNovoClientePopup] = useState(false);
  const [consultasEstoque, setConsultasEstoque] = useState<'estoque' | 'imei' | null>(null);
  useEffect(() => {
    const op = new URLSearchParams(window.location.search).get('op');
    if (op === 'estoque' || op === 'imei') setConsultasEstoque(op);
  }, []);
  const [showSaidas, setShowSaidas] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [showMercadoPhoneModal, setShowMercadoPhoneModal] = useState(false);
  const [showExportarMPModal, setShowExportarMPModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [mercadoPhoneText, setMercadoPhoneText] = useState("");
  const [mercadoPhoneMargem, setMercadoPhoneMargem] = useState("300");
  const [importingMercadoPhone, setImportingMercadoPhone] = useState(false);
  // `reentrada`: ids dos aparelhos vendidos que a pessoa marcou para voltar como entrada nova.
  const [planoMercadoPhone, setPlanoMercadoPhone] = useState<{ modo: 'importar' | 'remontar'; plano: PlanoRemontagem; reentrada: string[] } | null>(null);
  // Aparelhos da última lista aplicada que ainda não têm etiqueta impressa.
  const [etiquetasPendentesLista, setEtiquetasPendentesLista] = useState<{ ids: string[]; novos: number; existentes: number } | null>(null);
  const [confirmacaoRestauracao, setConfirmacaoRestauracao] = useState<SelecaoRestauracao<any> | null>(null);
  const [confirmacaoBaixaTotal, setConfirmacaoBaixaTotal] = useState<{ ids: string[] } | null>(null);
  const [executandoAcaoEstoque, setExecutandoAcaoEstoque] = useState<
    null | 'mercadophone_com_baixa' | 'mercadophone_sem_baixa' | 'restaurar' | 'baixa_total' | 'fornecedor'
  >(null);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [supplierListText, setSupplierListText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<'compact' | 'detailed' | 'grouped'>('compact');
  const [filtroRapido, setFiltroRapido] = useState<FiltroRapidoEstoque>('todos');
  const [ordenacao, setOrdenacao] = useState<OrdenacaoEstoque>('recentes');
  const [modoBalcao, setModoBalcao] = useState(false);
  const [filtrosMobileAbertos, setFiltrosMobileAbertos] = useState(false);

  const podeVerFinanceiro = canViewFinancials(usuario);
  const ocultarCustos = !podeVerFinanceiro || modoBalcao;

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 640) {
      setViewMode('detailed');
    }
  }, []);

  useEffect(() => {
    const handleCustomAction = (e: any) => {
      const action = e.detail?.action;
      if (action === 'novo-aparelho') {
        setShowForm(true);
        setEditingId(null);
      } else if (action === 'conferir-estoque') {
        setShowConferenciaModal(true);
      } else if (action === 'scanner') {
        setShowScanner(true);
      } else if (action === 'focar-busca') {
        const input = document.querySelector('input[placeholder*="Buscar"], input[placeholder*="buscar"]') as HTMLInputElement;
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };
    window.addEventListener('phonecenter:action', handleCustomAction);
    return () => window.removeEventListener('phonecenter:action', handleCustomAction);
  }, []);

  const [formData, setFormData] = useState({
    categoria: "aparelho" as "aparelho" | "perfume" | "acessorio" | "outro",
    marca: "",
    modelo: "",
    imei: "",
    numeroSerie: "",
    cor: "",
    capacidade: "64GB" as string,
    tamanho_ml: "100ml",
    tipo_perfume: "Eau de Parfum",
    tipo_acessorio: "Capinha",
    quantidade: "1",
    condicao: "seminovo" as "novo" | "seminovo" | "usado" | "danificado" | "vendido",
    saudeBateria: "",
    preco: "",
    precoAtacado: "",
    custo: "",
    descricao: "",
    cliente: "",
    clienteId: null as string | null,
    acessorios: "",
    observacoes: "",
  });

  const [novoClienteData, setNovoClienteData] = useState({
    nome: "",
    email: "",
    telefone: "",
    cpf: "",
    endereco: "",
    cidade: "",
    estado: "",
    cep: "",
  });

  const [saidaParaDevolver, setSaidaParaDevolver] = useState<ItemSaidaHistorico | null>(null);
  const [cancelarVendaAoDevolver, setCancelarVendaAoDevolver] = useState(false);
  const [devolvendoSaida, setDevolvendoSaida] = useState(false);

  // Carregar dados ao montar
  useEffect(() => {
    setIsMounted(true);
    fetchAparelhos();
    fetchClientes();
  }, [fetchAparelhos, fetchClientes]);

  /** Devolve ao estoque um aparelho listado no Histórico de Saídas. */
  const confirmarDevolucaoAoEstoque = async () => {
    if (!saidaParaDevolver) return;
    setDevolvendoSaida(true);
    try {
      const resultado = await devolverAparelhoAoEstoque(supabase, {
        aparelhoId: saidaParaDevolver.id,
        lojaId: usuario?.lojaId || (usuario as any)?.loja_id || null,
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        cancelarVendaOriginal: cancelarVendaAoDevolver,
      });

      if (!resultado.ok) {
        toast.error(resultado.mensagem);
        return;
      }

      toast.success(resultado.mensagem);
      setSaidaParaDevolver(null);
      setCancelarVendaAoDevolver(false);
      await fetchAparelhos();
    } catch (erro: any) {
      console.error('Erro ao devolver aparelho ao estoque:', erro);
      toast.error('Não foi possível devolver: ' + (erro?.message || 'falha no servidor'));
    } finally {
      setDevolvendoSaida(false);
    }
  };

  const saidas = useMemo(
    () => construirHistoricoSaidas(aparelhos || []),
    [aparelhos]
  );

  const todosNoEstoque = useMemo(() => {
    return (aparelhos || []).filter((a: any) => a && estaNoEstoque(a));
  }, [aparelhos]);

  // Contagens por categoria e status de estoque
  const contagens = useMemo(() => {
    const ativos = todosNoEstoque;
    const emManut = ativos.filter((a: any) => isAparelhoEmManutencao(a)).length;
    return {
      todos: ativos.length,
      aparelhos: ativos.filter((a: any) => !a.categoria || a.categoria === 'aparelho').length,
      perfumes: ativos.filter((a: any) => a.categoria === 'perfume').length,
      acessorios: ativos.filter((a: any) => a.categoria === 'acessorio').length,
      outros: ativos.filter((a: any) => a.categoria === 'outro').length,
      emManutencao: emManut,
      naLoja: ativos.length - emManut,
    };
  }, [todosNoEstoque]);

  const resumoEstoque = useMemo(
    () => calcularResumoEstoque(todosNoEstoque, undefined, { excluirAcessorios: true }),
    [todosNoEstoque]
  );

  // Filtrar aparelhos ativos em estoque (excluindo vendidos e baixados)
  const aparelhosAtivos = useMemo(() => {
    return todosNoEstoque.filter((aparelho: any) => {
      if (categoriaFiltro !== 'todos') {
        const cat = aparelho.categoria || 'aparelho';
        if (cat !== categoriaFiltro) return false;
      }
      if (filtroStatus === 'manutencao') {
        if (!isAparelhoEmManutencao(aparelho)) return false;
      } else if (filtroStatus === 'loja') {
        if (isAparelhoEmManutencao(aparelho)) return false;
      }
      return true;
    });
  }, [todosNoEstoque, categoriaFiltro, filtroStatus]);

  const resumoCategoria = useMemo(
    () => calcularResumoEstoque(aparelhosAtivos, undefined, { excluirAcessorios: false }),
    [aparelhosAtivos]
  );

  const aparelhosFiltrados = useMemo(() => {
    const aposFiltroRapido = aplicarFiltroRapidoEstoque(aparelhosAtivos, filtroRapido);
    const temBusca = Boolean(searchTerm.trim());
    const buscados = temBusca
      ? filtrarESortearAparelhos(aposFiltroRapido, searchTerm)
      : aposFiltroRapido;

    // Quando há busca e ordenação padrão, mantém a relevância da busca inteligente;
    // nos demais casos aplica a ordenação escolhida pelo usuário.
    if (temBusca && ordenacao === 'recentes') {
      return buscados;
    }
    return ordenarAparelhosEstoque(buscados, ordenacao);
  }, [aparelhosAtivos, filtroRapido, searchTerm, ordenacao]);

  const gruposPorModelo = useMemo(
    () => agruparAparelhosPorModelo(aparelhosFiltrados),
    [aparelhosFiltrados]
  );

  const romOptions = ["64GB", "128GB", "256GB", "512GB", "1TB", "2TB"];

  // Formatador de preço
  const formatarPreco = (valor: string) => {
    let limpo = valor.replace(/\D/g, "");
    if (limpo === "") return "";
    let numero = parseInt(limpo) / 100;
    return "R$ " + numero.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  // Handler para IMEI com validação
  const handleIMEIChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let valor = e.target.value.replace(/\D/g, "").slice(0, 15);
    setFormData((prev) => ({
      ...prev,
      imei: valor,
    }));
  };

  // Handler para preço
  const handlePrecoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const valor = e.target.value.replace(/\D/g, "");
    setFormData((prev) => ({
      ...prev,
      preco: valor,
    }));
  };

  const handlePrecoAtacadoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const valor = e.target.value.replace(/\D/g, "");
    setFormData((prev) => ({
      ...prev,
      precoAtacado: valor,
    }));
  };

  const handleCustoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const valor = e.target.value.replace(/\D/g, "");
    const custoNum = valor ? parseInt(valor) / 100 : 0;
    const padrao = precosPeloCusto(custoNum);
    const vendaValor = valor ? String(Math.round(padrao.preco * 100)) : "";
    const atacadoValor = valor ? String(Math.round(padrao.precoAtacado * 100)) : "";

    setFormData((prev) => ({
      ...prev,
      custo: valor,
      preco: valor ? vendaValor : prev.preco,
      precoAtacado: valor ? atacadoValor : prev.precoAtacado,
    }));
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleEdit = (aparelho: Aparelho) => {
    setEditingId(aparelho.id);
    setShowOptionalFields(true);
    setFormData({
      categoria: (aparelho as any).categoria || "aparelho",
      marca: aparelho.marca || "",
      modelo: aparelho.modelo || "",
      imei: aparelho.imei || "",
      numeroSerie: aparelho.numeroSerie || "",
      cor: aparelho.cor || "",
      capacidade: aparelho.capacidade || "64GB",
      tamanho_ml: (aparelho as any).tamanho_ml || aparelho.capacidade || "100ml",
      tipo_perfume: (aparelho as any).tipo_perfume || "Eau de Parfum",
      tipo_acessorio: (aparelho as any).tipo_acessorio || "Capinha",
      quantidade: String((aparelho as any).quantidade || 1),
      condicao: aparelho.condicao,
      saudeBateria: (aparelho as any).saude_bateria || (aparelho as any).saudeBateria || "",
      preco: String(Math.round(aparelho.preco * 100)),
      precoAtacado: (aparelho as any).precoAtacado ? String(Math.round(((aparelho as any).precoAtacado || 0) * 100)) : "",
      custo: String(Math.round(((aparelho as any).custo || 0) * 100)),
      descricao: aparelho.descricao || "",
      cliente: aparelho.cliente || "",
      clienteId: aparelho.clienteId || null,
      acessorios: aparelho.acessorios || "",
      observacoes: aparelho.observacoes || "",
    });
    setShowForm(true);
  };

  // Extrator universal de marcas, modelos e cores (iPhones, MacBooks, PS5, Xbox, iPads, Android, etc.)
  // Utilitário para interpretar lista exportada do MercadoPhone está centralizado em src/lib/estoque/listaSimples.ts

  // ── Lista do MercadoPhone: importar ou remontar ──
  // Nada é gravado ao clicar. Primeiro o plano é montado contra o banco e a
  // tela mostra os números reais; só a confirmação executa. O histórico do
  // incidente de 10/09/2026 está em src/lib/estoque/remontagem.ts.
  const analisarListaMercadoPhone = async (modo: 'importar' | 'remontar') => {
    const margem = parseFloat(mercadoPhoneMargem) || 0;
    const itens = parseMercadoPhoneList(mercadoPhoneText, margem) as ItemListaImportada[];

    if (itens.length === 0) {
      toast.error('Nenhum aparelho válido identificado. Verifique o texto colado.');
      return;
    }

    setImportingMercadoPhone(true);
    try {
      const lojaId = usuario?.lojaId;
      // Paginado: acima de 1000 aparelhos, os excedentes pareciam fora da lista e
      // podiam receber baixa. Uma falha na leitura para tudo (não cai para a lista
      // em memória, que pode estar desatualizada).
      const data = await buscarTodasPaginas((de, ate) => {
        let query = supabase.from('aparelhos').select('*');
        if (lojaId) query = query.eq('loja_id', lojaId);
        return query.order('id').range(de, ate);
      });

      const plano = planejarRemontagem({
        itens,
        aparelhos: (data || []) as AparelhoRemontagem[],
        obterCodigo: (a) => getAparelhoCodigo(a),
      });
      // Se está na lista, a pessoa está com o aparelho: os vendidos já vêm marcados para voltar.
      const reentrada = plano.conflitosVendidos
        .filter((c) => conflitoPodeReentrar(c.aparelho))
        .map((c) => c.aparelho.id);
      setPlanoMercadoPhone({ modo, plano, reentrada });
    } catch (error: any) {
      console.error('Erro ao analisar lista MercadoPhone:', error);
      toast.error(`Não foi possível analisar a lista: ${error?.message || 'falha ao ler o estoque'}`);
    } finally {
      setImportingMercadoPhone(false);
    }
  };

  const handleProcessMercadoPhoneList = () => analisarListaMercadoPhone('importar');
  const handleRemontarEstoqueMercadoPhone = () => analisarListaMercadoPhone('remontar');

  const montarObservacaoMercadoPhone = (item: ItemListaImportada, idEtiqueta: string) =>
    [
      item.observacoes ? `Obs: ${item.observacoes}` : '',
      `ID: ${idEtiqueta}`,
      item.bateria ? `Bateria: ${item.bateria}` : '',
      item.isCellular && item.sufixoSerial ? `IMEI: ${item.sufixoSerial}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

  const executarPlanoMercadoPhone = async (incluirBaixa: boolean) => {
    if (!planoMercadoPhone) return;
    const { modo, plano, reentrada } = planoMercadoPhone;
    setExecutandoAcaoEstoque(incluirBaixa ? 'mercadophone_com_baixa' : 'mercadophone_sem_baixa');
    const toastId = toast.loading(modo === 'remontar' ? 'Remontando estoque...' : 'Importando aparelhos...');

    try {
      await salvarSnapshotBackup(
        aparelhos,
        usuario?.lojaId || null,
        modo === 'remontar' ? 'Backup Automático Antes de Remontar Estoque' : 'Backup Automático Antes de Importar Lista'
      );

      const r = await executarPlanoRemontagem(
        supabase,
        plano,
        {
          incluirBaixa,
          origem: modo === 'remontar' ? 'remontar_mercadophone' : 'importar_mercadophone',
          reentradaVendidos: reentrada,
        },
        {
          lojaId: usuario?.lojaId || null,
          usuarioId: usuario?.id || null,
          usuarioNome: usuario?.nome || null,
          criarAparelho: async (item) => {
            const criado = await criarAparelho({
              marca: item.marca,
              modelo: item.modelo,
              imei: item.isCellular ? item.sufixoSerial || '' : '',
              numeroSerie: item.idEtiqueta,
              cor: item.cor,
              capacidade: item.capacidade,
              condicao: item.condicao || 'seminovo',
              saude_bateria: item.bateria || '',
              preco: item.preco,
              custo: item.custo,
              descricao: item.raw,
              observacoes: montarObservacaoMercadoPhone(item, item.idEtiqueta),
              ativo: true,
              // A entrada é registrada por executarPlanoRemontagem, no lote da importação.
            } as any, { registrarEntrada: false });
            return criado as any;
          },
          dadosCadastrais: (item, aparelho) => {
            const dados: Record<string, unknown> = {
              modelo: item.modelo,
              capacidade: item.capacidade,
              cor: item.cor,
              condicao: item.condicao || 'seminovo',
              preco: item.preco,
              custo: item.custo > 0 ? item.custo : aparelho.custo,
              observacoes: montarObservacaoMercadoPhone(item, getAparelhoCodigo(aparelho)),
            };
            if (item.bateria) dados.saude_bateria = item.bateria;
            return dados;
          },
          registrarLog,
        }
      );

      const partes = [`${r.atualizados} atualizados`, `${r.criados} novos`];
      if (r.reentradas > 0) partes.push(`${r.reentradas} vendido(s) de volta com entrada nova`);
      if (modo === 'remontar') partes.push(`${r.baixados} baixados`);
      toast.success(`Estoque atualizado: ${partes.join(', ')}.`, { id: toastId, duration: 6000 });

      if (r.baixaBloqueada) {
        toast.warning(`Nenhum aparelho foi baixado: ${r.motivoBloqueio}`, { duration: 12000 });
      }
      if (r.conflitosVendidos > 0) {
        toast.warning(
          `${r.conflitosVendidos} item(ns) da lista constam como vendidos e ficaram fora do estoque. Confira manualmente.`,
          { duration: 12000 }
        );
      }
      if (!r.auditoriaCompleta) {
        toast.warning('A operação foi aplicada, mas parte da auditoria não foi gravada. Avise o suporte.', {
          duration: 12000,
        });
      }

      // Quem entra pela lista costuma ficar sem etiqueta: oferece gerar na hora.
      const atualizadosNaLista = plano.atualizar
        .filter((u) => r.idsAtualizados.includes(u.aparelho.id))
        .map((u) => u.aparelho);
      const idsEtiquetar = idsParaEtiquetar({ idsCriados: r.idsCriados, atualizados: atualizadosNaLista });
      if (idsEtiquetar.length > 0) {
        setEtiquetasPendentesLista({
          ids: idsEtiquetar,
          novos: r.idsCriados.length,
          existentes: idsEtiquetar.length - new Set(r.idsCriados).size,
        });
      }

      setPlanoMercadoPhone(null);
      setShowMercadoPhoneModal(false);
      setMercadoPhoneText('');
      await fetchAparelhos();
    } catch (error: any) {
      console.error('Erro ao aplicar lista MercadoPhone:', error);
      toast.error(`Erro ao aplicar a lista: ${error?.message || 'falha no processamento'}`, { id: toastId });
    } finally {
      setExecutandoAcaoEstoque(null);
    }
  };

  // ── Reativar aparelhos desativados ──
  // A versão anterior reativava TODOS os aparelhos da loja — vendidos inclusive —
  // e sobrescrevia a condição de todos para 'seminovo'.
  const handleRestaurarEstoqueDesativado = () => {
    setConfirmacaoRestauracao(selecionarCandidatosRestauracao(aparelhos as any[]));
  };

  const executarRestauracaoConfirmada = async () => {
    if (!confirmacaoRestauracao) return;
    const ids = confirmacaoRestauracao.restaurar.map((a: any) => a.id as string);
    if (ids.length === 0) return;

    setExecutandoAcaoEstoque('restaurar');
    const toastId = toast.loading(`Reativando ${ids.length} aparelho(s)...`);
    try {
      const r = await aplicarMudancaEstoque(supabase, {
        ids,
        patch: patchRestauracao(),
        tipo: 'restauracao',
        origem: 'restaurar_estoque',
        lojaId: usuario?.lojaId || null,
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: 'Reativação em massa de aparelhos desativados.',
        // Revalida no estado atual: quem foi vendido depois da prévia fica de fora.
        filtroElegivel: (estado) => selecionarCandidatosRestauracao([estado]).restaurar.length === 1,
      });

      await registrarLog({
        loja_id: usuario?.lojaId || null,
        usuario_id: usuario?.id || null,
        usuario_nome: usuario?.nome || null,
        tipo_evento: 'estoque',
        acao: 'Reativação em massa de estoque',
        detalhes: `Lote ${r.loteId}: ${r.afetados} aparelho(s) reativados de ${ids.length} elegíveis na prévia.`,
        valor_anterior: {
          elegiveis: ids.length,
          ignorados_vendidos: confirmacaoRestauracao.ignoradosVendidos.length,
          ignorados_ambiguos: confirmacaoRestauracao.ignoradosAmbiguos.length,
          ignorados_manutencao: confirmacaoRestauracao.ignoradosManutencao.length,
        },
        valor_novo: { lote_id: r.loteId, reativados: r.afetados, status: 'disponivel' },
      });

      toast.success(`${r.afetados} aparelho(s) de volta ao estoque.`, { id: toastId });
      if (!r.auditoriaRegistrada) {
        toast.warning('Reativação aplicada, mas a auditoria não foi gravada inteira. Avise o suporte.');
      }
      setConfirmacaoRestauracao(null);
      await fetchAparelhos();
    } catch (error: any) {
      toast.error(`Erro ao reativar: ${error?.message || 'falha no banco'}`, { id: toastId });
    } finally {
      setExecutandoAcaoEstoque(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroFormulario(null);

    const categoria = formData.categoria || 'aparelho';
    const emEdicao = editingId ? aparelhos.find((a) => a.id === editingId) : null;
    // IMEI (dígito verificador e duplicidade no estoque), marca, modelo e grafia
    // padronizada: a regra fica em src/lib/estoque/cadastroManual.ts.
    const validacao = validarCadastroManual(
      {
        categoria,
        marca: formData.marca,
        modelo: formData.modelo,
        imei: categoria === 'aparelho' || categoria === 'outro' ? formData.imei : '',
        numeroSerie: formData.numeroSerie,
        capacidade: categoria === 'perfume' ? formData.tamanho_ml : categoria === 'acessorio' ? formData.tipo_acessorio : formData.capacidade,
        cor: categoria === 'perfume' ? formData.tipo_perfume || 'Perfume' : formData.cor,
      },
      { aparelhos: aparelhos as any[], editandoId: editingId, imeiOriginal: emEdicao?.imei ?? null }
    );
    if (!validacao.ok) {
      setErroFormulario(validacao.erro);
      toast.error(validacao.erro);
      return;
    }

    const precoNumerico = formData.preco ? parseInt(formData.preco) / 100 : 0;
    const precoAtacadoNumerico = formData.precoAtacado ? parseInt(formData.precoAtacado) / 100 : undefined;
    const custoNumerico = formData.custo ? parseInt(formData.custo) / 100 : 0;
    const qtd = parseInt(formData.quantidade) || 1;

    const payload = {
      ...formData,
      ...validacao.dados,
      categoria,
      quantidade: qtd,
      condicao: (categoria === 'perfume' || categoria === 'acessorio') ? 'novo' as const : formData.condicao,
      preco: precoNumerico,
      precoAtacado: precoAtacadoNumerico,
      custo: custoNumerico,
      saude_bateria: formData.saudeBateria,
      saudeBateria: formData.saudeBateria,
      clienteId: formData.clienteId || undefined,
      ativo: true,
    };

    let resultado: { error: string | null };
    if (editingId) {
      // Editar dados não mexe no ciclo de vida: sem `ativo`, um aparelho vendido
      // ou baixado continua fora do estoque em vez de voltar por causa de uma edição.
      const dadosEdicao: Partial<typeof payload> = { ...payload };
      delete dadosEdicao.ativo;
      resultado = await atualizarAparelhoComResultado(editingId, dadosEdicao as any);
    } else {
      // Código de 8 dígitos da etiqueta: antes era sorteado no hook e descartado,
      // e o aparelho cadastrado à mão ficava sem código para etiqueta e conferência.
      resultado = await criarAparelhoComResultado({ ...payload, codigo: gerarCodigoEtiqueta(aparelhos) } as any);
    }

    if (resultado.error) {
      // O formulário fica aberto com o que foi digitado e mostra o erro real.
      setErroFormulario(resultado.error);
      toast.error(resultado.error, { duration: 8000 });
      return;
    }

    toast.success(editingId ? 'Aparelho atualizado.' : 'Aparelho cadastrado no estoque.');
    handleCancel();
    // O estado local já foi atualizado pelo hook (setAparelhos); a sincronização com o banco roda em segundo plano
    void fetchAparelhos();
  };

  const handleDelete = async (id: string) => {
    if (confirm("Dar baixa neste aparelho? Ele sai do estoque e continua no histórico.")) {
      const sucesso = await deletarAparelho(id);
      if (sucesso) {
        toast.success("Aparelho baixado do estoque.");
      }
      void fetchAparelhos();
    }
  };

  const handleExportCSV = () => {
    if (aparelhos.length === 0) {
      alert("Nenhum aparelho para exportar!");
      return;
    }

    // Headers do CSV
    const headers = [
      "ID",
      "Marca",
      "Modelo",
      "IMEI",
      "Número de Série",
      "Cor",
      "Capacidade",
      "Condição",
      "Preço",
      "Descrição",
      "Cliente",
      "Acessórios",
      "Observações",
      "Data Cadastro",
    ];

    // Dados do CSV
    const rows = aparelhos.map((aparelho) => [
      aparelho.id,
      aparelho.marca,
      aparelho.modelo,
      aparelho.imei || "",
      aparelho.numeroSerie || "",
      aparelho.cor || "",
      aparelho.capacidade || "",
      aparelho.condicao,
      aparelho.preco,
      aparelho.descricao || "",
      aparelho.cliente || "",
      aparelho.acessorios || "",
      aparelho.observacoes || "",
      new Date(aparelho.dataCadastro).toLocaleDateString("pt-BR"),
    ]);

    // Montar CSV
    let csv = headers.join(",") + "\n";
    rows.forEach((row) => {
      csv += row
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(",") + "\n";
    });

    // Download do arquivo CSV
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `estoque_aparelhos_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ── Exportar Lista WhatsApp ──
  const handleExportWhatsApp = (modoAtacado: boolean = false) => {
    if (aparelhosAtivos.length === 0) {
      toast.error("Nenhum aparelho em estoque para exportar!");
      return;
    }

    const texto = gerarListaEstoqueWhatsApp(aparelhosAtivos, {
      modoAtacado,
      nomeLoja: storeConfig?.nomeLoja || 'PHONE CENTER',
    });

    // Copia para clipboard
    navigator.clipboard.writeText(texto)
      .then(() => toast.success(modoAtacado ? "Lista de Atacado copiada! 📋" : "Lista de Varejo copiada! 📋", { duration: 4000 }))
      .catch(() => {
        const blob = new Blob([texto], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `estoque_${modoAtacado ? 'atacado' : 'varejo'}_${new Date().toLocaleDateString("pt-BR").replace(/\//g, "-")}.txt`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Lista baixada como arquivo .txt!");
      });
  };

  // ── Baixar todo o estoque ──
  // Era um DELETE físico de todas as linhas ativas, protegido só por confirm().
  // Agora é baixa (status='baixado'), com backup, auditoria por lote e
  // confirmação digitando o nome da loja.
  const handleDeleteEstoque = () => {
    const ids = aparelhos.filter((a: any) => estaNoEstoque(a)).map((a) => a.id);
    if (ids.length === 0) {
      toast.info('O estoque já está vazio.');
      return;
    }
    setConfirmacaoBaixaTotal({ ids });
  };

  const executarBaixaTotalConfirmada = async () => {
    if (!confirmacaoBaixaTotal) return;
    const { ids } = confirmacaoBaixaTotal;
    setExecutandoAcaoEstoque('baixa_total');
    const toastId = toast.loading(`Baixando ${ids.length} aparelho(s)...`);
    try {
      await salvarSnapshotBackup(aparelhos, usuario?.lojaId || null, 'Backup Automático Antes de Baixar Todo o Estoque');

      const r = await aplicarMudancaEstoque(supabase, {
        ids,
        patch: patchSaida('baixado', 'baixa_massa'),
        tipo: 'baixa',
        origem: 'deletar_estoque',
        lojaId: usuario?.lojaId || null,
        usuarioId: usuario?.id || null,
        usuarioNome: usuario?.nome || null,
        observacao: 'Baixa de todo o estoque (menu "Baixar Todo o Estoque").',
        filtroElegivel: (estado) => estaNoEstoque(estado),
      });

      await registrarLog({
        loja_id: usuario?.lojaId || null,
        usuario_id: usuario?.id || null,
        usuario_nome: usuario?.nome || null,
        tipo_evento: 'estoque',
        acao: 'Baixa total do estoque',
        detalhes: `Lote ${r.loteId}: ${r.afetados} aparelho(s) baixados.`,
        valor_anterior: { em_estoque: ids.length },
        valor_novo: { lote_id: r.loteId, baixados: r.afetados, status: 'baixado', motivo_saida: 'baixa_massa' },
      });

      toast.success(`${r.afetados} aparelho(s) baixados. Nada foi apagado: o lote fica registrado na auditoria.`, {
        id: toastId,
        duration: 8000,
      });
      if (!r.auditoriaRegistrada) {
        toast.warning('Baixa aplicada, mas a auditoria não foi gravada inteira. Avise o suporte.');
      }
      setConfirmacaoBaixaTotal(null);
      await fetchAparelhos();
    } catch (error: any) {
      toast.error(`Erro ao baixar o estoque: ${error?.message || 'falha no banco'}`, { id: toastId });
    } finally {
      setExecutandoAcaoEstoque(null);
    }
  };

  const processarListaFornecedor = async () => {
    if (!supplierListText.trim()) return;

    // Captura o ID da loja atual a partir de um aparelho existente
    const currentLojaId = aparelhos.length > 0 ? ((aparelhos[0] as any).loja_id || aparelhos[0].lojaId) : null;

    if (!currentLojaId) {
      alert("Erro: Não foi possível identificar o ID da loja. Cadastre ao menos um aparelho manualmente primeiro.");
      return;
    }

    const lines = supplierListText.split('\n');
    let currentBrand = "Apple";
    let currentModel = "";
    let currentCapacity = "";
    let currentCondition: "novo" | "seminovo" | "usado" | "danificado" = "seminovo";
    let pendingColors: string[] = [];

    // Objeto para agrupar preços: { "Marca|Modelo|Capacidade|Condicao|Cor": [preços] }
    const groupedData: Record<string, number[]> = {};

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Detectar seção
      if (line.toUpperCase().includes("NOVOS LACRADOS")) {
        currentCondition = "novo";
        continue;
      }
      if (line.toUpperCase().includes("SEMI NOVOS")) {
        currentCondition = "seminovo";
        continue;
      }

      // Detectar modelo e capacidade
      const modelMatch = line.match(/^[📲📱]\s*\*?([^*🇺🇸%]+)\*?/iu);
      if (modelMatch) {
        let fullModel = modelMatch[1].replace(/\*/g, '').trim();
        // Remove emojis remanescentes do nome do modelo para garantir que o cadastro fique limpo e compatível com o script
        fullModel = fullModel.replace(/\p{Extended_Pictographic}/gu, '').trim();
        const capMatch = fullModel.match(/(\d+\s*(?:GB|TB))/i);
        if (capMatch) {
          currentCapacity = capMatch[1].toUpperCase().replace(/\s/g, "");
          currentModel = fullModel.replace(capMatch[0], "").trim();
        } else {
          currentModel = fullModel;
          // Sem capacidade na linha: fica vazio e vai para o banco como null, nunca 'N/A'.
          currentCapacity = "";
        }
        pendingColors = []; // Reset colors for new model
        continue;
      }

      // Detectar cor em linha separada (ex: 🔵BLUE)
      const colorOnlyMatch = line.match(/^[\u26aa\u26ab\ud83d\udd35\ud83d\udfe0\ud83c\udf38\ud83d\udfe2\ud83d\udfe1\ud83d\udfe3\ud83d\udc2a\ud83d\udc2d\ud83d\udd18\ud83d\udfe4\ud83d\udfe5\ud83d\udfe6\ud83d\udfe7\ud83d\udfe8\ud83d\udfe9\ud83d\udfea\ud83d\udfeb]\s*([A-Z\s/]+)$/i);
      if (colorOnlyMatch && !line.match(/\d/)) {
        pendingColors.push(colorOnlyMatch[1].trim());
        continue;
      }

      // Detectar preço
      const priceMatch = line.match(/(?:💰|💵|R\$|[\u26aa\u26ab\ud83d\udd35\ud83d\udfe0\ud83c\udf38\ud83d\udfe2\ud83d\udfe1\ud83d\udfe3\ud83d\udc2a\ud83d\udc2d\ud83d\udd18])\s*(?:R\$)?\s*(?:\d+%\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{3,})/i);

      if (priceMatch && currentModel) {
        let rawPrice = priceMatch[1].replace(/\./g, '').replace(',', '.');
        let costPrice = parseFloat(rawPrice);

        if (!isNaN(costPrice)) {
          // Clona as cores pendentes ou detecta a cor da linha
          const colorsToProcess = [...pendingColors];
          if (colorsToProcess.length === 0) {
            let detectedColor = "";
            if (line.includes("⚫")) detectedColor = "Preto";
            else if (line.includes("⚪")) detectedColor = "Branco/Prata";
            else if (line.includes("🔵")) detectedColor = "Azul";
            else if (line.includes("🟡")) detectedColor = "Dourado/Amarelo";
            else if (line.includes("🔴")) detectedColor = "Vermelho";
            else if (line.includes("🟣")) detectedColor = "Roxo";
            else if (line.includes("🟢")) detectedColor = "Verde";
            else if (line.includes("🩷")) detectedColor = "Rosa";
            else if (line.includes("🩶")) detectedColor = "Cinza";
            else if (line.includes("🔘")) detectedColor = "Space Gray/Titanium";
            else if (line.includes("🐪")) detectedColor = "Desert/Natural";
            else if (line.includes("🏜️")) detectedColor = "Desert";
            colorsToProcess.push(detectedColor);
          }

          // Agrupa os preços por chave única
          for (const cor of colorsToProcess) {
            const key = `${currentBrand}|${currentModel}|${currentCapacity}|${currentCondition}|${cor}`;
            if (!groupedData[key]) groupedData[key] = [];
            groupedData[key].push(costPrice);
          }

          pendingColors = [];
        }
      }
    }

    // Função para calcular o preço representativo (Lógica do WhatsApp Engine)
    const getRepresentativePrice = (prices: number[]) => {
      if (prices.length === 0) return 0;
      const sortedPrices = [...prices].sort((a, b) => b - a);
      const counts: Record<number, number> = {};
      prices.forEach(p => counts[p] = (counts[p] || 0) + 1);
      const maxFreq = Math.max(...Object.values(counts));
      const modes = Object.keys(counts)
        .filter(p => counts[Number(p)] === maxFreq)
        .map(Number)
        .sort((a, b) => b - a);
      const bestMode = modes[0];

      if (maxFreq > 1) return bestMode;
      if (prices.length >= 3) {
        const topHalf = sortedPrices.slice(0, Math.ceil(prices.length / 2));
        return topHalf.reduce((a, b) => a + b, 0) / topHalf.length;
      }
      return sortedPrices[0];
    };

    const aparelhosParaCriar: any[] = [];
    for (const [key, prices] of Object.entries(groupedData)) {
      const [marca, modelo, capacidade, condicao, cor] = key.split('|');
      const representativePrice = getRepresentativePrice(prices);
      const precosDaLista = precosPeloCusto(representativePrice);

      aparelhosParaCriar.push({
        loja_id: currentLojaId,
        marca,
        modelo,
        imei: null,
        numeroSerie: null,
        cor: cor || null,
        capacidade: capacidade || null,
        condicao,
        preco: precosDaLista.preco,
        precoAtacado: precosDaLista.precoAtacado,
        custo: representativePrice,
        descricao: "",
        cliente: "",
        clienteId: null,
        acessorios: "",
        observacoes: `Importado via Lista em ${new Date().toLocaleDateString()} (Baseado em ${prices.length} itens)`,
        ativo: true
      });
    }

    if (aparelhosParaCriar.length === 0) {
      alert("Nenhum aparelho identificado na lista. Verifique o formato.");
      return;
    }

    // Nada é gravado aqui: a confirmação pede a quantidade digitada.
    setConfirmacaoFornecedor({ aparelhos: aparelhosParaCriar });
  };

  const executarCadastroFornecedorConfirmado = async () => {
    if (!confirmacaoFornecedor) return;
    const aparelhosParaCriar = confirmacaoFornecedor.aparelhos;
    setExecutandoAcaoEstoque('fornecedor');
    const toastId = toast.loading(`Cadastrando ${aparelhosParaCriar.length} aparelho(s)...`);

    try {
      // Realiza o insert de todos os aparelhos em uma única chamada ao banco.
      // Cadastro: as linhas criadas são registradas logo abaixo com registrarEntradaEstoque.
      const { data: criados, error: bulkError } = await supabase
        .from('aparelhos') // estoque-guard: auditado
        .insert(aparelhosParaCriar)
        .select('id, loja_id, ativo, status, condicao');

      if (bulkError) throw bulkError;

      // Os aparelhos já existem: falha na auditoria só avisa, não vira "erro ao cadastrar".
      // Um lote só para a lista inteira: aparece em "Desfazer operação".
      try {
        const entrada = await registrarEntradaEstoque(supabase, {
          aparelhos: criados || [],
          origem: 'manual',
          loteId: gerarLoteId(),
          lojaId: usuario?.lojaId || null,
          usuarioId: usuario?.id || null,
          usuarioNome: usuario?.nome || null,
          observacao: 'Cadastro em massa por lista de fornecedor',
        });
        if (!entrada.auditoriaRegistrada) throw new Error(entrada.erroAuditoria || 'auditoria incompleta');
      } catch (erroAuditoria: any) {
        toast.warning('Aparelhos cadastrados, mas a entrada no estoque não foi gravada inteira na auditoria. Avise o suporte.', {
          description: erroAuditoria?.message,
        });
      }

      toast.success(`${aparelhosParaCriar.length} aparelho(s) cadastrados de uma vez.`, { id: toastId });
      setConfirmacaoFornecedor(null);
      setShowSupplierModal(false);
      setSupplierListText("");
      await fetchAparelhos();
    } catch (err: any) {
      console.error("❌ Erro no cadastro em massa:", err);
      toast.error(`Erro ao cadastrar: ${err?.message || 'Erro desconhecido'}`, { id: toastId });
    } finally {
      setExecutandoAcaoEstoque(null);
    }
  };

  if (!isMounted) return null;

  const handleGenerateCertificate = async (aparelho: Aparelho) => {
    try {
      const assinaturaEmpresaUrl = `${window.location.origin}/assinatura-nota.png`;
      const certificadoHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Certificado - ${aparelho.marca} ${aparelho.modelo}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 20px; background: #fff; color: #333; }
            .container { padding: 40px; max-width: 800px; margin: 0 auto; border: 1px solid #eee; border-radius: 15px; box-shadow: 0 10px 40px rgba(0,0,0,0.1); }
            .header { text-align: center; margin-bottom: 40px; border-bottom: 3px solid #5a67d8; padding-bottom: 20px; }
            .header h1 { color: #5a67d8; margin: 0; font-size: 32px; font-weight: bold; }
            .header p { color: #666; margin: 10px 0 0 0; font-size: 14px; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 30px; }
            .card { background: #f8f9fa; padding: 15px; border-radius: 8px; border: 1px solid #e0e0e0; }
            .card-title { color: #5a67d8; font-weight: bold; margin: 0 0 5px 0; font-size: 12px; text-transform: uppercase; }
            .card-value { margin: 0; font-size: 18px; font-weight: bold; }
            .card-mono { font-family: 'Courier New', monospace; font-size: 16px; }
            .section { background: #f0f4ff; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #5a67d8; }
            .section-warning { background: #fef3c7; border-left-color: #f59e0b; }
            .section-warning .section-title { color: #d97706; }
            .section-title { color: #5a67d8; font-weight: bold; margin: 0 0 8px 0; font-size: 12px; text-transform: uppercase; }
            .footer { text-align: center; margin-top: 40px; padding-top: 20px; border-top: 2px solid #eee; }
            .footer p { color: #999; margin: 5px 0; font-size: 12px; }
            .signature-block { margin: 0 auto 16px auto; width: fit-content; text-align: center; }
            .signature-holder { height: 56px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 4px; }
            .signature-image { max-width: 180px; max-height: 64px; object-fit: contain; display: block; }
            .signature-label { color: #5a67d8; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }
            @media print {
              body { background: white; padding: 0; }
              .container { padding: 20px; width: 100%; max-width: 100%; border: none; box-shadow: none; }
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>📱 CERTIFICADO DO APARELHO</h1>
              <p>Documento de Registro e Autenticação</p>
            </div>

            <div class="grid">
              <div class="card">
                <p class="card-title">Marca</p>
                <p class="card-value">${aparelho.marca}</p>
              </div>
              <div class="card">
                <p class="card-title">Modelo</p>
                <p class="card-value">${aparelho.modelo}</p>
              </div>
              <div class="card">
                <p class="card-title">IMEI</p>
                <p class="card-value card-mono">${aparelho.imei || "Não informado"}</p>
              </div>
              <div class="card">
                <p class="card-title">Série</p>
                <p class="card-value card-mono">${aparelho.numeroSerie || "Não informado"}</p>
              </div>
              <div class="card">
                <p class="card-title">Cor</p>
                <p class="card-value">${aparelho.cor || "Não informado"}</p>
              </div>
              <div class="card">
                <p class="card-title">Capacidade</p>
                <p class="card-value">${aparelho.capacidade || "Não informado"}</p>
              </div>
              <div class="card">
                <p class="card-title">Condição</p>
                <p class="card-value">
                  ${aparelho.condicao === "novo" ? "🆕 Novo" : aparelho.condicao === "seminovo" ? "⭐ Seminovo" : aparelho.condicao === "usado" ? "♻️ Usado" : "⚠️ Danificado"}
                </p>
              </div>
              <div class="card">
                <p class="card-title">Preço</p>
                <p class="card-value">R$ ${(Number(aparelho.preco) || 0).toFixed(2).replace(".", ",")}</p>
              </div>
            </div>

            ${aparelho.descricao ? `
            <div class="section">
              <p class="section-title">Descrição</p>
              <p style="margin: 0; line-height: 1.6;">${aparelho.descricao}</p>
            </div>
            ` : ""}

            ${aparelho.cliente ? `
            <div class="section">
              <p class="section-title">Cliente Proprietário</p>
              <p style="margin: 0; font-size: 16px;">${aparelho.cliente}</p>
            </div>
            ` : ""}

            ${aparelho.acessorios ? `
            <div class="section">
              <p class="section-title">Acessórios Inclusos</p>
              <p style="margin: 0; line-height: 1.6;">${aparelho.acessorios}</p>
            </div>
            ` : ""}

            ${aparelho.observacoes ? `
            <div class="section section-warning">
              <p class="section-title">📝 Observações</p>
              <p style="margin: 0; line-height: 1.6;">${aparelho.observacoes}</p>
            </div>
            ` : ""}

            <div class="footer">
              <div class="signature-block">
                <div class="signature-holder">
                  <img src="${assinaturaEmpresaUrl}" alt="Assinatura da loja" class="signature-image" onerror="this.style.display='none'" />
                </div>
                <div class="signature-label">Autenticação da Loja</div>
              </div>
              <p>📅 Registrado em: ${new Date(aparelho.dataCadastro).toLocaleDateString("pt-BR", { year: "numeric", month: "long", day: "numeric" })}</p>
              <p>ID do Sistema: <span style="font-family: 'Courier New', monospace; background: #f8f9fa; padding: 2px 6px; border-radius: 4px;">${aparelho.id}</span></p>
              <p style="color: #5a67d8; margin: 10px 0 0 0; font-size: 11px; font-weight: bold; text-transform: uppercase;">Este é um documento de registro eletrônico autenticado</p>
            </div>
          </div>
          <script>window.onload = function() { document.documentElement.style.colorScheme = 'light'; window.print(); window.onafterprint = function(){ window.close(); } };</script>
        </body>
        </html>
      `;

      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(certificadoHtml);
        printWindow.document.close();
      } else {
        alert("Por favor, permita pop-ups para gerar o certificado.");
      }
    } catch (err) {
      console.error("Erro ao gerar PDF:", err);
      alert("Erro ao gerar o documento.");
    }
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingId(null);
    setErroFormulario(null);
    setShowOptionalFields(false);
    setFormData({
      categoria: "aparelho",
      marca: "",
      modelo: "",
      imei: "",
      numeroSerie: "",
      cor: "",
      capacidade: "64GB",
      tamanho_ml: "100ml",
      tipo_perfume: "Eau de Parfum",
      tipo_acessorio: "Capinha",
      quantidade: "1",
      condicao: "seminovo",
      saudeBateria: "",
      preco: "",
      precoAtacado: "",
      custo: "",
      descricao: "",
      cliente: "",
      clienteId: null,
      acessorios: "",
      observacoes: "",
    });
  };

  const handleNovoClienteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!novoClienteData.nome || !novoClienteData.email || !novoClienteData.telefone) {
      alert("Preencha Nome, Email e Telefone!");
      return;
    }

    const novoCliente = await criarCliente({
      nome: novoClienteData.nome,
      email: novoClienteData.email,
      telefone: novoClienteData.telefone,
      cpf: novoClienteData.cpf || "",
      endereco: novoClienteData.endereco || "",
      cidade: novoClienteData.cidade || "",
      estado: novoClienteData.estado || "",
      cep: novoClienteData.cep || "",
      ativo: true,
    });

    if (novoCliente) {
      setFormData((prev) => ({
        ...prev,
        cliente: novoClienteData.nome,
        clienteId: novoCliente.id,
      }));
    }

    setNovoClienteData({
      nome: "",
      email: "",
      telefone: "",
      cpf: "",
      endereco: "",
      cidade: "",
      estado: "",
      cep: "",
    });

    setShowNovoClientePopup(false);
    await fetchClientes();
  };

  const condicaoEmoji = (condicao: string) => {
    switch (condicao) {
      case "novo":
        return "🆕";
      case "seminovo":
        return "⭐";
      case "usado":
        return "♻️";
      case "danificado":
        return "⚠️";
      default:
        return "📱";
    }
  };

  const condicaoLabel = (condicao: string) => {
    switch (condicao) {
      case "novo":
        return "Novo";
      case "seminovo":
        return "Seminovo";
      case "usado":
        return "Usado";
      case "danificado":
        return "Danificado";
      default:
        return condicao;
    }
  };

  const filtrosAtivosCount =
    (categoriaFiltro !== "todos" ? 1 : 0) +
    (filtroStatus !== "todos" ? 1 : 0) +
    (filtroRapido !== "todos" ? 1 : 0) +
    (ordenacao !== "recentes" ? 1 : 0);

  const temFiltroAplicado =
    Boolean(searchTerm.trim()) || filtrosAtivosCount > 0;

  const limparTodosFiltros = () => {
    setSearchTerm("");
    setCategoriaFiltro("todos");
    setFiltroStatus("todos");
    setFiltroRapido("todos");
    setOrdenacao("recentes");
  };

  const formatarMoedaKpi = (valor: number) =>
    valor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    });

  return (
    <div className="panel-shell space-y-2.5 sm:space-y-4 pt-2 pb-8 transition-all duration-300">
      {usuario?.lojaId && checkIsStoreAdmin(usuario) && (
        <FilaUpgrades key={usuario.lojaId} loja={usuario.lojaId} atualizar={fetchAparelhos} />
      )}
      {checkIsStoreAdmin(usuario) && (
        <div className="space-y-2.5">
          <button
            type="button"
            aria-expanded={consultasEstoque !== null}
            aria-controls="estoque-consultas"
            className="rounded-xl border border-white/10 bg-slate-900/60 hover:bg-slate-800/80 backdrop-blur-xl px-3 py-1.5 text-xs font-semibold text-slate-200 transition-all cursor-pointer"
            onClick={() => setConsultasEstoque(atual => atual ? null : 'estoque')}
          >
            {consultasEstoque ? 'Recolher consultas' : 'Giro de estoque e histórico por IMEI'}
          </button>
          <div id="estoque-consultas" hidden={!consultasEstoque}>
            {consultasEstoque && <OperacaoLoja inicial={consultasEstoque} compararLojas={checkIsSuperAdmin(usuario)} />}
          </div>
        </div>
      )}
      {/* Cabeçalho compacto com acesso rápido */}
      <div className="rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-xl p-3 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight truncate">
                Estoque
              </h2>
              <Badge
                variant="outline"
                className="shrink-0 bg-cyan-500/15 text-cyan-300 border-cyan-500/30 text-[10.5px] font-bold px-2 py-0.5 tabular-nums"
              >
                {resumoEstoque.totalUnidades}
              </Badge>
            </div>
            <p className="hidden sm:block text-xs text-slate-400 font-medium mt-0.5">
              {resumoEstoque.modelosUnicos}{" "}
              {resumoEstoque.modelosUnicos === 1 ? "modelo" : "modelos"} em estoque
              {contagens.acessorios > 0 && (
                <span>
                  {" "}
                  • {contagens.acessorios}{" "}
                  {contagens.acessorios === 1 ? "acessório" : "acessórios"} à parte
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Mobile: menu unificado Ações */}
            <div className="md:hidden">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="bg-slate-900/75 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold rounded-2xl px-2.5 text-xs border border-white/10 flex items-center gap-1 shrink-0 whitespace-nowrap h-9 cursor-pointer"
                    aria-label="Ações do estoque"
                  >
                    <MoreHorizontal className="h-4 w-4 text-slate-300" />
                    <span>Ações</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-64 max-h-[75vh] overflow-y-auto bg-slate-900 border border-slate-800 text-slate-100 p-1.5 rounded-2xl shadow-2xl backdrop-blur-xl z-[1000]"
                >
                  {podeVerFinanceiro && (
                    <DropdownMenuItem
                      onClick={() => setModoBalcao((prev) => !prev)}
                      className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                    >
                      {modoBalcao ? (
                        <EyeOff className="h-4 w-4 text-amber-400 shrink-0" />
                      ) : (
                        <Eye className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <span className="font-semibold text-xs">
                        {modoBalcao ? "Mostrar custos (sair do Balcão)" : "Modo Balcão (ocultar custos)"}
                      </span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => setShowEdicaoMassa(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <Edit2 className="h-4 w-4 text-cyan-400 shrink-0" />
                    <span className="font-semibold text-xs">Editar em massa</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator className="bg-slate-800 my-1" />
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Importar
                  </div>
                  <DropdownMenuItem
                    onClick={() => setShowMercadoPhoneModal(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <RefreshCw className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Lista Simples (Remontar / Importar)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setShowSupplierModal(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <List className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Lista Fornecedor</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator className="bg-slate-800 my-1" />
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Exportar
                  </div>
                  <DropdownMenuItem
                    disabled={aparelhosAtivos.length === 0}
                    onClick={() => setShowExportarMPModal(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-medium">Exportar p/ Mercado Phone</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={aparelhosAtivos.length === 0}
                    onClick={async () => {
                      if (aparelhosAtivos.length === 0) {
                        toast.error("Nenhum aparelho ativo para exportar!");
                        return;
                      }
                      try {
                        const nome = await exportarCsvEstoqueParaMercadoPhone(aparelhosAtivos);
                        toast.success(`CSV Mercado Phone baixado: ${nome}`);
                      } catch {
                        toast.error("Erro ao baixar CSV Mercado Phone");
                      }
                    }}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <Download className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-medium">Baixar CSV Mercado Phone</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={aparelhosAtivos.length === 0}
                    onClick={handleExportCSV}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Exportar CSV Geral</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={aparelhosAtivos.length === 0}
                    onClick={() => handleExportWhatsApp(false)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <MessageCircle className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Lista WhatsApp (Varejo)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={aparelhosAtivos.length === 0}
                    onClick={() => handleExportWhatsApp(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <Package className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Lista WhatsApp (Atacado)</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator className="bg-slate-800 my-1" />
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Gerenciar
                  </div>
                  <DropdownMenuItem
                    onClick={() => setShowSaidas(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <History className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium flex-1">Saídas / Histórico</span>
                    {saidas.length > 0 && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300 tabular-nums">
                        {saidas.length}
                      </span>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setShowAtacadoModal(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <Tag className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Editar Valores de Atacado</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setShowBackupModal(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <RotateCcw className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Restaurar Ponto de Backup</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={handleRestaurarEstoqueDesativado}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <PackageCheck className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Reativar Desativados</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setShowDesfazerLote(true)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
                  >
                    <Undo2 className="h-4 w-4 text-blue-400 shrink-0" />
                    <span className="text-xs font-medium">Desfazer Operação em Massa</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-slate-800 my-1" />
                  <DropdownMenuItem
                    onClick={handleDeleteEstoque}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-rose-950/40 focus:bg-rose-950/40 cursor-pointer text-rose-300"
                  >
                    <Trash2 className="h-4 w-4 text-rose-400 shrink-0" />
                    <span className="text-xs font-medium">Baixar Todo o Estoque</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <Button
              onClick={() => setShowCofres(true)}
              className="bg-slate-900/75 hover:bg-slate-800 text-cyan-300 hover:text-white font-semibold rounded-2xl px-2.5 sm:px-3 text-xs border border-white/10 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-9 sm:h-10 cursor-pointer"
              title="Cofres: onde cada unidade está, transferência entre cofres e conferência por cofre"
              aria-label="Cofres"
            >
              <Vault className="h-4 w-4 text-cyan-400" />
              <span className="hidden sm:inline">Cofres</span>
            </Button>

            <Button
              onClick={() => setShowConferenciaModal(true)}
              className="bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 hover:text-white font-semibold rounded-2xl px-2.5 sm:px-3 text-xs border border-cyan-500/35 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-9 sm:h-10 cursor-pointer"
              title="Conferir estoque"
              aria-label="Conferir estoque"
            >
              <ShieldCheck className="h-4 w-4 text-cyan-300" />
              <span className="hidden sm:inline">Conferir</span>
            </Button>

            <Button
              onClick={() => setShowForm(!showForm)}
              className="bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-2xl px-3 sm:px-4 text-xs sm:text-sm shadow-sm shadow-blue-950/40 flex items-center gap-1.5 transition-all active:scale-[0.98] shrink-0 whitespace-nowrap h-9 sm:h-10 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span className="sm:hidden">Novo</span>
              <span className="hidden sm:inline">Novo Aparelho</span>
            </Button>
          </div>
        </div>

        {/* Barra de utilitários compacta (apenas desktop md+; no mobile está unificada em "Ações") */}
        <div className="hidden md:flex w-full items-center gap-1.5 flex-wrap">
          {podeVerFinanceiro && (
            <button
              type="button"
              onClick={() => setModoBalcao((prev) => !prev)}
              title={
                modoBalcao
                  ? "Modo Balcão ativo (custos ocultos). Clique para mostrar custos."
                  : "Ativar Modo Balcão para ocultar custos na frente do cliente"
              }
              className={cn(
                "h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer",
                modoBalcao
                  ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                  : "bg-slate-900/70 hover:bg-slate-800 text-slate-300 border-white/10"
              )}
            >
              {modoBalcao ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{modoBalcao ? "Custos Ocultos" : "Balcão"}</span>
            </button>
          )}

          <Button
            onClick={() => setShowEdicaoMassa(true)}
            className="bg-slate-900/70 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold rounded-xl px-2.5 sm:px-3 text-xs border border-white/10 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-8 sm:h-9 cursor-pointer"
            title="Mudar cor, capacidade, preço e observação de vários aparelhos de uma vez"
          >
            <Edit2 className="h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Editar em massa</span>
            <span className="sm:hidden">Em massa</span>
          </Button>

          {/* Menu Importar */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="bg-slate-900/70 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold rounded-xl px-2.5 sm:px-3 text-xs border border-white/10 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-8 sm:h-9 cursor-pointer">
                <Download className="h-3.5 w-3.5 text-blue-400" />
                Importar
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-60 bg-slate-900 border border-slate-800 text-slate-100 p-1.5 rounded-2xl shadow-2xl backdrop-blur-xl z-[1000]"
            >
              <DropdownMenuItem
                onClick={() => setShowMercadoPhoneModal(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <RefreshCw className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">
                    Lista Simples (Remontar / Importar)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Importar lista simples de produtos e atualizar
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="bg-slate-800 my-1" />

              <DropdownMenuItem
                onClick={() => setShowSupplierModal(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <List className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Lista Fornecedor</div>
                  <div className="text-[10px] text-slate-400">
                    Importar lote simples de fornecedor
                  </div>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Menu Exportar */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                disabled={aparelhosAtivos.length === 0}
                className="bg-slate-900/70 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold rounded-xl px-2.5 sm:px-3 text-xs border border-white/10 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-8 sm:h-9 cursor-pointer"
              >
                <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" />
                Exportar
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 bg-slate-900 border border-slate-800 text-slate-100 p-1.5 rounded-2xl shadow-2xl backdrop-blur-xl z-[1000]"
            >
              <DropdownMenuItem
                onClick={() => setShowExportarMPModal(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white flex items-center gap-1.5">
                    Exportar p/ Mercado Phone
                    <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded-md font-semibold border border-emerald-500/30">
                      .csv / .xlsx
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Planilha e CSV oficiais para importar no MP
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={async () => {
                  if (aparelhosAtivos.length === 0) {
                    toast.error("Nenhum aparelho ativo para exportar!");
                    return;
                  }
                  try {
                    const nome = await exportarCsvEstoqueParaMercadoPhone(aparelhosAtivos);
                    toast.success(`CSV Mercado Phone baixado: ${nome}`);
                  } catch {
                    toast.error("Erro ao baixar CSV Mercado Phone");
                  }
                }}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <Download className="h-4 w-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white flex items-center gap-1.5">
                    Baixar CSV Mercado Phone
                    <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded-md font-semibold border border-emerald-500/30">
                      .csv direto
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Download em 1 clique do CSV compatível com MP
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="bg-slate-800 my-1" />

              <DropdownMenuItem
                onClick={handleExportCSV}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <FileSpreadsheet className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Exportar CSV Geral</div>
                  <div className="text-[10px] text-slate-400">Planilha completa do estoque</div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="bg-slate-800 my-1" />

              <DropdownMenuItem
                onClick={() => handleExportWhatsApp(false)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <MessageCircle className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Lista WhatsApp (Varejo)</div>
                  <div className="text-[10px] text-slate-400">
                    Lista sem preços / estoque geral
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => handleExportWhatsApp(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <Package className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Lista WhatsApp (Atacado)</div>
                  <div className="text-[10px] text-slate-400">
                    Lista com valores de atacado para lojistas
                  </div>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Menu Gerenciar */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="bg-slate-900/70 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold rounded-xl px-2.5 sm:px-3 text-xs border border-white/10 flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap h-8 sm:h-9 cursor-pointer">
                <Settings className="h-3.5 w-3.5 text-slate-400" />
                Gerenciar
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 bg-slate-900 border border-slate-800 text-slate-100 p-1.5 rounded-2xl shadow-2xl backdrop-blur-xl z-[1000]"
            >
              <DropdownMenuItem
                onClick={() => setShowSaidas(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <History className="h-4 w-4 text-blue-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-xs text-white flex items-center justify-between gap-2">
                    <span>Saídas / Histórico</span>
                    {saidas.length > 0 && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300 tabular-nums">
                        {saidas.length}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Vendas, baixas e histórico detalhado de saídas
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="bg-slate-800 my-1" />

              <DropdownMenuItem
                onClick={() => setShowAtacadoModal(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <Tag className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Editar Valores de Atacado</div>
                  <div className="text-[10px] text-slate-400">
                    Ajuste de preços de revenda em lote
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => setShowBackupModal(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <RotateCcw className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Restaurar Ponto de Backup</div>
                  <div className="text-[10px] text-slate-400">
                    Prévia e comparação de restauração
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={handleRestaurarEstoqueDesativado}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <PackageCheck className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Reativar Desativados</div>
                  <div className="text-[10px] text-slate-400">
                    Mostra a contagem antes de aplicar
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => setShowDesfazerLote(true)}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-slate-800 focus:bg-slate-800 cursor-pointer text-slate-200"
              >
                <Undo2 className="h-4 w-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-white">Desfazer Operação em Massa</div>
                  <div className="text-[10px] text-slate-400">
                    Últimas 24 h: remontagem, baixa total, conferência...
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="bg-slate-800 my-1" />

              <DropdownMenuItem
                onClick={handleDeleteEstoque}
                className="flex items-center gap-2.5 p-3 rounded-xl hover:bg-rose-950/40 focus:bg-rose-950/40 cursor-pointer text-rose-300"
              >
                <Trash2 className="h-4 w-4 text-rose-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs text-rose-300">Baixar Todo o Estoque</div>
                  <div className="text-[10px] text-rose-400/80">
                    Sai da tela sem apagar · backup e auditoria
                  </div>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* KPIs super compactos e clicáveis */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-2.5">
        <button
          type="button"
          onClick={() => {
            setFiltroStatus("todos");
            setFiltroRapido("todos");
            if (categoriaFiltro === "acessorio") {
              setCategoriaFiltro("aparelho");
            }
          }}
          className={cn(
            "text-left rounded-2xl px-2.5 py-2 sm:p-3.5 border transition-all duration-200 bg-slate-900/60 backdrop-blur-xl cursor-pointer",
            filtroStatus === "todos" && filtroRapido === "todos" && categoriaFiltro !== "acessorio"
              ? "border-cyan-500/50 bg-cyan-500/10"
              : "border-white/10 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
              Em Estoque
            </span>
            <Smartphone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          </div>
          <p className="text-base sm:text-xl font-bold text-white tabular-nums mt-0.5 leading-tight">
            {resumoEstoque.totalUnidades}
          </p>
          <p className="hidden sm:block text-xs text-slate-400 truncate">
            {resumoEstoque.novos} novos • {resumoEstoque.seminovos} semi
          </p>
        </button>

        {!ocultarCustos ? (
          <div className="text-left rounded-2xl px-2.5 py-2 sm:p-3.5 border bg-slate-900/60 border-white/10 backdrop-blur-xl">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                {resumoEstoque.valorTotalVenda > 0 ? "Valor Venda" : "Capital Custo"}
              </span>
              <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </div>
            <p className="text-base sm:text-xl font-bold text-white tabular-nums truncate mt-0.5 leading-tight">
              {formatarMoedaKpi(
                resumoEstoque.valorTotalVenda > 0
                  ? resumoEstoque.valorTotalVenda
                  : resumoEstoque.valorTotalCusto
              )}
            </p>
            <p className="hidden sm:block text-xs text-slate-400 truncate">
              {resumoEstoque.valorTotalCusto > 0 && resumoEstoque.valorTotalVenda > 0
                ? `Custo: ${formatarMoedaKpi(resumoEstoque.valorTotalCusto)}`
                : resumoEstoque.valorTotalAtacado > 0
                  ? `Atacado: ${formatarMoedaKpi(resumoEstoque.valorTotalAtacado)}`
                  : `${resumoEstoque.modelosUnicos} modelos`}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setViewMode("grouped")}
            className={cn(
              "text-left rounded-2xl px-2.5 py-2 sm:p-3.5 border transition-all duration-200 bg-slate-900/60 backdrop-blur-xl cursor-pointer",
              viewMode === "grouped"
                ? "border-emerald-500/50 bg-emerald-500/10"
                : "border-white/10 hover:border-white/20"
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                Na Loja
              </span>
              <FolderKanban className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </div>
            <p className="text-base sm:text-xl font-bold text-white tabular-nums mt-0.5 leading-tight">
              {resumoEstoque.naLoja}
            </p>
            <p className="hidden sm:block text-xs text-slate-400 truncate">
              {resumoEstoque.modelosUnicos} modelos
            </p>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            const ativando = filtroRapido !== "sem_preco";
            setFiltroRapido(ativando ? "sem_preco" : "todos");
            if (ativando && (categoriaFiltro === "acessorio" || (categoriaFiltro === "todos" && contagens.perfumes === 0 && contagens.outros === 0))) {
              setCategoriaFiltro("aparelho");
            }
          }}
          className={cn(
            "text-left rounded-2xl px-2.5 py-2 sm:p-3.5 border transition-all duration-200 bg-slate-900/60 backdrop-blur-xl cursor-pointer",
            filtroRapido === "sem_preco"
              ? "border-amber-500/60 bg-amber-500/15"
              : resumoEstoque.semPreco > 0
                ? "border-amber-500/35 hover:border-amber-500/55"
                : "border-white/10 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
              Sem Preço
            </span>
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          </div>
          <p className="text-base sm:text-xl font-bold text-white tabular-nums mt-0.5 leading-tight">
            {resumoEstoque.semPreco}
          </p>
          <p className="hidden sm:block text-xs text-slate-400 truncate">
            {resumoEstoque.semPreco > 0 ? "Precificar itens" : "Tudo precificado"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            if (resumoEstoque.emManutencao > 0 || filtroStatus === "manutencao") {
              setFiltroStatus((prev) => (prev === "manutencao" ? "todos" : "manutencao"));
            } else if (resumoEstoque.parados30d > 0) {
              const ativando = filtroRapido !== "parados_30d";
              setFiltroRapido(ativando ? "parados_30d" : "todos");
              if (ativando && (categoriaFiltro === "acessorio" || (categoriaFiltro === "todos" && contagens.perfumes === 0 && contagens.outros === 0))) {
                setCategoriaFiltro("aparelho");
              }
            } else {
              setFiltroStatus((prev) => (prev === "manutencao" ? "todos" : "manutencao"));
            }
          }}
          className={cn(
            "text-left rounded-2xl px-2.5 py-2 sm:p-3.5 border transition-all duration-200 bg-slate-900/60 backdrop-blur-xl cursor-pointer",
            filtroStatus === "manutencao" || filtroRapido === "parados_30d"
              ? "border-blue-500/60 bg-blue-500/15"
              : "border-white/10 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
              {resumoEstoque.emManutencao > 0 || resumoEstoque.parados30d === 0
                ? "Com Técnico"
                : "Parados +30d"}
            </span>
            {resumoEstoque.emManutencao > 0 || resumoEstoque.parados30d === 0 ? (
              <Wrench className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            )}
          </div>
          <p className="text-base sm:text-xl font-bold text-white tabular-nums mt-0.5 leading-tight">
            {resumoEstoque.emManutencao > 0 || resumoEstoque.parados30d === 0
              ? resumoEstoque.emManutencao
              : resumoEstoque.parados30d}
          </p>
          <p className="hidden sm:block text-xs text-slate-400 truncate">
            {resumoEstoque.emManutencao > 0
              ? `${resumoEstoque.parados30d} parados +30d`
              : resumoEstoque.parados30d > 0
                ? "Há mais de 30 dias"
                : "Em manutenção"}
          </p>
        </button>
      </div>

      {/* Área Principal do Estoque */}
      <GlassCard className="rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-xl p-3 sm:p-5">
        <div className="space-y-3">
          {/* Barra de Busca destacada + Scanner IMEI em destaque ciano */}
          <div className="flex flex-col lg:flex-row gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="flex-1 min-w-0 flex items-center gap-2 rounded-2xl bg-slate-900/75 border border-white/10 px-3 h-11 focus-within:border-cyan-500/60 focus-within:ring-2 focus-within:ring-cyan-500/20 transition-all">
                <Search className="w-4 h-4 text-slate-400 shrink-0 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar modelo, IMEI, cor, capacidade ou código..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-transparent border-0 outline-none flex-1 min-w-0 text-xs sm:text-sm text-white placeholder:text-slate-400"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    aria-label="Limpar busca"
                    className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowScanner(true)}
                title="Escanear IMEI ou código de barras com a câmera"
                aria-label="Escanear IMEI ou código de barras"
                className="h-11 px-3 sm:px-3.5 rounded-2xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all active:scale-95"
              >
                <Camera className="w-4 h-4 sm:w-5 sm:h-5 text-cyan-300" />
                <span className="hidden sm:inline">IMEI</span>
              </button>

              <button
                type="button"
                onClick={() => setFiltrosMobileAbertos((prev) => !prev)}
                aria-expanded={filtrosMobileAbertos}
                aria-label="Mostrar ou ocultar filtros"
                className={cn(
                  "md:hidden h-11 px-3 rounded-2xl border font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all",
                  filtrosMobileAbertos || filtrosAtivosCount > 0
                    ? "bg-blue-600/20 border-blue-500/50 text-blue-200"
                    : "bg-slate-900/75 border-white/10 text-slate-300 hover:text-white"
                )}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Filtros</span>
                {filtrosAtivosCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {filtrosAtivosCount}
                  </span>
                )}
              </button>
            </div>

            <div className={cn("items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap", filtrosMobileAbertos ? "flex" : "hidden md:flex")}>
              <div className="relative flex items-center flex-1 sm:flex-none">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <select
                  value={ordenacao}
                  onChange={(e) => setOrdenacao(e.target.value as OrdenacaoEstoque)}
                  aria-label="Ordenar estoque"
                  className="w-full sm:w-auto bg-slate-900/75 border border-white/10 rounded-2xl pl-8 pr-3 py-2 text-xs sm:text-sm text-slate-200 focus:border-cyan-500 outline-none cursor-pointer h-10 lg:h-11"
                >
                  <option value="recentes">Mais recentes</option>
                  <option value="modelo_az">Modelo (A–Z)</option>
                  <option value="menor_preco">Menor preço</option>
                  <option value="maior_preco">Maior preço</option>
                  <option value="maior_bateria">Maior bateria</option>
                  <option value="mais_antigos">Mais antigos no estoque</option>
                </select>
              </div>

              {/* Seletor de Modo de Visualização */}
              <div
                className="flex items-center bg-slate-900/75 border border-white/10 rounded-2xl p-1 h-10 lg:h-11 shrink-0"
                role="group"
                aria-label="Modo de visualização"
              >
                {(
                  [
                    { id: "detailed", label: "Lista", icon: LayoutList },
                    { id: "compact", label: "Compacto", icon: Rows3 },
                    { id: "grouped", label: "Agrupado", icon: FolderKanban },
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
                        "px-2.5 h-8 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer",
                        ativo
                          ? "bg-blue-600 text-white shadow-sm"
                          : "text-slate-400 hover:text-white"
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

          {/* Strip horizontal de categorias (expansível no mobile atrás de "Filtros") */}
          <div className={cn("items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-contain pb-0.5", filtrosMobileAbertos ? "flex" : "hidden md:flex")}>
            {(
              [
                { id: "todos", label: "Todos", count: contagens.todos, icon: Sparkles },
                { id: "aparelho", label: "Celulares", count: contagens.aparelhos, icon: Smartphone },
                { id: "perfume", label: "Perfumes", count: contagens.perfumes, icon: SprayCan },
                { id: "acessorio", label: "Acessórios", count: contagens.acessorios, icon: Headphones },
                { id: "outro", label: "Outros", count: contagens.outros, icon: Package },
              ] as const
            ).map((cat) => {
              const Icon = cat.icon;
              const ativo = categoriaFiltro === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoriaFiltro(cat.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer border",
                    ativo
                      ? "bg-blue-600 text-white border-blue-500 shadow-sm"
                      : "bg-slate-900/70 hover:bg-slate-800 text-slate-300 border-white/10"
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{cat.label}</span>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded-md text-[10px] tabular-nums leading-none",
                      ativo ? "bg-white/20 text-white" : "bg-slate-800 text-slate-400"
                    )}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}

            <div className="h-5 w-px bg-white/10 shrink-0 mx-0.5" />

            <button
              type="button"
              onClick={() =>
                setFiltroStatus(filtroStatus === "manutencao" ? "todos" : "manutencao")
              }
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer border",
                filtroStatus === "manutencao"
                  ? "bg-amber-600 text-white border-amber-500 shadow-sm"
                  : contagens.emManutencao > 0
                    ? "bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25"
                    : "bg-slate-900/70 hover:bg-slate-800 text-slate-300 border-white/10"
              )}
              title="Filtrar aparelhos que estão fora da loja com o técnico"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Com Técnico</span>
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded-md text-[10px] tabular-nums leading-none",
                  filtroStatus === "manutencao"
                    ? "bg-white/20 text-white"
                    : "bg-slate-800 text-slate-400"
                )}
              >
                {contagens.emManutencao}
              </span>
            </button>
          </div>

          {/* Strip horizontal de filtros rápidos + contador */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className={cn("items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-contain pb-0.5", filtrosMobileAbertos ? "flex" : "hidden md:flex")}>
              {(
                [
                  { id: "todos", label: "Todos", count: resumoCategoria.totalRegistros },
                  { id: "novos", label: "Novos", count: resumoCategoria.novos },
                  { id: "seminovos", label: "Seminovos", count: resumoCategoria.seminovos },
                  { id: "sem_preco", label: "Sem preço", count: resumoCategoria.semPreco },
                  { id: "bateria_alta", label: "Bateria ≥ 90%", count: resumoCategoria.bateriaAlta },
                  { id: "parados_30d", label: "Parados +30d", count: resumoCategoria.parados30d },
                ] as const
              ).map((pill) => {
                const ativo = filtroRapido === pill.id;
                const alertaSemPreco = pill.id === "sem_preco" && pill.count > 0 && !ativo;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFiltroRapido(pill.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 border shrink-0 whitespace-nowrap cursor-pointer",
                      ativo
                        ? "bg-blue-600 text-white border-blue-500 shadow-sm"
                        : alertaSemPreco
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25"
                          : "bg-slate-900/70 text-slate-300 border-white/10 hover:text-white hover:bg-slate-800"
                    )}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-md text-[10px] tabular-nums leading-none",
                        ativo
                          ? "bg-white/20 text-white"
                          : "bg-slate-800 text-slate-400"
                      )}
                    >
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400 shrink-0">
              <span>
                Mostrando <strong className="text-slate-200">{aparelhosFiltrados.length}</strong>{" "}
                {viewMode === "grouped"
                  ? `itens em ${gruposPorModelo.length} ${
                      gruposPorModelo.length === 1 ? "modelo" : "modelos"
                    }`
                  : `de ${contagens.todos}`}
              </span>
              {temFiltroAplicado && (
                <button
                  type="button"
                  onClick={limparTodosFiltros}
                  className="text-cyan-400 hover:text-cyan-300 font-semibold underline underline-offset-2 cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>

          {/* Popup de Novo Cliente */}
          {showNovoClientePopup && (
            <ModalPortal>
              <div className="modal-overlay modal-overlay-fit">
                <GlassCard className="modal-panel modal-panel-fit modal-panel-md w-full">
                  <div className="modal-header">
                    <h3 className="modal-title">Adicionar Novo Cliente</h3>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowNovoClientePopup(false)}
                    >
                      <X className="h-5 w-5" />
                    </Button>
                  </div>
                  <div className="modal-body">
                    <form onSubmit={handleNovoClienteSubmit} className="space-y-4">
                      <input
                        type="text"
                        placeholder="Nome *"
                        value={novoClienteData.nome}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            nome: e.target.value,
                          }))
                        }
                        required
                        className="input-glass"
                      />
                      <input
                        type="email"
                        placeholder="Email *"
                        value={novoClienteData.email}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            email: e.target.value,
                          }))
                        }
                        required
                        className="input-glass"
                      />
                      <input
                        type="tel"
                        placeholder="Telefone *"
                        value={novoClienteData.telefone}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            telefone: e.target.value,
                          }))
                        }
                        required
                        className="input-glass"
                      />
                      <input
                        type="text"
                        placeholder="CPF (opcional)"
                        value={novoClienteData.cpf}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            cpf: e.target.value,
                          }))
                        }
                        className="input-glass"
                      />
                      <input
                        type="text"
                        placeholder="Endereço (opcional)"
                        value={novoClienteData.endereco}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            endereco: e.target.value,
                          }))
                        }
                        className="input-glass"
                      />
                      <input
                        type="text"
                        placeholder="Cidade (opcional)"
                        value={novoClienteData.cidade}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            cidade: e.target.value,
                          }))
                        }
                        className="input-glass"
                      />
                      <input
                        type="text"
                        placeholder="Estado (opcional)"
                        value={novoClienteData.estado}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            estado: e.target.value,
                          }))
                        }
                        className="input-glass"
                      />
                      <input
                        type="text"
                        placeholder="CEP (opcional)"
                        value={novoClienteData.cep}
                        onChange={(e) =>
                          setNovoClienteData((prev) => ({
                            ...prev,
                            cep: e.target.value,
                          }))
                        }
                        className="input-glass"
                      />

                      <div className="flex gap-2 justify-end pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setShowNovoClientePopup(false)}
                        >
                          Cancelar
                        </Button>
                        <Button type="submit" className="bg-blue-600 hover:bg-blue-700">Adicionar Cliente</Button>
                      </div>
                    </form>
                  </div>
                </GlassCard>
              </div>
            </ModalPortal>
          )}

          {/* Lista de Aparelhos / Produtos */}
          <div className={viewMode === "compact" ? "space-y-1.5" : "space-y-2.5"}>
            {aparelhosFiltrados.length === 0 ? (
              <div className="py-12 px-4 text-center bg-slate-950/60 rounded-2xl border border-dashed border-slate-800 space-y-2">
                <Package className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-300 font-medium">
                  {todosNoEstoque.length === 0
                    ? 'Nenhum item cadastrado no estoque geral. Clique em "Novo Aparelho" para começar.'
                    : "Nenhum produto encontrado com os filtros e busca informados."}
                </p>
                {temFiltroAplicado && (
                  <button
                    type="button"
                    onClick={limparTodosFiltros}
                    className="text-xs text-cyan-500 dark:text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                  >
                    Limpar filtros e ver todo o estoque
                  </button>
                )}
              </div>
            ) : viewMode === "grouped" ? (
              gruposPorModelo.map((grupo) => (
                <AparelhoGrupoCard
                  key={grupo.chave}
                  grupo={grupo}
                  ocultarCustos={ocultarCustos}
                  cofres={cofres}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  onPDF={handleGenerateCertificate}
                  onVender={setAparelhoParaVenda}
                  onManutencao={setAparelhoParaManutencao}
                  onRetornoManutencao={setAparelhoParaRetorno}
                  onServico={setAparelhoParaServico}
                />
              ))
            ) : (
              aparelhosFiltrados
                .filter(Boolean)
                .map((aparelho, idx) => (
                  <AparelhoCard
                    key={aparelho.id || `ap-${idx}`}
                    aparelho={aparelho}
                    density={viewMode}
                    ocultarCustos={ocultarCustos}
                    cofres={cofres}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onPDF={handleGenerateCertificate}
                    onVender={setAparelhoParaVenda}
                    onManutencao={setAparelhoParaManutencao}
                    onRetornoManutencao={setAparelhoParaRetorno}
                    onServico={setAparelhoParaServico}
                  />
                ))
            )}
          </div>

          {loading && !showForm && (
            <p className="text-xs text-slate-400 text-center py-2">
              Carregando estoque...
            </p>
          )}
        </div>
      </GlassCard>

      {/* Modal de Novo/Editar Aparelho */}
      {showForm && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl space-y-4 text-white max-h-[92dvh] overflow-y-auto my-auto flex flex-col">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <Package className="w-5 h-5 text-cyan-400" />
                  {editingId ? "Editar Produto do Estoque" : "Cadastrar Novo Produto"}
                </h3>
                <Button variant="ghost" size="icon" onClick={handleCancel} className="text-slate-400 hover:text-white rounded-full">
                  <X className="h-5 w-5" />
                </Button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* SELETOR DE CATEGORIA DO PRODUTO */}
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">Categoria do Produto *</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData(p => ({ ...p, categoria: 'aparelho' }))}
                      className={cn(
                        "p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        formData.categoria === 'aparelho' 
                          ? "bg-blue-600 text-white border-blue-400 shadow-lg shadow-blue-950/40 scale-[1.02]" 
                          : "bg-slate-950/70 text-slate-400 border-slate-800 hover:text-white"
                      )}
                    >
                      <Smartphone className="w-4 h-4" /> Celular
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData(p => ({ ...p, categoria: 'perfume' }))}
                      className={cn(
                        "p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        formData.categoria === 'perfume' 
                          ? "bg-rose-600 text-white border-rose-400 shadow-lg shadow-rose-950/40 scale-[1.02]" 
                          : "bg-slate-950/70 text-slate-400 border-slate-800 hover:text-white"
                      )}
                    >
                      <SprayCan className="w-4 h-4" /> Perfume
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData(p => ({ ...p, categoria: 'acessorio' }))}
                      className={cn(
                        "p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        formData.categoria === 'acessorio' 
                          ? "bg-purple-600 text-white border-purple-400 shadow-lg shadow-purple-950/40 scale-[1.02]" 
                          : "bg-slate-950/70 text-slate-400 border-slate-800 hover:text-white"
                      )}
                    >
                      <Headphones className="w-4 h-4" /> Acessório
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData(p => ({ ...p, categoria: 'outro' }))}
                      className={cn(
                        "p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        formData.categoria === 'outro' 
                          ? "bg-amber-600 text-white border-amber-400 shadow-lg shadow-amber-950/40 scale-[1.02]" 
                          : "bg-slate-950/70 text-slate-400 border-slate-800 hover:text-white"
                      )}
                    >
                      <Package className="w-4 h-4" /> Outro
                    </button>
                  </div>
                </div>

                {/* FORMULÁRIO ESPECÍFICO: PERFUME */}
                {formData.categoria === 'perfume' && (
                  <div className="space-y-4 animate-in fade-in duration-150">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Marca da Grife / Fabricante *</label>
                        <input
                          type="text"
                          name="marca"
                          placeholder="Ex: Dior, Chanel, Natura, Paco Rabanne"
                          value={formData.marca}
                          onChange={handleInputChange}
                          required
                          className="input-glass w-full"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Nome da Fragrância / Perfume *</label>
                        <input
                          type="text"
                          name="modelo"
                          placeholder="Ex: Sauvage, 212 VIP Black, Invictus"
                          value={formData.modelo}
                          onChange={handleInputChange}
                          required
                          className="input-glass w-full"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-300 uppercase block mb-1">Volume / ML</label>
                        <select
                          name="tamanho_ml"
                          value={formData.tamanho_ml}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        >
                          <option value="100ml">100ml</option>
                          <option value="50ml">50ml</option>
                          <option value="200ml">200ml</option>
                          <option value="30ml">30ml</option>
                          <option value="Decant 10ml">Decant 10ml</option>
                          <option value="Decant 5ml">Decant 5ml</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-300 uppercase block mb-1">Tipo de Perfume</label>
                        <select
                          name="tipo_perfume"
                          value={formData.tipo_perfume}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        >
                          <option value="Eau de Parfum (EDP)">Eau de Parfum (EDP)</option>
                          <option value="Eau de Toilette (EDT)">Eau de Toilette (EDT)</option>
                          <option value="Parfum">Parfum</option>
                          <option value="Tester">Tester</option>
                          <option value="Decant Fracionado">Decant Fracionado</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-emerald-400 uppercase block mb-1">Qtd em Estoque</label>
                        <input
                          type="number"
                          name="quantidade"
                          min="1"
                          value={formData.quantidade}
                          onChange={handleInputChange}
                          className="input-glass w-full font-bold text-emerald-400"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* FORMULÁRIO ESPECÍFICO: ACESSÓRIO */}
                {formData.categoria === 'acessorio' && (
                  <div className="space-y-4 animate-in fade-in duration-150">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Tipo de Acessório *</label>
                        <select
                          name="tipo_acessorio"
                          value={formData.tipo_acessorio}
                          onChange={(e) => {
                            handleInputChange(e);
                            if (!formData.marca) setFormData(p => ({ ...p, marca: 'Acessórios' }));
                          }}
                          className="input-glass w-full font-bold text-purple-400"
                        >
                          <option value="Capinha / Case">Capinha / Case</option>
                          <option value="Película de Vidro / 3D">Película de Vidro / 3D</option>
                          <option value="Cabo USB-C / Lightning">Cabo USB-C / Lightning</option>
                          <option value="Fonte / Carregador 20W">Fonte / Carregador 20W</option>
                          <option value="Fone de Ouvido / AirPods">Fone de Ouvido / AirPods</option>
                          <option value="Smartwatch / Pulseira">Smartwatch / Pulseira</option>
                          <option value="Outro Acessório">Outro Acessório</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Modelo / Compatibilidade *</label>
                        <input
                          type="text"
                          name="modelo"
                          placeholder="Ex: iPhone 13, Tipo-C 20W, Universal"
                          value={formData.modelo}
                          onChange={(e) => {
                            handleInputChange(e);
                            if (!formData.marca) setFormData(p => ({ ...p, marca: 'Acessórios' }));
                          }}
                          required
                          className="input-glass w-full"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Marca / Linha</label>
                        <input
                          type="text"
                          name="marca"
                          placeholder="Ex: Apple, Baseus, Hrebos, Genérico"
                          value={formData.marca}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Cor / Acabamento</label>
                        <input
                          type="text"
                          name="cor"
                          placeholder="Ex: Transparente, Preto, Branco"
                          value={formData.cor}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-purple-400 uppercase block mb-1">Qtd em Estoque</label>
                        <input
                          type="number"
                          name="quantidade"
                          min="1"
                          value={formData.quantidade}
                          onChange={handleInputChange}
                          className="input-glass w-full font-bold text-purple-400"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* FORMULÁRIO ESPECÍFICO: CELULARES OU OUTROS */}
                {(formData.categoria === 'aparelho' || formData.categoria === 'outro') && (
                  <div className="space-y-4 animate-in fade-in duration-150">
                    {/* Linha 1: Marca e Modelo */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Marca *</label>
                        <input
                          type="text"
                          name="marca"
                          placeholder="Ex: Apple, Xiaomi, Samsung"
                          value={formData.marca}
                          onChange={handleInputChange}
                          required
                          className="input-glass w-full"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Modelo *</label>
                        <input
                          type="text"
                          name="modelo"
                          placeholder="Ex: iPhone 11 Pro Max"
                          value={formData.modelo}
                          onChange={handleInputChange}
                          required
                          className="input-glass w-full"
                        />
                      </div>
                    </div>

                    {/* Linha 2: IMEI e Série */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">IMEI (opcional)</label>
                        <input
                          type="text"
                          name="imei"
                          placeholder="15 dígitos máx"
                          value={formData.imei}
                          onChange={handleIMEIChange}
                          maxLength={15}
                          inputMode="numeric"
                          className="input-glass w-full"
                        />
                        <p className="text-[10px] text-slate-400 mt-1">
                          {formData.imei.length}/15 dígitos
                        </p>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-300 block mb-1">Número de Série (opcional)</label>
                        <input
                          type="text"
                          name="numeroSerie"
                          placeholder="Ex: F17C..."
                          value={formData.numeroSerie}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        />
                      </div>
                    </div>

                    {/* Linha 3: Condição e Saúde Bateria */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-300 uppercase block mb-1">Condição</label>
                        <select
                          name="condicao"
                          value={formData.condicao}
                          onChange={handleInputChange}
                          className="input-glass w-full"
                        >
                          <option value="novo">🆕 Novo</option>
                          <option value="seminovo">⭐ Seminovo</option>
                          <option value="usado">♻️ Usado</option>
                          <option value="danificado">⚠️ Danificado</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-emerald-400 uppercase block mb-1">Bateria (%)</label>
                        <input
                          type="text"
                          name="saudeBateria"
                          placeholder="Ex: 85% ou 100"
                          value={formData.saudeBateria}
                          onChange={handleInputChange}
                          className="input-glass w-full font-bold text-emerald-400 placeholder:font-normal placeholder:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* VALORES: CUSTO, ATACADO E VENDA VAREJO (COMUM A TODOS) */}
                <div className={`grid grid-cols-1 ${canViewFinancials(usuario) ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 pt-1 border-t border-white/5`}>
                  {canViewFinancials(usuario) && (
                    <div>
                      <label className="text-[10px] font-bold text-blue-400 uppercase block mb-1">Custo (R$)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        name="custo"
                        placeholder="R$ 0,00"
                        value={formatarPreco(formData.custo)}
                        onChange={handleCustoChange}
                        className="input-glass w-full"
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        {formData.custo ? "Atacado = custo + R$ 200 · Venda = atacado + R$ 350" : "Sem custo, o sistema usa o preço de atacado como custo."}
                      </p>
                    </div>
                  )}
                  <div>
                    <label className="text-[10px] font-bold text-amber-400 uppercase block mb-1">Preço Atacado (R$)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="precoAtacado"
                      placeholder="R$ 0,00"
                      value={formatarPreco(formData.precoAtacado)}
                      onChange={handlePrecoAtacadoChange}
                      className="input-glass w-full font-bold text-amber-400"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-green-400 uppercase block mb-1">Venda Varejo (R$)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="preco"
                      placeholder="R$ 0,00"
                      value={formatarPreco(formData.preco)}
                      onChange={handlePrecoChange}
                      className="input-glass w-full font-bold text-green-400"
                    />
                  </div>
                </div>

                {/* Cliente */}
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Cliente Proprietário (Manutenção/Venda)</label>
                  <div className="flex gap-2">
                    <select
                      name="cliente"
                      value={formData.clienteId || ""}
                      onChange={(e) => {
                        const clienteSelecionado = clientes.find((c) => c.id === e.target.value);
                        setFormData((prev) => ({
                          ...prev,
                          clienteId: e.target.value,
                          cliente: clienteSelecionado?.nome || "",
                        }));
                      }}
                      className="input-glass flex-1"
                    >
                      <option value="">Selecione um cliente (opcional)</option>
                      {clientes.map((cliente) => (
                        <option key={cliente.id} value={cliente.id}>
                          {cliente.nome} ({cliente.telefone})
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setShowNovoClientePopup(true)}
                      className="rounded-xl border-white/20"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                  <button
                    type="button"
                    onClick={() => setShowOptionalFields((prev) => !prev)}
                    className="w-full flex items-center justify-between text-xs font-semibold text-slate-300"
                  >
                    <span>Campos Opcionais (Cor, Capacidade, Descrição, Acessórios)</span>
                    {showOptionalFields ? <ChevronUp className="h-4 w-4 text-blue-400" /> : <ChevronDown className="h-4 w-4 text-blue-400" />}
                  </button>

                  {showOptionalFields && (
                    <div className="mt-3 space-y-3 pt-3 border-t border-white/10">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 block mb-1">Cor</label>
                          <input
                            type="text"
                            name="cor"
                            placeholder="Ex: Preto, Azul, Branco"
                            value={formData.cor}
                            onChange={handleInputChange}
                            className="input-glass w-full"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 block mb-1">Capacidade</label>
                          <select
                            name="capacidade"
                            value={formData.capacidade}
                            onChange={handleInputChange}
                            className="input-glass w-full"
                          >
                            {romOptions.map((rom) => (
                              <option key={rom} value={rom}>
                                💾 {rom}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-400 block mb-1">Descrição</label>
                        <textarea
                          name="descricao"
                          placeholder="Descrição do aparelho..."
                          value={formData.descricao}
                          onChange={handleInputChange}
                          rows={2}
                          className="input-glass w-full"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-400 block mb-1">Acessórios Inclusos</label>
                        <textarea
                          name="acessorios"
                          placeholder="Ex: Capinha, Película, Carregador..."
                          value={formData.acessorios}
                          onChange={handleInputChange}
                          rows={2}
                          className="input-glass w-full"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-400 block mb-1">Observações Internas</label>
                        <textarea
                          name="observacoes"
                          placeholder="Observações de garantia ou detalhes..."
                          value={formData.observacoes}
                          onChange={handleInputChange}
                          rows={2}
                          className="input-glass w-full"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex gap-3 justify-end pt-4 border-t border-white/10">
                  <Button type="button" variant="outline" onClick={handleCancel} className="rounded-xl">
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={loading} className="bg-blue-600 hover:bg-blue-700 font-bold rounded-xl shadow-lg shadow-blue-500/20">
                    {loading ? "Processando..." : editingId ? "Atualizar Aparelho" : "Salvar Aparelho"}
                  </Button>
                </div>

                {erroFormulario && (
                  <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3 font-medium">
                    {erroFormulario}
                  </p>
                )}
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal Lista de Fornecedor */}
      {showSupplierModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl space-y-4 text-white max-h-[92dvh] overflow-y-auto my-auto flex flex-col">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-white">Importar Lista de Fornecedor</h3>
                  <p className="text-xs text-slate-400">Cole a lista abaixo. O sistema adicionará R$ 300,00 de margem automaticamente.</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setShowSupplierModal(false)} className="text-slate-400 hover:text-white rounded-full">
                  <X className="h-5 w-5" />
                </Button>
              </div>
              <div className="space-y-4">
                <textarea
                  className="input-glass w-full h-80 font-mono text-xs p-3 bg-slate-950 border border-slate-800 rounded-xl"
                  placeholder="Cole a lista aqui..."
                  value={supplierListText}
                  onChange={(e) => setSupplierListText(e.target.value)}
                />
                <div className="flex gap-2 justify-end pt-2 border-t border-white/10">
                  <Button variant="outline" onClick={() => setShowSupplierModal(false)}>Cancelar</Button>
                  <Button onClick={processarListaFornecedor} className="bg-blue-600 hover:bg-blue-700" disabled={!supplierListText.trim()}>Processar e Cadastrar</Button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Confirmação — lista do MercadoPhone (importar ou remontar) */}
      {planoMercadoPhone &&
        (() => {
          const { modo, plano, reentrada } = planoMercadoPhone;
          const ehRemontar = modo === 'remontar';
          const baixas = ehRemontar ? plano.baixar.length : 0;
          const bloqueada = ehRemontar && plano.trava.bloqueada;
          const reativados = plano.atualizar.filter((u) => u.reativa).length;
          const muitosNovos = plano.ativosAtuais > 0 && plano.criar.length > plano.atualizar.length;

          const resumo: LinhaResumo[] = [
            { rotulo: 'Itens na lista colada', valor: plano.itensImportados },
            {
              rotulo: 'Encontrados no estoque',
              valor: reativados ? `${plano.atualizar.length} (${reativados} voltam ao estoque)` : plano.atualizar.length,
              tom: 'positivo',
            },
            { rotulo: 'Novos a cadastrar', valor: plano.criar.length, tom: muitosNovos ? 'aviso' : 'neutro' },
          ];
          if (ehRemontar) {
            resumo.push({ rotulo: 'Sairiam do estoque', valor: bloqueada ? `${baixas} (bloqueado)` : baixas, tom: 'perigo' });
          }
          if (plano.conflitosVendidos.length) {
            resumo.push({
              rotulo: 'Já constam como vendidos',
              valor: `${plano.conflitosVendidos.length} (${reentrada.length} voltam com entrada nova)`,
              tom: 'aviso',
            });
          }
          if (ehRemontar && plano.preservadosManutencao.length) {
            resumo.push({ rotulo: 'Em manutenção (mantidos)', valor: plano.preservadosManutencao.length });
          }

          const acoes: AcaoConfirmacao[] = [
            {
              rotulo: 'Cancelar',
              variante: 'secundaria',
              onClick: () => setPlanoMercadoPhone(null),
              desabilitada: executandoAcaoEstoque !== null,
            },
          ];
          if (ehRemontar && baixas > 0) {
            acoes.push(
              {
                rotulo: 'Aplicar sem dar baixa',
                variante: bloqueada ? 'primaria' : 'secundaria',
                onClick: () => executarPlanoMercadoPhone(false),
                carregando: executandoAcaoEstoque === 'mercadophone_sem_baixa',
              },
              {
                rotulo: `Confirmar e baixar ${baixas}`,
                variante: 'perigo',
                onClick: () => executarPlanoMercadoPhone(true),
                desabilitada: bloqueada,
                exigeDigitacao: true,
                carregando: executandoAcaoEstoque === 'mercadophone_com_baixa',
              }
            );
          } else {
            acoes.push({
              rotulo: 'Aplicar',
              variante: 'primaria',
              onClick: () => executarPlanoMercadoPhone(false),
              carregando: executandoAcaoEstoque === 'mercadophone_sem_baixa',
            });
          }

          return (
            <ConfirmarAcaoEstoqueModal
              aberto
              tom={baixas > 0 ? 'perigo' : 'aviso'}
              titulo={ehRemontar ? 'Remontar estoque pela Lista Simples' : 'Importar Lista Simples'}
              descricao={
                ehRemontar && baixas > 0 && !bloqueada ? (
                  <>
                    <strong className="text-rose-300">{baixas} aparelho(s) serão BAIXADOS e sairão do estoque.</strong>{' '}
                    {plano.atualizar.length} foram encontrados na lista. Confirma?
                  </>
                ) : (
                  'Confira os números antes de aplicar. Nada foi gravado ainda.'
                )
              }
              resumo={resumo}
              quantidadeConfirmacao={ehRemontar && baixas > 0 && !bloqueada ? baixas : undefined}
              rotuloQuantidade="aparelhos que sairão do estoque"
              bloqueio={
                bloqueada
                  ? `${plano.trava.motivo} Nenhum aparelho será baixado. Aplique só os encontrados e dê baixa manualmente no que de fato saiu.`
                  : null
              }
              detalhes={
                <>
                  {plano.conflitosVendidos.length > 0 && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs">
                      <p className="text-amber-200">
                        Estes aparelhos constam como <strong>vendidos</strong>. Os marcados voltam ao estoque como
                        entrada nova e a venda antiga continua no histórico. Se foi devolução, desmarque e use
                        &quot;Desfazer venda&quot; em Vendas.
                      </p>
                      <ul className="space-y-1.5">
                        {plano.conflitosVendidos.map(({ item, aparelho }) => {
                          const pode = conflitoPodeReentrar(aparelho);
                          const marcado = reentrada.includes(aparelho.id);
                          const dataSaida = aparelho.data_saida
                            ? new Date(String(aparelho.data_saida)).toLocaleDateString('pt-BR')
                            : null;
                          const cliente = typeof aparelho.cliente === 'string' && aparelho.cliente.trim() ? aparelho.cliente.trim() : null;
                          return (
                            <li key={aparelho.id}>
                              <label className={cn('flex items-start gap-2', pode ? 'cursor-pointer' : 'opacity-60')}>
                                <input
                                  type="checkbox"
                                  className="mt-0.5"
                                  checked={marcado}
                                  disabled={!pode || executandoAcaoEstoque !== null}
                                  onChange={() =>
                                    setPlanoMercadoPhone((atual) =>
                                      atual
                                        ? {
                                            ...atual,
                                            reentrada: marcado
                                              ? atual.reentrada.filter((id) => id !== aparelho.id)
                                              : [...atual.reentrada, aparelho.id],
                                          }
                                        : atual
                                    )
                                  }
                                />
                                <span className="min-w-0">
                                  <span className="text-slate-100 font-semibold">
                                    {item.modelo} {item.capacidade}
                                  </span>
                                  <span className="font-mono text-slate-500"> · {getAparelhoCodigo(aparelho)}</span>
                                  <span className="block text-slate-400">
                                    {pode
                                      ? `Vendido${dataSaida ? ` em ${dataSaida}` : ''}${cliente ? ` para ${cliente}` : ''}`
                                      : 'Precisa de conferência manual (registro antigo ou celular de cliente)'}
                                  </span>
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                  {muitosNovos && (
                    <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5">
                      A maioria dos itens não foi encontrada no estoque e será cadastrada como nova. Confira se não são
                      aparelhos que já existem com outro código.
                    </p>
                  )}
                  {ehRemontar && baixas > 0 && (
                    <details className="rounded-xl border border-white/10 bg-slate-950/60 text-xs">
                      <summary className="cursor-pointer px-3 py-2 text-slate-300">
                        Ver os {baixas} aparelho(s) que sairiam
                      </summary>
                      <ul className="max-h-44 overflow-y-auto divide-y divide-white/5 px-3 pb-2">
                        {plano.baixar.slice(0, 300).map((a) => (
                          <li key={a.id} className="py-1.5 flex justify-between gap-3">
                            <span className="text-slate-200 truncate">
                              {(a as any).marca} {a.modelo} {(a as any).capacidade}
                            </span>
                            <span className="font-mono text-slate-500 shrink-0">{getAparelhoCodigo(a)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              }
              acoes={acoes}
              onFechar={() => {
                if (executandoAcaoEstoque === null) setPlanoMercadoPhone(null);
              }}
            />
          );
        })()}

      <EdicaoMassaModal
        aberto={showEdicaoMassa}
        aparelhos={aparelhos as any[]}
        atualizarAparelho={(id, dados) => atualizarAparelho(id, dados as any)}
        onFechar={() => setShowEdicaoMassa(false)}
        onConcluido={() => fetchAparelhos()}
      />

      {/* Depois de aplicar a lista: gerar as etiquetas de quem entrou */}
      {etiquetasPendentesLista && (
        <ConfirmarAcaoEstoqueModal
          aberto
          tom="aviso"
          titulo="Gerar as etiquetas agora?"
          descricao={`${etiquetasPendentesLista.ids.length} aparelho(s) desta lista ainda não têm etiqueta. Gere agora para não precisar procurar depois.`}
          resumo={[
            { rotulo: 'Novos cadastrados', valor: etiquetasPendentesLista.novos, tom: 'positivo' },
            { rotulo: 'Já estavam no estoque, sem etiqueta', valor: etiquetasPendentesLista.existentes },
          ]}
          acoes={[
            {
              rotulo: 'Agora não',
              variante: 'secundaria',
              onClick: () => setEtiquetasPendentesLista(null),
            },
            {
              rotulo: `Gerar ${etiquetasPendentesLista.ids.length} etiqueta(s)`,
              variante: 'primaria',
              onClick: () => {
                const ids = etiquetasPendentesLista.ids;
                setEtiquetasPendentesLista(null);
                if (onGerarEtiquetas) onGerarEtiquetas(ids);
                else toast.info('Abra a aba Etiquetas e use "Marcar só os sem etiqueta".');
              },
            },
          ]}
          onFechar={() => setEtiquetasPendentesLista(null)}
        />
      )}

      {/* Confirmação — reativar desativados */}
      {confirmacaoRestauracao && (
        <ConfirmarAcaoEstoqueModal
          aberto
          tom="aviso"
          titulo="Reativar aparelhos desativados"
          descricao={
            confirmacaoRestauracao.restaurar.length > 0
              ? `${confirmacaoRestauracao.restaurar.length} aparelho(s) voltarão ao estoque como disponíveis. A condição física de cada um é mantida.`
              : 'Nenhum aparelho desativado pode ser reativado com segurança.'
          }
          resumo={[
            { rotulo: 'Voltarão ao estoque', valor: confirmacaoRestauracao.restaurar.length, tom: 'positivo' },
            { rotulo: 'Vendidos (nunca reativados)', valor: confirmacaoRestauracao.ignoradosVendidos.length },
            {
              rotulo: 'Estado ambíguo (conferir na loja)',
              valor: confirmacaoRestauracao.ignoradosAmbiguos.length,
              tom: confirmacaoRestauracao.ignoradosAmbiguos.length ? 'aviso' : 'neutro',
            },
            { rotulo: 'Em manutenção', valor: confirmacaoRestauracao.ignoradosManutencao.length },
          ]}
          quantidadeConfirmacao={confirmacaoRestauracao.restaurar.length || undefined}
          rotuloQuantidade="aparelhos que voltarão ao estoque"
          detalhes={
            confirmacaoRestauracao.ignoradosAmbiguos.length > 0 ? (
              <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5">
                Os de estado ambíguo foram tirados do estoque por remontagens com defeito, e não dá para saber se saíram
                por engano ou foram vendidos. Eles ficam de fora: confira fisicamente e reative um a um.
              </p>
            ) : null
          }
          acoes={[
            {
              rotulo: 'Cancelar',
              variante: 'secundaria',
              onClick: () => setConfirmacaoRestauracao(null),
              desabilitada: executandoAcaoEstoque !== null,
            },
            {
              rotulo: `Reativar ${confirmacaoRestauracao.restaurar.length}`,
              variante: 'primaria',
              onClick: executarRestauracaoConfirmada,
              exigeDigitacao: true,
              desabilitada: confirmacaoRestauracao.restaurar.length === 0,
              carregando: executandoAcaoEstoque === 'restaurar',
            },
          ]}
          onFechar={() => {
            if (executandoAcaoEstoque === null) setConfirmacaoRestauracao(null);
          }}
        />
      )}

      {/* Confirmação — baixar todo o estoque */}
      {confirmacaoBaixaTotal && (
        <ConfirmarAcaoEstoqueModal
          aberto
          tom="perigo"
          titulo="Baixar todo o estoque"
          descricao={
            <>
              Os <strong className="text-rose-300">{confirmacaoBaixaTotal.ids.length} aparelho(s)</strong> em estoque
              sairão da tela como <strong>baixados</strong>. Nada é apagado: cada um fica registrado com data, motivo e
              lote na auditoria, e um backup é salvo antes.
            </>
          }
          resumo={[{ rotulo: 'Aparelhos que sairão', valor: confirmacaoBaixaTotal.ids.length, tom: 'perigo' }]}
          quantidadeConfirmacao={confirmacaoBaixaTotal.ids.length}
          rotuloQuantidade="aparelhos que sairão do estoque"
          acoes={[
            {
              rotulo: 'Cancelar',
              variante: 'secundaria',
              onClick: () => setConfirmacaoBaixaTotal(null),
              desabilitada: executandoAcaoEstoque !== null,
            },
            {
              rotulo: `Baixar ${confirmacaoBaixaTotal.ids.length} aparelhos`,
              variante: 'perigo',
              exigeDigitacao: true,
              onClick: executarBaixaTotalConfirmada,
              carregando: executandoAcaoEstoque === 'baixa_total',
            },
          ]}
          onFechar={() => {
            if (executandoAcaoEstoque === null) setConfirmacaoBaixaTotal(null);
          }}
        />
      )}

      {/* Confirmação — cadastro em massa pela lista de fornecedor */}
      {confirmacaoFornecedor && (
        <ConfirmarAcaoEstoqueModal
          aberto
          tom="aviso"
          titulo="Cadastrar lista de fornecedor"
          descricao={`${confirmacaoFornecedor.aparelhos.length} modelo(s) únicos por cor serão cadastrados com margem de R$ 300,00 sobre o custo. Nada foi gravado ainda.`}
          resumo={[{ rotulo: 'Aparelhos a cadastrar', valor: confirmacaoFornecedor.aparelhos.length, tom: 'positivo' }]}
          quantidadeConfirmacao={confirmacaoFornecedor.aparelhos.length}
          rotuloQuantidade="aparelhos a cadastrar"
          acoes={[
            {
              rotulo: 'Cancelar',
              variante: 'secundaria',
              onClick: () => setConfirmacaoFornecedor(null),
              desabilitada: executandoAcaoEstoque !== null,
            },
            {
              rotulo: `Cadastrar ${confirmacaoFornecedor.aparelhos.length}`,
              variante: 'primaria',
              exigeDigitacao: true,
              onClick: executarCadastroFornecedorConfirmado,
              carregando: executandoAcaoEstoque === 'fornecedor',
            },
          ]}
          onFechar={() => {
            if (executandoAcaoEstoque === null) setConfirmacaoFornecedor(null);
          }}
        />
      )}

      <DesfazerLoteModal
        aberto={showDesfazerLote}
        lojaId={usuario?.lojaId || null}
        onFechar={() => setShowDesfazerLote(false)}
        onEstoqueAtualizado={() => fetchAparelhos()}
      />

      {/* Modal Importar MercadoPhone */}
      {showMercadoPhoneModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full p-4 sm:p-6 shadow-2xl space-y-4 text-white max-h-[92dvh] overflow-y-auto my-auto flex flex-col">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold text-emerald-400 flex items-center gap-2">
                  <Smartphone className="h-5 w-5" /> Importar Aparelhos (Lista Simples)
                </h3>
                <Button variant="ghost" size="icon" onClick={() => setShowMercadoPhoneModal(false)} className="text-slate-400 hover:text-white rounded-full">
                  <X className="h-5 w-5" />
                </Button>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                      Cole as linhas da lista abaixo:
                    </label>
                    <textarea
                      className="w-full h-64 font-mono text-xs p-3 leading-relaxed bg-slate-950 border border-emerald-500/30 rounded-xl text-white resize-none outline-none focus:border-emerald-500"
                      placeholder="Cole aqui as linhas como:&#10;🔵 17 Pro Max 256gb Azul Lacrado - 2605&#10;🏜️ 16 Pro Max 256gb Desert 97% - 5177 | ID: 9410244&#10;🌸 15 128GB Rosa 90% MSG TELA - 8193 | ID: 9563370..."
                      value={mercadoPhoneText}
                      onChange={(e) => setMercadoPhoneText(e.target.value)}
                    />
                  </div>

                  <div className="space-y-4 bg-emerald-950/20 p-4 rounded-2xl border border-emerald-500/20">
                    <h4 className="font-bold text-sm text-emerald-300">Configuração de Valores</h4>

                    <div>
                      <label className="text-xs font-medium block mb-1 text-slate-300">Margem / Preço Inicial Padrão (R$)</label>
                      <input
                        type="number"
                        value={mercadoPhoneMargem}
                        onChange={(e) => setMercadoPhoneMargem(e.target.value)}
                        placeholder="300"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm font-bold text-white outline-none focus:border-emerald-500"
                      />
                      <p className="text-[11px] text-muted-foreground mt-1">
                        Adicionada ao valor do custo de cada aparelho ou usada como valor padrão.
                      </p>
                    </div>

                    <div className="p-3 bg-slate-950/80 rounded-xl border border-emerald-500/20">
                      <p className="text-xs font-medium text-emerald-200">
                        📊 Aparelhos Detectados: <span className="font-bold text-base">{parseMercadoPhoneList(mercadoPhoneText, parseFloat(mercadoPhoneMargem) || 0).length}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Pré-visualização da Lista Interpretada */}
                {mercadoPhoneText.trim() && (
                  <div className="mt-4 border border-white/10 rounded-2xl overflow-hidden bg-slate-950">
                    <div className="p-3 bg-white/5 border-b border-white/10 font-bold text-xs flex justify-between items-center">
                      <span>Pré-visualização dos Aparelhos Interpretados</span>
                      <Badge variant="outline" className="text-emerald-400 border-emerald-500/40">
                        {parseMercadoPhoneList(mercadoPhoneText, parseFloat(mercadoPhoneMargem) || 0).length} itens
                      </Badge>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs font-mono">
                      {parseMercadoPhoneList(mercadoPhoneText, parseFloat(mercadoPhoneMargem) || 0).map((item, idx) => (
                        <div key={idx} className="p-2.5 flex items-center justify-between hover:bg-white/5 gap-3">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-emerald-400">ID: {item.idEtiqueta}</span>
                            <span className="ml-2 font-semibold text-white">{item.modelo}</span>
                            <span className="ml-2 text-slate-400">{item.capacidade}</span>
                            <span className="ml-2 text-blue-400">{item.cor}</span>
                            {item.bateria && <span className="ml-2 text-amber-400 font-bold">[{item.bateria}]</span>}
                            {item.observacoes && <span className="ml-2 text-purple-400 font-semibold">(Obs: {item.observacoes})</span>}
                            {item.sufixoSerial && <span className="ml-2 text-gray-400">({item.sufixoSerial})</span>}
                          </div>
                          <Badge variant={item.condicao === 'novo' ? 'default' : 'secondary'} className="text-[10px]">
                            {item.condicao === 'novo' ? 'Lacrado' : 'Seminovo'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 justify-end pt-4 border-t border-white/10">
                  <Button variant="outline" onClick={() => setShowMercadoPhoneModal(false)}>Cancelar</Button>
                  <Button
                    onClick={handleRemontarEstoqueMercadoPhone}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 gap-1.5 shadow-lg shadow-blue-500/20"
                    disabled={!mercadoPhoneText.trim() || importingMercadoPhone}
                  >
                    <RotateCcw className="w-4 h-4" />
                    {importingMercadoPhone ? 'Analisando...' : 'Remontar estoque por esta lista'}
                  </Button>
                  <Button
                    onClick={handleProcessMercadoPhoneList}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-6 shadow-lg shadow-emerald-500/20"
                    disabled={!mercadoPhoneText.trim() || importingMercadoPhone}
                  >
                    {importingMercadoPhone ? 'Analisando...' : 'Importar e cadastrar'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal de Saídas / Histórico */}
      <HistoricoSaidasModal
        isOpen={showSaidas}
        onClose={() => setShowSaidas(false)}
        saidas={saidas}
        podeVerFinanceiro={canViewFinancials(usuario)}
        modalSecundarioAberto={Boolean(saidaParaDevolver || saidaParaEditar)}
        onDevolverSaida={(item) => {
          setCancelarVendaAoDevolver(false);
          setSaidaParaDevolver(item);
        }}
        onEditarSaida={(item) => {
          setSaidaParaEditar({
            aparelhoId: item.id,
            data: item.dataSaida || item.dataEntrada || new Date().toISOString(),
            comprador: item.comprador || '',
            modelo: item.modelo,
            marca: item.marca,
            cor: item.cor,
            capacidade: item.capacidade,
            imei: item.imei,
            codigo: item.codigo,
            valorVenda: item.valorSaida ?? (item.aparelho.preco || (item.aparelho as any).preco_atacado || 0),
            custo: item.custo || 0,
            observacoes: item.aparelho.observacoes || '',
          });
        }}
      />

      {/* MODAL — DEVOLVER AO ESTOQUE (a partir do Histórico de Saídas) */}
      {saidaParaDevolver && (
        <ModalPortal>
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-4 text-white">
              <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
                <Undo2 className="h-5 w-5 text-emerald-400" />
                <h3 className="text-base font-bold">Devolver ao estoque</h3>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-1">
                <p className="text-sm font-bold">
                  {saidaParaDevolver.tituloModelo}
                  {saidaParaDevolver.capacidade ? ` ${saidaParaDevolver.capacidade}` : ''}
                </p>
                <p className="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
                  <span className="font-mono">IMEI: {saidaParaDevolver.imei || 'N/A'}</span>
                  {saidaParaDevolver.cor && <span>• {saidaParaDevolver.cor}</span>}
                  {saidaParaDevolver.bateriaTexto && (
                    <span className="text-cyan-400 font-bold">• Bateria {saidaParaDevolver.bateriaTexto}</span>
                  )}
                </p>
                {saidaParaDevolver.comprador && (
                  <p className="text-xs text-slate-400">
                    Havia saído para: <strong className="text-slate-200">{saidaParaDevolver.comprador}</strong>
                  </p>
                )}
              </div>

              <div className="text-xs text-slate-300 space-y-2">
                <p className="flex items-start gap-1.5">
                  <PackageCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>O aparelho voltará a aparecer no estoque como <strong>disponível</strong>.</span>
                </p>

                {saidaParaDevolver.tipoSaida !== 'outro' && (
                  <div className="space-y-2 pt-1 border-t border-white/10">
                    <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-200">
                      <p className="flex items-center gap-1.5 font-semibold text-blue-300">
                        <Sparkles className="w-4 h-4 text-blue-400 shrink-0" /> Histórico de Vendas Preservado
                      </p>
                      <p className="text-[11px] text-slate-300 mt-1">
                        A venda anterior permanecerá intacta no histórico para auditoria e controle de faturamento (ideal para quando o aparelho volta de upgrade, troca ou retorno físico).
                      </p>
                    </div>

                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-amber-500/30 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={cancelarVendaAoDevolver}
                        onChange={(e) => setCancelarVendaAoDevolver(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                      />
                      <span className="text-xs text-slate-300">
                        Cancelar venda original e estornar do faturamento (somente se a venda foi cancelada pelo cliente)
                      </span>
                    </label>

                    {cancelarVendaAoDevolver && (
                      <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">
                        ⚠️ Atenção: A venda correspondente será marcada como cancelada no histórico e o valor sairá do faturamento.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex gap-2 justify-end pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSaidaParaDevolver(null)}
                  disabled={devolvendoSaida}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={confirmarDevolucaoAoEstoque}
                  disabled={devolvendoSaida}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  {devolvendoSaida ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Devolvendo...
                    </>
                  ) : (
                    <>
                      <Undo2 className="mr-2 h-4 w-4" /> Devolver ao estoque
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* MODAL DE CONFERÊNCIA DE ESTOQUE */}
      <ModalPortal>
        <ConferenciaEstoqueModal
          isOpen={showConferenciaModal}
          onClose={() => setShowConferenciaModal(false)}
          aparelhosEstoque={aparelhos.filter((a: any) => estaNoEstoque(a as any)) as any}
          lojaId={usuario?.lojaId || (usuario as any)?.loja_id || null}
          onEstoqueAtualizado={fetchAparelhos}
        />
      </ModalPortal>

      {/* COFRES: transferência entre cofres e conferência de um cofre só */}
      <ModalPortal>
        <CofresModal
          aberto={showCofres && !conferenciaCofre}
          aparelhos={aparelhos}
          onFechar={() => {
            setShowCofres(false);
            setCofresVersao((v) => v + 1);
          }}
          onAtualizado={fetchAparelhos}
          onConferir={(cofre, unidades, outras) => setConferenciaCofre({ ...cofre, unidades, outras })}
        />
        {conferenciaCofre && (
          <ConferenciaEstoqueModal
            key={conferenciaCofre.id}
            isOpen
            onClose={() => setConferenciaCofre(null)}
            aparelhosEstoque={conferenciaCofre.unidades}
            lojaId={usuario?.lojaId || (usuario as any)?.loja_id || null}
            onEstoqueAtualizado={fetchAparelhos}
            escopo={{ id: conferenciaCofre.id, nome: conferenciaCofre.nome }}
            foraDoEscopo={conferenciaCofre.outras}
          />
        )}
      </ModalPortal>

      {/* MODAL DE EDIÇÃO DE ATACADO EM LOTE */}
      <ModalPortal>
        <EditarValoresAtacadoModal
          isOpen={showAtacadoModal}
          onClose={() => setShowAtacadoModal(false)}
          aparelhos={aparelhos as any}
          onEstoqueAtualizado={fetchAparelhos}
        />
      </ModalPortal>

      {/* MODAL DE RESTAURAÇÃO DE PONTO DE BACKUP */}
      <ModalPortal>
        <BackupEstoqueModal
          isOpen={showBackupModal}
          onClose={() => setShowBackupModal(false)}
          aparelhosAtuais={aparelhos as any}
          lojaId={usuario?.lojaId || (usuario as any)?.loja_id || null}
          onEstoqueAtualizado={fetchAparelhos}
        />
      </ModalPortal>

      {/* MODAL DE REGISTRAR VENDA / BAIXA COM COMPRADOR */}
      <ModalPortal>
        <MarcarVendidoModal
          isOpen={!!aparelhoParaVenda}
          onClose={() => setAparelhoParaVenda(null)}
          aparelho={aparelhoParaVenda}
          lojaId={usuario?.lojaId || (usuario as any)?.loja_id || null}
          tipoInicial="varejo"
          onSuccess={fetchAparelhos}
        />
      </ModalPortal>

      {/* MODAL DE EDIÇÃO RETROATIVA DE CUSTOS E REGISTROS */}
      <ModalPortal>
        <EditarVendaRegistroModal
          isOpen={!!saidaParaEditar}
          onClose={() => setSaidaParaEditar(null)}
          venda={saidaParaEditar}
          lojaId={usuario?.lojaId || (usuario as any)?.loja_id || null}
          onSuccess={fetchAparelhos}
        />
      </ModalPortal>

      {/* MODAL DE ENVIAR PARA MANUTENÇÃO */}
      <EnviarManutencaoModal
        isOpen={Boolean(aparelhoParaManutencao)}
        onClose={() => setAparelhoParaManutencao(null)}
        aparelho={aparelhoParaManutencao}
        onSuccess={fetchAparelhos}
      />

      {/* MODAL DE RETORNAR DE MANUTENÇÃO */}
      <RetornarManutencaoModal
        isOpen={Boolean(aparelhoParaRetorno)}
        onClose={() => setAparelhoParaRetorno(null)}
        aparelho={aparelhoParaRetorno}
        onSuccess={fetchAparelhos}
      />

      {/* MODAL DE SERVIÇO FEITO NO APARELHO (soma no custo) */}
      <AdicionarServicoModal
        isOpen={Boolean(aparelhoParaServico)}
        onClose={() => setAparelhoParaServico(null)}
        aparelho={aparelhoParaServico}
        onSuccess={fetchAparelhos}
      />

      {/* MODAL DE EXPORTAÇÃO PARA MERCADO PHONE (.XLSX) */}
      <ExportarMercadoPhoneModal
        isOpen={showExportarMPModal}
        onClose={() => setShowExportarMPModal(false)}
        aparelhos={aparelhosAtivos}
      />
    </div>
  );
}
