'use client';

import { useState, useEffect } from 'react';
import { ehAparelhoDeCliente, estaNoEstoque, patchAparelhoDeCliente } from '@/lib/estoque/ciclo';
import { DragDropContext, Droppable, Draggable, DropResult, DroppableProps } from 'react-beautiful-dnd';
import { useOrdensServico } from '@/hooks/useOrdensServico';
import { useClientes } from '@/hooks/useClientes';
import { useAparelhos } from '@/hooks/useAparelhos';
import { usePecas } from '@/hooks/usePecas';
import { useTecnicos } from '@/hooks/useTecnicos';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import { Button } from '@/components/ui/button';
import { GlassCard } from '@/components/GlassCard';
import { ModalPortal } from '@/components/ModalPortal';
import { Badge } from '@/components/ui/badge';
import { AlertCircle, Trash2, Edit2, Plus, Search, X, GripVertical, Camera, MessageCircle, Printer, FileText, FileCheck } from 'lucide-react';
import type { OrdemServico, PecaUtilizada } from '@/lib/db/types';
import { toast } from 'sonner';

const STATUS_MAP: Record<string, { label: string; emoji: string; color: string }> = {
  aguardando_pecas: { label: 'Aguardando Peças', emoji: '📦', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  em_andamento: { label: 'Em Andamento', emoji: '⚙️', color: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  concluido: { label: 'Concluído', emoji: '✅', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  aguardando_retirada: { label: 'Aguardando Retirada', emoji: '📍', color: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  entregue: { label: 'Entregue', emoji: '🎉', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
};

const PRIORIDADE_MAP: Record<string, { label: string; color: string }> = {
  normal: { label: 'Normal', color: 'bg-slate-800/80 text-slate-300 border border-white/10' },
  urgente: { label: 'Urgente', color: 'bg-rose-500/15 text-rose-300 border border-rose-500/30' },
  express: { label: 'Express', color: 'bg-amber-500/15 text-amber-300 border border-amber-500/30' }
};

interface FormData {
  clienteId: string;
  clienteNome: string;
  aparelhoId: string;
  aparelhoMarca: string;
  aparelhoModelo: string;
  imei: string;
  defeito: string;
  servicosARealizarQuais: string;
  tecnicoId: string;
  tecnicoNome: string;
  maoDeObra: number;
  precoVenda: number;
  prioridade: 'normal' | 'urgente' | 'express';
  status: 'aguardando_pecas' | 'em_andamento' | 'concluido' | 'aguardando_retirada' | 'entregue';
  pecasUtilizadas: PecaUtilizada[];
  observacoes: string;
  fotosEntrada: string[];
  fotosSaida: string[];
}

const INITIAL_FORM: FormData = {
  clienteId: '',
  clienteNome: '',
  aparelhoId: '',
  aparelhoMarca: '',
  aparelhoModelo: '',
  imei: '',
  defeito: '',
  servicosARealizarQuais: '',
  tecnicoId: '',
  tecnicoNome: '',
  maoDeObra: 0,
  precoVenda: 0,
  prioridade: 'normal',
  status: 'aguardando_pecas',
  pecasUtilizadas: [],
  observacoes: '',
  fotosEntrada: [],
  fotosSaida: []
};

// Componente wrapper para corrigir problemas com React.StrictMode
const StrictModeDroppable = ({ children, ...props }: DroppableProps) => {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const animation = requestAnimationFrame(() => setEnabled(true));
    return () => {
      cancelAnimationFrame(animation);
      setEnabled(false);
    };
  }, []);
  if (!enabled) return null;
  return <Droppable {...props}>{children}</Droppable>;
};

export function OrdensTab() {
  const {
    ordensServico,
    loading,
    error,
    fetchOrdensServico,
    criarOrdemServico,
    atualizarOrdemServico,
    deletarOrdemServico,
  } = useOrdensServico();
  const { config } = useStoreConfig();
  const { clientes, fetchClientes, criarCliente } = useClientes();
  const { aparelhos, fetchAparelhos, criarAparelho } = useAparelhos();
  const { pecas, fetchPecas, criarPeca } = usePecas();
  const { tecnicos, fetchTecnicos, criarTecnico } = useTecnicos();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [formData, setFormData] = useState<FormData>(INITIAL_FORM);
  const [selectedPecas, setSelectedPecas] = useState<PecaUtilizada[]>([]);
  const [pecaSelecionada, setPecaSelecionada] = useState('');
  const [quantidadePeca, setQuantidadePeca] = useState(1);
  const [aparelhoOsBusca, setAparelhoOsBusca] = useState('');
  const [mobileStatusTab, setMobileStatusTab] = useState<
    'aguardando_pecas' | 'em_andamento' | 'concluido' | 'aguardando_retirada' | 'entregue'
  >('aguardando_pecas');

  // Modais de criação rápida
  const [showModalNovoCliente, setShowModalNovoCliente] = useState(false);
  const [showModalNovaTecnico, setShowModalNovaTecnico] = useState(false);
  const [showModalNovaPeca, setShowModalNovaPeca] = useState(false);
  const [showModalNovoAparelho, setShowModalNovoAparelho] = useState(false);
  const [formNovoCliente, setFormNovoCliente] = useState({ nome: '', telefone: '', email: '', cpf: '' });
  const [formNovaTecnico, setFormNovaTecnico] = useState({ nome: '', telefone: '', email: '', especialidade: '' });
  const [formNovaPeca, setFormNovaPeca] = useState({ codigoUnico: '', nome: '', custoPeca: '', vendaPeca: '' });
  const [formNovoAparelho, setFormNovoAparelho] = useState({ marca: '', modelo: '', imei: '', cor: '' });

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    fetchClientes();
    fetchAparelhos();
    fetchTecnicos();
    fetchPecas();
  }, []);

  if (!isMounted) return null;

  const ordensFiltradas = searchTerm.trim() 
    ? ordensServico.filter(o =>
        o.numeroOS.toString().includes(searchTerm) ||
        o.clienteNome.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.aparelhoMarca.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.defeito.toLowerCase().includes(searchTerm.toLowerCase())
      )
    : ordensServico;

  const ordensPorStatus = {
    aguardando_pecas: ordensFiltradas.filter(o => o.status === 'aguardando_pecas'),
    em_andamento: ordensFiltradas.filter(o => o.status === 'em_andamento'),
    concluido: ordensFiltradas.filter(o => o.status === 'concluido'),
    aguardando_retirada: ordensFiltradas.filter(o => o.status === 'aguardando_retirada')
  };

  const ordensEntregues = ordensFiltradas.filter(o => o.status === 'entregue');
  const totalAbertas = ordensServico.filter(o => o.status !== 'entregue').length;
  const totalProntas = ordensPorStatus.concluido.length + ordensPorStatus.aguardando_retirada.length;

  const irParaStatus = (
    status: 'aguardando_pecas' | 'em_andamento' | 'concluido' | 'aguardando_retirada' | 'entregue'
  ) => {
    setMobileStatusTab(status);
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      const targetId = status === 'entregue' ? 'kanban-col-entregue' : `kanban-col-${status}`;
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  // Aparelhos da loja no estoque e celulares de clientes já cadastrados em OS.
  const aparelhosEstoque = aparelhos
    .filter((aparelho) => estaNoEstoque(aparelho as any) || ehAparelhoDeCliente(aparelho as any))
    .sort((a, b) => {
      const marcaA = `${a.marca} ${a.modelo}`.toLowerCase();
      const marcaB = `${b.marca} ${b.modelo}`.toLowerCase();
      return marcaA.localeCompare(marcaB);
    });

  const aparelhosEstoqueFiltrados = aparelhosEstoque.filter((aparelho) => {
    const termo = aparelhoOsBusca.trim().toLowerCase();
    if (!termo) return true;

    return (
      aparelho.marca.toLowerCase().includes(termo) ||
      aparelho.modelo.toLowerCase().includes(termo) ||
      aparelho.imei?.toLowerCase().includes(termo) ||
      aparelho.numeroSerie?.toLowerCase().includes(termo) ||
      aparelho.cliente?.toLowerCase().includes(termo)
    );
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: ['maoDeObra', 'precoVenda'].includes(name) ? parseFloat(value) || 0 : value
    }));
  };

  const handleSelectChange = (name: string, value: string) => {
    if (name === 'clienteId') {
      const cliente = clientes.find(c => c.id === value);
      setFormData(prev => ({
        ...prev,
        clienteId: value,
        clienteNome: cliente?.nome || ''
      }));
    } else if (name === 'aparelhoId') {
      const aparelho = aparelhos.find(a => a.id === value);
      setFormData(prev => ({
        ...prev,
        aparelhoId: value,
        aparelhoMarca: aparelho?.marca || '',
        aparelhoModelo: aparelho?.modelo || '',
        imei: aparelho?.imei || aparelho?.numeroSerie || '',
        clienteId: aparelho?.clienteId || prev.clienteId,
        clienteNome: aparelho?.cliente || prev.clienteNome
      }));
    } else if (name === 'tecnicoId') {
      const tecnico = tecnicos.find(t => t.id === value);
      setFormData(prev => ({
        ...prev,
        tecnicoId: value,
        tecnicoNome: tecnico?.nome || ''
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  // Handler para criar novo cliente
  const handleCreateCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNovoCliente.nome || !formNovoCliente.telefone) {
      alert('Nome e telefone são obrigatórios');
      return;
    }
    try {
      const novoCliente = await criarCliente({
        nome: formNovoCliente.nome,
        telefone: formNovoCliente.telefone,
        email: formNovoCliente.email || 'sem@email.com',
        cpf: formNovoCliente.cpf || '',
        ativo: true
      });
      
      if (novoCliente) {
        setFormData(prev => ({
          ...prev,
          clienteId: novoCliente.id,
          clienteNome: novoCliente.nome
        }));
        setFormNovoCliente({ nome: '', telefone: '', email: '', cpf: '' });
        setShowModalNovoCliente(false);
        await fetchClientes();
      }
    } catch (err) {
      console.error('Erro ao criar cliente:', err);
    }
  };

  // Handler para criar novo técnico
  const handleCreateTecnico = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const novoTecnico = await criarTecnico({
        nome: formNovaTecnico.nome,
        telefone: formNovaTecnico.telefone,
        email: formNovaTecnico.email || undefined,
        especialidade: formNovaTecnico.especialidade || undefined
      });
      
      setFormData(prev => ({
        ...prev,
        tecnicoId: novoTecnico.id,
        tecnicoNome: novoTecnico.nome
      }));
      
      setFormNovaTecnico({ nome: '', telefone: '', email: '', especialidade: '' });
      setShowModalNovaTecnico(false);
      await fetchTecnicos();
    } catch (err) {
      console.error('Erro ao criar técnico:', err);
    }
  };

  // Handler para criar nova peça
  const handleCreatePeca = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      // Em reais, como a aba Peças e o bot gravam. Antes a OS gravava em centavos e
      // dividia por 100 ao usar: peça de R$ 150 da aba Peças entrava como R$ 1,50.
      const lerValor = (valor: string) => Number(parseFloat(String(valor).replace(',', '.')).toFixed(2)) || 0;
      const custoPecaNum = lerValor(formNovaPeca.custoPeca);
      const vendaPecaNum = lerValor(formNovaPeca.vendaPeca);

      const novaPeca = await criarPeca({
        codigoUnico: formNovaPeca.codigoUnico,
        nome: formNovaPeca.nome,
        custoPeca: custoPecaNum,
        vendaPeca: vendaPecaNum,
        estoque: 0,
        estoqueMinimo: 0,
        estoqueMaximo: 0,
        ativo: true
      });
      
      setPecaSelecionada(novaPeca.id);
      setFormNovaPeca({ codigoUnico: '', nome: '', custoPeca: '', vendaPeca: '' });
      setShowModalNovaPeca(false);
      await fetchPecas();
    } catch (err) {
      console.error('Erro ao criar peça:', err);
    }
  };

  // Handler para criar novo aparelho
  const handleCreateAparelho = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.clienteId) {
      alert('Selecione um cliente antes de adicionar um aparelho.');
      return;
    }
    const cliente = clientes.find(c => c.id === formData.clienteId);
    try {
      const novoAparelho = await criarAparelho({
        marca: formNovoAparelho.marca,
        modelo: formNovoAparelho.modelo,
        imei: formNovoAparelho.imei,
        cor: formNovoAparelho.cor,
        clienteId: formData.clienteId,
        cliente: cliente?.nome || '',
        condicao: 'usado',
        preco: 0,
        // É do cliente, não da loja: fora do estoque, do PDV e das etiquetas.
        ...patchAparelhoDeCliente(),
        observacoes: 'Aparelho do cliente cadastrado na OS (não é estoque da loja)'
      } as any, { registrarEntrada: false });
      
      if (novoAparelho) {
        setFormData(prev => ({
          ...prev,
          aparelhoId: novoAparelho.id,
          aparelhoMarca: novoAparelho.marca,
          aparelhoModelo: novoAparelho.modelo,
          imei: novoAparelho.imei || ''
        }));
      }
      setFormNovoAparelho({ marca: '', modelo: '', imei: '', cor: '' });
      setShowModalNovoAparelho(false);
      await fetchAparelhos();
    } catch (err) {
      console.error('Erro ao criar aparelho:', err);
    }
  };

  const handleAddPeca = () => {
    if (!pecaSelecionada || quantidadePeca <= 0) return;
    
    const peca = pecas.find(p => p.id === pecaSelecionada);
    if (!peca) return;

    const pecaUtilizada: PecaUtilizada = {
      pecaId: peca.id,
      pecaNome: peca.nome,
      quantidade: quantidadePeca,
      valorUnitario: Number(peca.vendaPeca) || 0,
      valorTotal: (Number(peca.vendaPeca) || 0) * quantidadePeca
    };

    setSelectedPecas(prev => [...prev, pecaUtilizada]);
    setPecaSelecionada('');
    setQuantidadePeca(1);
  };

  const handleRemovePeca = (pecaId: string) => {
    setSelectedPecas(prev => prev.filter(p => p.pecaId !== pecaId));
  };

  const handleEdit = (ordem: OrdemServico) => {
    setFormData({
      clienteId: ordem.clienteId,
      clienteNome: ordem.clienteNome,
      aparelhoId: ordem.aparelhoId || '',
      aparelhoMarca: ordem.aparelhoMarca,
      aparelhoModelo: ordem.aparelhoModelo,
      imei: ordem.imei || '',
      defeito: ordem.defeito,
      servicosARealizarQuais: ordem.servicosARealizarQuais || '',
      tecnicoId: ordem.tecnicoId || '',
      tecnicoNome: ordem.tecnicoNome || '',
      maoDeObra: ordem.maoDeObra,
      precoVenda: ordem.precoVenda,
      prioridade: ordem.prioridade,
      status: ordem.status,
      pecasUtilizadas: ordem.pecasUtilizadas,
      observacoes: ordem.observacoes || '',
      fotosEntrada: (ordem as any).fotosEntrada || [],
      fotosSaida: (ordem as any).fotosSaida || []
    });
    setSelectedPecas(ordem.pecasUtilizadas);
    setEditingId(ordem.id);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      // Calcular totais para salvar no banco
      const custoPecas = selectedPecas.reduce((acc, p) => acc + p.valorTotal, 0);
      const custoTotal = custoPecas + formData.maoDeObra;
      const lucro = formData.precoVenda - custoTotal;
      const margemLucro = formData.precoVenda > 0 ? (lucro / formData.precoVenda) * 100 : 0;

      const dados = {
        ...formData,
        pecasUtilizadas: selectedPecas,
        custoPecas,
        custoTotal,
        lucro,
        margemLucro
      };

      if (editingId) {
        await atualizarOrdemServico(editingId, dados);
      } else {
        // O número vem do banco (sequência por loja): só dá para mostrar depois de criar.
        const criada = await criarOrdemServico(dados);
        const numero = Number(criada?.numeroOS);
        toast.success(numero > 0 ? `OS #${numero} criada para ${criada.clienteNome || 'o cliente'}.` : 'OS criada.');
      }

      setFormData(INITIAL_FORM);
      setSelectedPecas([]);
      setEditingId(null);
      setShowForm(false);
    } catch (err: any) {
      console.error('Erro ao salvar ordem:', err);
      toast.error(err?.message || 'Não foi possível salvar a ordem de serviço.');
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('Tem certeza que deseja deletar essa ordem de serviço?')) {
      try {
        await deletarOrdemServico(id);
      } catch (err) {
        console.error('Erro ao deletar:', err);
      }
    }
  };

  const handleDragEnd = async (result: DropResult) => {
    const { source, destination, draggableId } = result;

    // Solto fora de um droppable
    if (!destination) return;

    // Solto no mesmo lugar
    if (source.droppableId === destination.droppableId && source.index === destination.index) {
      return;
    }

    const novoStatus = destination.droppableId as OrdemServico['status'];
    const ordemId = draggableId.replace('ordem-', '');

    try {
      const ordem = ordensServico.find(o => o.id === ordemId);
      if (ordem) {
        await atualizarOrdemServico(ordemId, {
          ...ordem,
          status: novoStatus
        });
        await fetchOrdensServico();
      }
    } catch (err) {
      console.error('Erro ao atualizar status:', err);
    }
  };

  const calcularTotal = () => {
    return selectedPecas.reduce((sum, p) => sum + p.valorTotal, 0) + formData.maoDeObra;
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, tipo: 'entrada' | 'saida') => {
    const files = e.target.files;
    if (files) {
      Array.from(files).forEach(file => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;
          setFormData(prev => ({
            ...prev,
            [tipo === 'entrada' ? 'fotosEntrada' : 'fotosSaida']: [
              ...(prev[tipo === 'entrada' ? 'fotosEntrada' : 'fotosSaida'] || []),
              base64
            ]
          }));
        };
        reader.readAsDataURL(file);
      });
    }
  };

  const openWhatsApp = (clienteNome: string, osNumero: string) => {
    const cliente = clientes.find(c => c.nome === clienteNome);
    const phone = cliente?.telefone.replace(/\D/g, '') || '';
    window.open(`https://wa.me/55${phone}?text=Olá ${clienteNome}, referente a sua OS #${osNumero}...`, '_blank');
  };

  const handleGerarOSTermica = (ordem: OrdemServico) => {
    const logoHtml = config.logoLoja ? `<img src="${config.logoLoja}" style="max-height: 60px; max-width: 150px; display: block; margin: 0 auto 10px auto;" />` : '';
    const assinaturaEmpresaUrl = `${window.location.origin}/assinatura-nota.png`;

    const pecasTermicaHtml = ordem.pecasUtilizadas && ordem.pecasUtilizadas.length > 0 
      ? ordem.pecasUtilizadas.map(p => `
          <tr>
            <td style="padding: 2px 0;">${p.quantidade}x ${p.pecaNome}</td>
            <td style="text-align: right; padding: 2px 0;">R$ ${p.valorTotal.toFixed(2).replace('.', ',')}</td>
          </tr>
        `).join('')
      : '';

    const osHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Ordem de Serviço #${ordem.numeroOS}</title>
        <style>
          html { color-scheme: light; background: #fff !important; }
          body { font-family: 'Courier New', Courier, monospace; font-size: 12px; color: #000; background: #fff !important; margin: 0; padding: 20px; max-width: 300px; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
          @media print { body { max-width: 100%; padding: 0; } @page { margin: 5mm; } }
          .text-center { text-align: center; } .text-right { text-align: right; } .font-bold { font-weight: bold; }
          .divider { border-top: 1px dashed #000; margin: 10px 0; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
          td { padding: 2px 0; }
          .signature-image { max-width: 120px; max-height: 38px; object-fit: contain; margin: 12px auto 6px auto; display: block; }
          .signature-stack { margin-top: 16px; }
          .signature-box { text-align: center; font-size: 10px; margin-bottom: 12px; }
          .signature-line { border-top: 1px solid #000; padding-top: 5px; }
        </style>
      </head>
      <body>
        <div class="text-center">
          ${logoHtml}
          <h2 style="margin: 0; font-size: 16px;">${config.nomeLoja || 'PHONE CENTER'}</h2>
          <p style="margin: 2px 0;">Assistência Técnica</p>
        </div>
        <div class="divider"></div>
        <p style="margin: 2px 0;"><strong>ORDEM DE SERVIÇO #${ordem.numeroOS}</strong></p>
        <p style="margin: 2px 0;">Data: ${new Date(ordem.dataEntrada).toLocaleString('pt-BR')}</p>
        <p style="margin: 2px 0;">Cliente: ${ordem.clienteNome}</p>
        <p style="margin: 2px 0;">Aparelho: ${ordem.aparelhoMarca} ${ordem.aparelhoModelo}</p>
        <div class="divider"></div>
        <p style="margin: 2px 0;"><strong>Defeito:</strong> ${ordem.defeito}</p>
        ${ordem.servicosARealizarQuais ? `<p style="margin: 2px 0;"><strong>Serviços:</strong> ${ordem.servicosARealizarQuais}</p>` : ''}
        <div class="divider"></div>
        <table>
          <thead><tr><th style="text-align: left;">Peças/Serviços</th><th style="text-align: right;">Total</th></tr></thead>
          <tbody>
          ${pecasTermicaHtml}
          <tr><td>Mão de Obra</td><td style="text-align: right;">R$ ${ordem.maoDeObra.toFixed(2).replace('.', ',')}</td></tr>
          </tbody>
        </table>
        <div class="divider"></div>
        <p class="text-right font-bold" style="font-size: 14px;">TOTAL: R$ ${ordem.precoVenda.toFixed(2).replace('.', ',')}</p>
        <div class="divider"></div>
        <p class="text-center font-bold" style="margin-bottom: 5px;">TERMOS DE GARANTIA</p>
        <p style="font-size: 10px; margin: 0; text-align: justify;">Garantia de 90 dias. Não cobre mau uso, quedas, contato com líquidos ou abertura por terceiros. Aparelhos não retirados após 90 dias poderão ser vendidos para custear o serviço.</p>
        <div class="divider"></div>
        <div class="signature-stack">
          <div class="signature-box">
            <div class="signature-line">Assinatura do Cliente</div>
          </div>
          <div class="signature-box">
            <img src="${assinaturaEmpresaUrl}" alt="Assinatura da loja" class="signature-image" onerror="this.style.display='none'" />
            <div class="signature-line">Assinatura / Carimbo da Loja</div>
          </div>
        </div>
        <script>window.onload = function() { window.print(); window.onafterprint = function(){ window.close(); } };</script>
      </body>
      </html>
    `;
    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (printWindow) { printWindow.document.write(osHtml); printWindow.document.close(); } 
    else { alert("Por favor, permita pop-ups para gerar a ordem de serviço."); }
  };

  const handleGerarOSA4 = (ordem: OrdemServico) => {
    const logoHtml = config.logoLoja ? `<img src="${config.logoLoja}" style="max-height: 60px; max-width: 200px; display: block; margin: 0 auto 10px auto;" />` : '';
    const assinaturaEmpresaUrl = `${window.location.origin}/assinatura-nota.png`;

    const pecasHtml = ordem.pecasUtilizadas && ordem.pecasUtilizadas.length > 0 
      ? ordem.pecasUtilizadas.map(p => `
          <tr>
            <td>${p.pecaNome}</td>
            <td style="text-align: center;">${p.quantidade}</td>
            <td style="text-align: right;">R$ ${(p.valorUnitario || 0).toFixed(2).replace('.', ',')}</td>
            <td style="text-align: right;">R$ ${p.valorTotal.toFixed(2).replace('.', ',')}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="4" style="text-align: center; font-style: italic;">Nenhuma peça registrada</td></tr>';

    const osHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Ordem de Serviço #${ordem.numeroOS}</title>
        <style>
          * { box-sizing: border-box; }
          html { color-scheme: light; background: #fff !important; }
          @media print { 
            @page { size: A4 portrait; margin: 10mm; }
            body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
            .box { page-break-inside: avoid; }
            tr { page-break-inside: avoid; }
          }
        body { font-family: Arial, sans-serif; font-size: 12px; color: #333; background: #fff !important; margin: 0 auto; padding: 20px; line-height: 1.4; max-width: 800px; }
          .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 15px; margin-bottom: 20px; }
          .header h1 { margin: 0; color: #1e3a8a; font-size: 22px; text-transform: uppercase; }
          .header p { margin: 5px 0 0 0; color: #555; }
          .row { display: flex; justify-content: space-between; margin-bottom: 15px; width: 100%; }
          .col-6 { width: 48%; }
          .box { border: 1px solid #ccc; padding: 12px; border-radius: 6px; margin-bottom: 15px; background: #fff; width: 100%; }
          .box-title { font-weight: bold; background: #f3f4f6; padding: 8px 12px; margin: -12px -12px 12px -12px; border-bottom: 1px solid #ccc; border-radius: 6px 6px 0 0; color: #1e3a8a; text-transform: uppercase; font-size: 11px; }
          table { width: 100%; max-width: 100%; border-collapse: collapse; margin-bottom: 0; }
          th, td { border: 1px solid #ccc; padding: 8px; text-align: left; word-break: break-word; }
          th { background: #f3f4f6; font-weight: bold; color: #333; }
          .signature { margin-top: 56px; display: flex; gap: 24px; justify-content: space-between; align-items: flex-end; }
          .sign-col { width: 48%; text-align: center; }
          .signature-holder { height: 56px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 4px; }
          .sign-line { border-top: 1px solid #000; width: 100%; text-align: center; padding-top: 8px; font-weight: bold; }
          .sign-subtitle { display: block; margin-top: 2px; font-size: 11px; font-weight: normal; }
          .signature-image { max-width: 180px; max-height: 64px; object-fit: contain; display: block; }
        </style>
      </head>
      <body>
        <div class="header">
          ${logoHtml}
          <h1>${config.nomeLoja || 'PHONE CENTER'}</h1>
          <p>Assistência Técnica Especializada</p>
          <h2 style="margin: 10px 0 0 0; font-size: 16px;">ORDEM DE SERVIÇO Nº ${ordem.numeroOS}</h2>
        </div>
        
        <div class="row">
          <div class="col-6">
            <div class="box" style="height: 100%;">
              <div class="box-title">Dados do Cliente</div>
              <p style="margin:4px 0;"><strong>Nome:</strong> ${ordem.clienteNome}</p>
              <p style="margin:4px 0;"><strong>Data Entrada:</strong> ${new Date(ordem.dataEntrada).toLocaleDateString('pt-BR')}</p>
            </div>
          </div>
          <div class="col-6">
            <div class="box" style="height: 100%;">
              <div class="box-title">Dados do Aparelho</div>
              <p style="margin:4px 0;"><strong>Modelo:</strong> ${ordem.aparelhoMarca} ${ordem.aparelhoModelo}</p>
              <p style="margin:4px 0;"><strong>IMEI/Série:</strong> ${ordem.imei || 'Não informado'}</p>
            </div>
          </div>
        </div>

        <div class="box">
          <div class="box-title">Relato do Problema / Defeito</div>
          <p style="margin:0; white-space: pre-wrap; color: #444;">${ordem.defeito}</p>
        </div>
        
        <div class="box">
          <div class="box-title">Serviços Realizados</div>
          <p style="margin:0; white-space: pre-wrap; color: #444;">${ordem.servicosARealizarQuais || 'Em análise...'}</p>
        </div>
        
        <div class="box">
          <div class="box-title">Peças e Valores Estimados</div>
          <table>
            <thead>
              <tr>
                <th>Descrição da Peça/Serviço</th>
                <th style="text-align: center; width: 10%;">Qtd</th>
                <th style="text-align: right; width: 20%;">V. Unit</th>
                <th style="text-align: right; width: 20%;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${pecasHtml}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3" style="text-align: right; font-weight: bold; border-top: 2px solid #ccc;">Total de Peças:</td>
                <td style="text-align: right; border-top: 2px solid #ccc;">R$ ${ordem.custoPecas.toFixed(2).replace('.', ',')}</td>
              </tr>
              <tr>
                <td colspan="3" style="text-align: right; font-weight: bold;">Mão de Obra:</td>
                <td style="text-align: right;">R$ ${ordem.maoDeObra.toFixed(2).replace('.', ',')}</td>
              </tr>
              <tr>
                <td colspan="3" style="text-align: right; font-weight: bold; font-size: 15px; color: #1e3a8a;">TOTAL FINAL:</td>
                <td style="text-align: right; font-weight: bold; font-size: 15px; color: #1e3a8a;">R$ ${ordem.precoVenda.toFixed(2).replace('.', ',')}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="box">
          <div class="box-title">Termos de Serviço e Garantia</div>
          <ul style="margin: 0; padding-left: 20px; font-size: 11px; line-height: 1.5; color: #555;">
            <li>A garantia dos serviços prestados é de 90 dias, conforme Código de Defesa do Consumidor.</li>
            <li>A garantia não cobre danos por mau uso, quedas, contato com líquidos ou abertura por terceiros.</li>
            <li>Aparelhos não retirados após 90 dias da comunicação de conclusão poderão ser descartados ou vendidos para custear o serviço.</li>
          </ul>
        </div>

        <div class="signature">
          <div class="sign-col">
            <div class="signature-holder"></div>
            <div class="sign-line">
              Assinatura do Cliente
              <span class="sign-subtitle">${ordem.clienteNome}</span>
            </div>
          </div>
          <div class="sign-col">
            <div class="signature-holder">
              <img src="${assinaturaEmpresaUrl}" alt="Assinatura da loja" class="signature-image" onerror="this.style.display='none'" />
            </div>
            <div class="sign-line">
              Técnico Responsável
              <span class="sign-subtitle">${ordem.tecnicoNome || config.nomeLoja || 'Phone Center'}</span>
            </div>
          </div>
        </div>
        
        <script>window.onload = function() { window.print(); window.onafterprint = function(){ window.close(); } };</script>
      </body>
      </html>
    `;
    const printWindow = window.open('', '_blank');
    if (printWindow) { printWindow.document.write(osHtml); printWindow.document.close(); } 
    else { alert("Por favor, permita pop-ups para gerar a ordem de serviço."); }
  };

  const handleGerarTermoRetirada = (ordem: OrdemServico) => {
    const logoHtml = config.logoLoja ? `<img src="${config.logoLoja}" style="max-height: 60px; max-width: 200px; display: block; margin: 0 auto 10px auto;" />` : '';
    const assinaturaEmpresaUrl = `${window.location.origin}/assinatura-nota.png`;
    
    const termoHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Termo de Retirada - OS #${ordem.numeroOS}</title>
        <style>
          html { color-scheme: light; background: #fff !important; }
          body { font-family: Arial, sans-serif; font-size: 14px; color: #333; background: #fff !important; margin: 0 auto; padding: 40px; line-height: 1.6; max-width: 800px; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
          .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 20px; margin-bottom: 30px; }
          .header h1 { margin: 0; color: #1e3a8a; }
          .content { margin-bottom: 40px; text-align: justify; }
          .details { margin: 20px 0; padding: 15px; border: 1px solid #ccc; border-radius: 5px; background: #f9fafb; }
          .signature-area { margin-top: 80px; }
          .signature-row { display: flex; gap: 24px; justify-content: space-between; align-items: flex-end; }
          .signature-col { width: 48%; text-align: center; }
          .signature-holder { height: 56px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 4px; }
          .sign-line { border-top: 1px solid #000; width: 100%; padding-top: 5px; font-weight: 700; }
          .signature-subtitle { display: block; margin-top: 2px; font-size: 12px; color: #666; font-weight: 400; }
          .signature-image { max-width: 180px; max-height: 64px; object-fit: contain; display: block; }
          @media print { body { padding: 0; margin: 15mm; } }
        </style>
      </head>
      <body>
        <div class="header">
          ${logoHtml}
          <h1>${config.nomeLoja || 'PHONE CENTER'}</h1>
          <h2 style="margin: 10px 0 0 0;">TERMO DE RETIRADA DE APARELHO</h2>
          <p style="margin: 5px 0 0 0;">Ordem de Serviço Nº ${ordem.numeroOS}</p>
        </div>
        <div class="content">
          <p>Eu, <strong>${ordem.clienteNome}</strong>, declaro ter recebido o aparelho descrito abaixo, o qual foi deixado para assistência técnica/orçamento na data de ${new Date(ordem.dataEntrada).toLocaleDateString('pt-BR')}.</p>
          <div class="details">
            <p style="margin: 5px 0;"><strong>Aparelho:</strong> ${ordem.aparelhoMarca} ${ordem.aparelhoModelo}</p>
            <p style="margin: 5px 0;"><strong>IMEI/Série:</strong> ${ordem.imei || 'Não informado'}</p>
            <p style="margin: 5px 0;"><strong>Serviços Realizados:</strong> ${ordem.servicosARealizarQuais || 'Não aplicável'}</p>
          </div>
          <p>Declaro que recebi o aparelho nas seguintes condições: testado, em perfeito estado de funcionamento (conforme os serviços contratados), ou nas mesmas condições em que foi deixado caso o serviço não tenha sido realizado.</p>
          <p>Estou ciente e de acordo com os termos de garantia fornecidos para os serviços executados (se houver), não havendo nada a reclamar no presente momento.</p>
          <p style="margin-top: 30px;">Data de retirada: ___ / ___ / ______</p>
        </div>
        <div class="signature-area">
          <div class="signature-row">
            <div class="signature-col">
              <div class="signature-holder"></div>
              <div class="sign-line">
                Assinatura de ${ordem.clienteNome}
                <span class="signature-subtitle">Documento de Identificação: _______________________</span>
              </div>
            </div>
            <div class="signature-col">
              <div class="signature-holder">
                <img src="${assinaturaEmpresaUrl}" alt="Assinatura da loja" class="signature-image" onerror="this.style.display='none'" />
              </div>
              <div class="sign-line">Assinatura / Carimbo da Loja</div>
            </div>
          </div>
        </div>
        <script>window.onload = function() { window.print(); window.onafterprint = function(){ window.close(); } };</script>
      </body>
      </html>
    `;
    const printWindow = window.open('', '_blank');
    if (printWindow) { printWindow.document.write(termoHtml); printWindow.document.close(); } 
    else { alert("Por favor, permita pop-ups para gerar o termo."); }
  };

  return (
    <div className="panel-shell space-y-4">
      {error && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-800">
          <AlertCircle className="w-5 h-5" />
          {error}
        </div>
      )}

      {/* Cabeçalho compacto + resumo por status + busca destacada */}
      <div className="rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-xl p-3 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white truncate">
              Ordens de Serviço
            </h2>
            <Badge
              variant="outline"
              className="shrink-0 bg-blue-500/15 text-blue-300 border-blue-500/30 text-[10.5px] font-bold px-2 py-0.5 tabular-nums"
            >
              {totalAbertas} {totalAbertas === 1 ? 'aberta' : 'abertas'}
            </Badge>
          </div>
          <Button
            onClick={() => { setShowForm(!showForm); setEditingId(null); setFormData(INITIAL_FORM); setSelectedPecas([]); }}
            className="shrink-0 whitespace-nowrap h-9 sm:h-10 px-3.5 sm:px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-blue-950/40 cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-1" />
            Nova OS
          </Button>
        </div>

        {/* Faixa compacta de resumo por status */}
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
          {[
            {
              id: 'aguardando_pecas' as const,
              label: 'Aguardando',
              count: ordensPorStatus.aguardando_pecas.length,
              active: 'border-amber-400/60 bg-amber-500/15 text-amber-200',
              idle: 'border-white/10 bg-slate-950/50 text-amber-300 hover:border-amber-500/40',
            },
            {
              id: 'em_andamento' as const,
              label: 'Andamento',
              count: ordensPorStatus.em_andamento.length,
              active: 'border-blue-400/60 bg-blue-600/20 text-blue-200',
              idle: 'border-white/10 bg-slate-950/50 text-blue-300 hover:border-blue-500/40',
            },
            {
              id: 'concluido' as const,
              label: 'Pronto',
              count: totalProntas,
              active: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200',
              idle: 'border-white/10 bg-slate-950/50 text-emerald-300 hover:border-emerald-500/40',
            },
            {
              id: 'entregue' as const,
              label: 'Entregue',
              count: ordensEntregues.length,
              active: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200',
              idle: 'border-white/10 bg-slate-950/50 text-cyan-300 hover:border-cyan-500/40',
            },
          ].map((item) => {
            const isAtivo =
              mobileStatusTab === item.id ||
              (item.id === 'concluido' && mobileStatusTab === 'aguardando_retirada');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => irParaStatus(item.id)}
                className={`rounded-2xl border px-2 py-2 sm:px-3 sm:py-2.5 text-left transition-all cursor-pointer active:scale-[0.98] ${
                  isAtivo ? item.active : item.idle
                }`}
              >
                <p className="text-[10px] sm:text-[11px] font-medium text-slate-400 truncate leading-tight">
                  {item.label}
                </p>
                <p className="text-base sm:text-lg font-extrabold tabular-nums leading-tight mt-0.5">
                  {item.count}
                </p>
              </button>
            );
          })}
        </div>

        {/* Barra de busca destacada em linha única */}
        <div className="flex items-center gap-2 rounded-2xl bg-slate-900/75 border border-white/10 px-3 h-11 focus-within:border-blue-500/60 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
          <Search className="w-4 h-4 text-slate-400 shrink-0 pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar por #OS, cliente, aparelho ou defeito..."
            className="bg-transparent border-0 outline-none flex-1 min-w-0 text-xs sm:text-sm text-white placeholder:text-slate-400"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Limpar busca"
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Tabs/chips horizontais de status no mobile (< md) */}
        <div className="flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5">
          {[
            { id: 'aguardando_pecas' as const, label: 'Aguard. Peças', count: ordensPorStatus.aguardando_pecas.length },
            { id: 'em_andamento' as const, label: 'Em Andamento', count: ordensPorStatus.em_andamento.length },
            { id: 'concluido' as const, label: 'Concluído', count: ordensPorStatus.concluido.length },
            { id: 'aguardando_retirada' as const, label: 'Retirada', count: ordensPorStatus.aguardando_retirada.length },
            { id: 'entregue' as const, label: 'Entregue', count: ordensEntregues.length },
          ].map((chip) => {
            const ativo = mobileStatusTab === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setMobileStatusTab(chip.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                  ativo
                    ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                    : 'bg-slate-900/70 text-slate-300 border-white/10 hover:bg-slate-800'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums leading-none ${
                    ativo ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Formulário */}
      {showForm && (
        <GlassCard className="bg-white/40 dark:bg-white/5 rounded-[2rem] border-white/10 p-6 mb-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold">
              {editingId ? 'Editar Ordem de Serviço' : 'Nova Ordem de Serviço'}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => { setShowForm(false); setEditingId(null); setFormData(INITIAL_FORM); setSelectedPecas([]); }}>
              <X className="w-4 h-4" />
            </Button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">Cliente *</label>
                <div className="flex gap-2">
                  <select
                    name="clienteId"
                    value={formData.clienteId}
                    onChange={(e) => handleSelectChange('clienteId', e.target.value)}
                    className="input-glass"
                  >
                    <option value="">Selecionar cliente</option>
                    {clientes.map(c => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))}
                  </select>
                  <Button type="button" size="sm" onClick={() => setShowModalNovoCliente(true)} className="bg-blue-600 hover:bg-blue-700" title="Adicionar Cliente">
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Aparelho</label>
                <div className="flex gap-2">
                  <select
                    name="aparelhoId"
                    value={formData.aparelhoId}
                    onChange={(e) => handleSelectChange('aparelhoId', e.target.value)}
                    className="input-glass"
                  >
                    <option value="">Selecionar aparelho do estoque</option>
                    {aparelhosEstoqueFiltrados.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.marca} {a.modelo}
                        {a.imei ? ` | IMEI ${a.imei}` : ''}
                        {a.numeroSerie ? ` | Série ${a.numeroSerie}` : ''}
                        {a.cliente ? ` | ${a.cliente}` : ''}
                      </option>
                    ))}
                  </select>
                  <Button type="button" size="sm" onClick={() => setShowModalNovoAparelho(true)} className="bg-blue-600 hover:bg-blue-700" title="Adicionar Aparelho">
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
                <div className="mt-2 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    type="text"
                    value={aparelhoOsBusca}
                    onChange={(event) => setAparelhoOsBusca(event.target.value)}
                    placeholder="Buscar no estoque por modelo, IMEI ou cliente"
                    className="input-glass pl-9"
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {aparelhosEstoqueFiltrados.length} aparelho(s) ativo(s) no estoque da loja.
                </p>
              </div>
            </div>

            {/* Técnico com botão (+) */}
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <label className="block text-sm font-medium mb-2">Técnico Responsável</label>
                <select
                  name="tecnicoId"
                  value={formData.tecnicoId}
                  onChange={(e) => handleSelectChange('tecnicoId', e.target.value)}
                  className="input-glass"
                >
                  <option value="">Selecionar técnico</option>
                  {tecnicos.map(t => (
                    <option key={t.id} value={t.id}>{t.nome} {t.especialidade ? `(${t.especialidade})` : ''}</option>
                  ))}
                </select>
              </div>
              <Button type="button" size="sm" onClick={() => setShowModalNovaTecnico(true)} className="bg-green-600 hover:bg-green-700">
                <Plus className="w-4 h-4" />
              </Button>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Defeito Relatado *</label>
              <textarea
                name="defeito"
                placeholder="Descreva o defeito..."
                value={formData.defeito}
                onChange={handleInputChange}
                rows={3}
                className="input-glass"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Serviços a Realizar</label>
              <textarea
                name="servicosARealizarQuais"
                placeholder="Quais serviços serão realizados..."
                value={formData.servicosARealizarQuais}
                onChange={handleInputChange}
                rows={3}
                className="input-glass"
              />
            </div>

            {/* Peças com botão (+) */}
            <div className="border rounded-lg p-4 space-y-4">
              <h4 className="font-medium">Peças Utilizadas</h4>
              
              <div className="flex gap-2">
                <select
                  value={pecaSelecionada}
                  onChange={(e) => setPecaSelecionada(e.target.value)}
                  className="input-glass flex-1"
                >
                  <option value="">Selecionar peça</option>
                  {pecas.filter(p => p.estoque > 0).map(p => (
                    <option key={p.id} value={p.id}>
                      {p.nome} - R$ {(Number(p.vendaPeca) || 0).toFixed(2)}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  min="1"
                  value={quantidadePeca}
                  onChange={(e) => setQuantidadePeca(parseInt(e.target.value.replace(/\D/g, '')) || 1)}
                  placeholder="Qtd"
                  className="input-glass w-20"
                />

                <Button type="button" onClick={handleAddPeca} variant="outline">
                  Adicionar
                </Button>

                <Button type="button" size="sm" onClick={() => setShowModalNovaPeca(true)} className="bg-green-600 hover:bg-green-700">
                  <Plus className="w-4 h-4" />
                </Button>
              </div>

              {selectedPecas.length > 0 && (
                <div className="space-y-2">
                  {selectedPecas.map(peca => (
                    <div key={peca.pecaId} className="flex justify-between items-center p-2 bg-gray-50 dark:bg-slate-900 rounded border dark:border-slate-700">
                      <div className="flex-1">
                        <p className="font-medium text-sm">{peca.pecaNome}</p>
                        <p className="text-xs text-gray-500">{peca.quantidade}x R$ {peca.valorUnitario.toFixed(2)} = R$ {peca.valorTotal.toFixed(2)}</p>
                      </div>
                      <Button type="button" variant="ghost" size="sm" onClick={() => handleRemovePeca(peca.pecaId)}>
                        <Trash2 className="w-4 h-4 text-red-500" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">Mão de Obra (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9.,]*"
                  step="0.01"
                  name="maoDeObra"
                  value={formData.maoDeObra}
                  onChange={handleInputChange}
                  placeholder="0.00"
                  className="input-glass"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Valor Total (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9.,]*"
                  step="0.01"
                  name="precoVenda"
                  value={formData.precoVenda}
                  onChange={handleInputChange}
                  placeholder="0.00"
                  className="input-glass"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">Prioridade</label>
                <select
                  name="prioridade"
                  value={formData.prioridade}
                  onChange={handleInputChange}
                  className="input-glass"
                >
                  <option value="normal">Normal</option>
                  <option value="urgente">Urgente</option>
                  <option value="express">Express</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Status</label>
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleInputChange}
                  className="input-glass"
                >
                  <option value="aguardando_pecas">Aguardando Peças</option>
                  <option value="em_andamento">Em Andamento</option>
                  <option value="concluido">Concluído</option>
                  <option value="aguardando_retirada">Aguardando Retirada</option>
                  <option value="entregue">Entregue</option>
                </select>
              </div>
            </div>

            {/* Fotos */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-4">
              <div>
                <label className="block text-sm font-medium mb-2 flex items-center gap-2">
                  <Camera className="w-4 h-4" /> Fotos Entrada
                </label>
                <input type="file" multiple accept="image/*" onChange={(e) => handlePhotoUpload(e, 'entrada')} className="text-xs mb-2" />
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {formData.fotosEntrada?.map((foto, idx) => (
                    <img key={idx} src={foto} alt="Entrada" className="h-16 w-16 object-cover rounded border" />
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2 flex items-center gap-2">
                  <Camera className="w-4 h-4" /> Fotos Saída
                </label>
                <input type="file" multiple accept="image/*" onChange={(e) => handlePhotoUpload(e, 'saida')} className="text-xs mb-2" />
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {formData.fotosSaida?.map((foto, idx) => (
                    <img key={idx} src={foto} alt="Saída" className="h-16 w-16 object-cover rounded border" />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Observações</label>
              <textarea
                name="observacoes"
                placeholder="Observações adicionais..."
                value={formData.observacoes}
                onChange={handleInputChange}
                rows={2}
                className="input-glass"
              />
            </div>

            <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg">
              <div className="text-right text-lg font-semibold text-blue-900">
                Total Estimado: R$ {calcularTotal().toFixed(2)}
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-700">{editingId ? 'Atualizar' : 'Criar'} OS</Button>
              <Button type="button" variant="outline" onClick={() => { setShowForm(false); setEditingId(null); setFormData(INITIAL_FORM); setSelectedPecas([]); }}>
                Cancelar
              </Button>
            </div>
          </form>
        </GlassCard>
      )}

      {/* Modal Novo Cliente */}
      {showModalNovoCliente && (
        <ModalPortal>
        <div className="modal-overlay modal-overlay-fit">
          <GlassCard className="modal-panel modal-panel-fit modal-panel-md w-full">
            <div className="modal-header">
              <h3 className="modal-title">Novo Cliente</h3>
              <Button variant="ghost" size="icon" onClick={() => setShowModalNovoCliente(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleCreateCliente} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Nome *</label>
                  <input type="text" value={formNovoCliente.nome} onChange={(e) => setFormNovoCliente({...formNovoCliente, nome: e.target.value})} className="input-glass" required />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Telefone *</label>
                  <input type="tel" value={formNovoCliente.telefone} onChange={(e) => setFormNovoCliente({...formNovoCliente, telefone: e.target.value})} className="input-glass" required />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Email</label>
                  <input type="email" value={formNovoCliente.email} onChange={(e) => setFormNovoCliente({...formNovoCliente, email: e.target.value})} className="input-glass" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">CPF</label>
                  <input type="text" value={formNovoCliente.cpf} onChange={(e) => setFormNovoCliente({...formNovoCliente, cpf: e.target.value})} className="input-glass" />
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowModalNovoCliente(false)}>Cancelar</Button>
                  <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700">Salvar Cliente</Button>
                </div>
              </form>
            </div>
          </GlassCard>
        </div>
        </ModalPortal>
      )}

      {/* Modal Novo Técnico */}
      {showModalNovaTecnico && (
        <ModalPortal>
        <div className="modal-overlay modal-overlay-fit">
          <GlassCard className="modal-panel modal-panel-fit modal-panel-md w-full">
            <div className="modal-header">
              <h3 className="modal-title">Novo Técnico</h3>
              <Button variant="ghost" size="icon" onClick={() => setShowModalNovaTecnico(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleCreateTecnico} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Nome *</label>
                  <input
                    type="text"
                    value={formNovaTecnico.nome}
                    onChange={(e) => setFormNovaTecnico({...formNovaTecnico, nome: e.target.value})}
                    placeholder="Nome del técnico"
                    className="input-glass"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Telefone *</label>
                  <input
                    type="tel"
                    value={formNovaTecnico.telefone}
                    onChange={(e) => setFormNovaTecnico({...formNovaTecnico, telefone: e.target.value})}
                    placeholder="(11) 98765-4321"
                    className="input-glass"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Email</label>
                  <input
                    type="email"
                    value={formNovaTecnico.email}
                    onChange={(e) => setFormNovaTecnico({...formNovaTecnico, email: e.target.value})}
                    placeholder="email@example.com"
                    className="input-glass"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Especialidade</label>
                  <input
                    type="text"
                    value={formNovaTecnico.especialidade}
                    onChange={(e) => setFormNovaTecnico({...formNovaTecnico, especialidade: e.target.value})}
                    placeholder="Ex: Tela, Bateria, Placa"
                    className="input-glass"
                  />
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowModalNovaTecnico(false)}>Cancelar</Button>
                  <Button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-700">Criar Técnico</Button>
                </div>
              </form>
            </div>
          </GlassCard>
        </div>
        </ModalPortal>
      )}

      {/* Modal Nova Peça */}
      {showModalNovaPeca && (
        <ModalPortal>
        <div className="modal-overlay modal-overlay-fit">
          <GlassCard className="modal-panel modal-panel-fit modal-panel-md w-full">
            <div className="modal-header">
              <h3 className="modal-title">Nova Peça</h3>
              <Button variant="ghost" size="icon" onClick={() => setShowModalNovaPeca(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleCreatePeca} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Código *</label>
                  <input
                    type="text"
                    value={formNovaPeca.codigoUnico}
                    onChange={(e) => setFormNovaPeca({...formNovaPeca, codigoUnico: e.target.value})}
                    placeholder="Código único"
                    className="input-glass"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Nome *</label>
                  <input
                    type="text"
                    value={formNovaPeca.nome}
                    onChange={(e) => setFormNovaPeca({...formNovaPeca, nome: e.target.value})}
                    placeholder="Nome da peça"
                    className="input-glass"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Custo (R$) *</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formNovaPeca.custoPeca}
                      onChange={(e) => setFormNovaPeca({...formNovaPeca, custoPeca: e.target.value})}
                      placeholder="0.00"
                      className="input-glass"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Venda (R$) *</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formNovaPeca.vendaPeca}
                      onChange={(e) => setFormNovaPeca({...formNovaPeca, vendaPeca: e.target.value})}
                      placeholder="0.00"
                      className="input-glass"
                      required
                    />
                  </div>
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowModalNovaPeca(false)}>Cancelar</Button>
                  <Button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-700">Criar Peça</Button>
                </div>
              </form>
            </div>
          </GlassCard>
        </div>
        </ModalPortal>
      )}

      {/* Modal Novo Aparelho (OS) */}
      {showModalNovoAparelho && (
        <ModalPortal>
        <div className="modal-overlay modal-overlay-fit">
          <GlassCard className="modal-panel modal-panel-fit modal-panel-md w-full">
            <div className="modal-header">
              <h3 className="modal-title">Novo Aparelho (Cliente)</h3>
              <Button variant="ghost" size="icon" onClick={() => setShowModalNovoAparelho(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleCreateAparelho} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Marca *</label>
                    <input type="text" value={formNovoAparelho.marca} onChange={(e) => setFormNovoAparelho({...formNovoAparelho, marca: e.target.value})} className="input-glass" required />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Modelo *</label>
                    <input type="text" value={formNovoAparelho.modelo} onChange={(e) => setFormNovoAparelho({...formNovoAparelho, modelo: e.target.value})} className="input-glass" required />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">IMEI</label>
                  <input type="text" value={formNovoAparelho.imei} onChange={(e) => setFormNovoAparelho({...formNovoAparelho, imei: e.target.value})} className="input-glass" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Cor</label>
                  <input type="text" value={formNovoAparelho.cor} onChange={(e) => setFormNovoAparelho({...formNovoAparelho, cor: e.target.value})} className="input-glass" />
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowModalNovoAparelho(false)}>Cancelar</Button>
                  <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700">Salvar Aparelho</Button>
                </div>
              </form>
            </div>
          </GlassCard>
        </div>
        </ModalPortal>
      )}

{/* Visualização Kanban com Drag & Drop */}
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {Object.entries(ordensPorStatus).map(([statusKey, ordensStatus]) => {
            const statusInfo = STATUS_MAP[statusKey as keyof typeof STATUS_MAP];
            const visivelNoMobile = mobileStatusTab === statusKey;
            return (
              <StrictModeDroppable key={statusKey} droppableId={statusKey} type="ORDEN" isDropDisabled={false} isCombineEnabled={false} ignoreContainerClipping={false}>
                {(provided, snapshot) => (
                  <div
                    id={`kanban-col-${statusKey}`}
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`${visivelNoMobile ? 'block' : 'hidden'} md:block bg-slate-900/60 backdrop-blur-xl rounded-2xl p-3 sm:p-3.5 border transition-all min-h-[120px] md:min-h-[300px] overflow-visible ${
                      snapshot.isDraggingOver ? 'border-blue-500/70 bg-blue-500/10' : 'border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-3 pb-2.5 border-b border-white/10">
                      <span className="text-lg leading-none">{statusInfo.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm text-white truncate">{statusInfo.label}</p>
                      </div>
                      <Badge variant="outline" className={`text-[10.5px] font-bold px-2 py-0 border tabular-nums ${statusInfo.color}`}>
                        {ordensStatus.length}
                      </Badge>
                    </div>

                    <div className="space-y-2.5">
                      {ordensStatus.map((ordem, index) => {
                        const custoPecas = Number.isFinite(Number(ordem.custoPecas)) ? Number(ordem.custoPecas) : 0;
                        const maoDeObra = Number.isFinite(Number(ordem.maoDeObra)) ? Number(ordem.maoDeObra) : 0;
                        const lucroOS = Number.isFinite(Number(ordem.lucro)) ? Number(ordem.lucro) : 0;
                        const precoVenda = Number.isFinite(Number(ordem.precoVenda)) ? Number(ordem.precoVenda) : 0;
                        const valorTotalOS = precoVenda > 0 ? precoVenda : custoPecas + maoDeObra;
                        const pecasCount = Array.isArray(ordem.pecasUtilizadas) ? ordem.pecasUtilizadas.length : 0;
                        const prioridadeInfo = PRIORIDADE_MAP[ordem.prioridade] || PRIORIDADE_MAP.normal;
                        const aparelhoLabel = [ordem.aparelhoMarca, ordem.aparelhoModelo].filter(Boolean).join(' ');
                        return (
                        <Draggable key={ordem.id} draggableId={`ordem-${ordem.id}`} index={index}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              style={provided.draggableProps.style}
                              className={`relative z-0 bg-slate-950/70 backdrop-blur-sm rounded-2xl p-3 border transition-all overflow-visible transform-gpu ${
                                snapshot.isDragging
                                  ? 'border-blue-500 shadow-lg ring-2 ring-blue-500/40 scale-[1.01]'
                                  : 'border-white/10 hover:border-white/20'
                              } cursor-move`}
                            >
                              <div className="flex gap-2 items-start">
                                <div {...provided.dragHandleProps} className="flex-shrink-0 pt-0.5 text-slate-500 hover:text-blue-400">
                                  <GripVertical className="w-4 h-4" />
                                </div>

                                <div className="flex-1 min-w-0 space-y-2">
                                  {/* Linha superior: Cliente + #ID + Valor em pílula */}
                                  <div className="flex justify-between items-start gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-mono text-[10px] font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded-md shrink-0">
                                          #{ordem.numeroOS}
                                        </span>
                                        <p className="text-xs sm:text-sm font-bold text-white truncate">{ordem.clienteNome}</p>
                                      </div>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                        {aparelhoLabel && (
                                          <span className="text-[11px] font-medium text-slate-300 truncate max-w-full">
                                            {aparelhoLabel}
                                          </span>
                                        )}
                                        <Badge className={`text-[9.5px] px-1.5 py-0 leading-4 ${prioridadeInfo.color}`} variant="secondary">
                                          {prioridadeInfo.label}
                                        </Badge>
                                        {ordem.tecnicoNome && (
                                          <span className="text-[10px] font-medium text-blue-300 bg-blue-500/10 border border-blue-500/25 px-1.5 py-0 rounded-md truncate max-w-[120px]">
                                            {ordem.tecnicoNome}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 text-xs font-extrabold tabular-nums">
                                      R$ {valorTotalOS.toFixed(0)}
                                    </span>
                                  </div>

                                  {ordem.defeito && (
                                    <p className="text-[11.5px] text-slate-300 line-clamp-2 leading-snug">{ordem.defeito}</p>
                                  )}

                                  {/* Resumo financeiro compacto em 1 linha */}
                                  <div className="flex items-center justify-between gap-2 bg-slate-900/70 border border-white/10 px-2.5 py-1.5 rounded-xl text-[10.5px] tabular-nums">
                                    <span className="text-slate-400">
                                      Peç <b className="text-slate-200">{custoPecas.toFixed(0)}</b>
                                    </span>
                                    <span className="text-slate-400">
                                      MO <b className="text-slate-200">{maoDeObra.toFixed(0)}</b>
                                    </span>
                                    <span className={lucroOS >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                      Lucro R$ {lucroOS.toFixed(0)}
                                    </span>
                                  </div>

                                  {pecasCount > 0 && (
                                    <div className="text-[10px] px-2 py-1 bg-blue-500/10 border border-blue-500/25 rounded-lg text-blue-300 font-semibold">
                                      {pecasCount} peça(s) vinculada(s)
                                    </div>
                                  )}

                                  <div className="flex gap-1 pt-1 border-t border-white/10">
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20" onClick={() => openWhatsApp(ordem.clienteNome, ordem.numeroOS.toString())} title="WhatsApp" aria-label="Enviar mensagem no WhatsApp">
                                      <MessageCircle className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-slate-300 hover:text-white" onClick={() => handleGerarOSTermica(ordem)} title="Imprimir OS (Térmica)" aria-label="Imprimir OS Térmica">
                                      <Printer className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-blue-400 hover:text-blue-300" onClick={() => handleGerarOSA4(ordem)} title="Imprimir OS (A4)" aria-label="Imprimir OS A4">
                                      <FileText className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-amber-400 hover:text-amber-300" onClick={() => handleGerarTermoRetirada(ordem)} title="Termo de Retirada" aria-label="Gerar Termo de Retirada">
                                      <FileCheck className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-slate-300 hover:text-white" onClick={() => handleEdit(ordem)} title="Editar OS" aria-label="Editar OS">
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="flex-1 h-8 p-0 rounded-xl bg-rose-500/10 border-rose-500/25 text-rose-400 hover:bg-rose-500/20" onClick={() => handleDelete(ordem.id)} title="Excluir OS" aria-label="Excluir OS">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </Draggable>
                        );
                      })}
                      {provided.placeholder}
                      {ordensStatus.length === 0 && (
                        <p className="text-center text-slate-400 text-xs py-6">
                          Nenhuma OS nesta etapa
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </StrictModeDroppable>
            );
          })}
        </div>

        {/* Lista de Entregues (Abaixo do Kanban) */}
        <div
          id="kanban-col-entregue"
          className={`${mobileStatusTab === 'entregue' ? 'block' : 'hidden'} md:block mt-4 md:mt-6`}
        >
          <div className="flex items-center gap-2 mb-3">
            <span className="text-lg">🎉</span>
            <h3 className="text-sm sm:text-base font-bold text-white">Entregues / Finalizados</h3>
            <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10.5px] font-bold px-2 py-0 tabular-nums">
              {ordensEntregues.length}
            </Badge>
          </div>
          
          <StrictModeDroppable 
           droppableId="entregue" 
           type="ORDEN" 
           isDropDisabled={false}
           isCombineEnabled={false}
           ignoreContainerClipping={false}
          >

            {(provided, snapshot) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className={`bg-slate-900/60 backdrop-blur-xl rounded-2xl p-3 sm:p-4 border transition-all min-h-[90px] overflow-visible ${
                  snapshot.isDraggingOver ? 'border-emerald-500/70 bg-emerald-500/10' : 'border-white/10'
                }`}
              >
                <div className="space-y-2">
                  {ordensEntregues.map((ordem, index) => {
                    const lucroEntregue = Number.isFinite(Number(ordem.lucro)) ? Number(ordem.lucro) : 0;
                    const dataObj = ordem.dataEntrada ? new Date(ordem.dataEntrada) : null;
                    const dataFormatada = dataObj && !Number.isNaN(dataObj.getTime()) ? dataObj.toLocaleDateString('pt-BR') : '—';
                    return (
                    <Draggable key={ordem.id} draggableId={`ordem-${ordem.id}`} index={index}>
                      {(provided, snapshot) => (
                        <div
                          ref={provided.innerRef}
                          {...provided.draggableProps}
                          style={provided.draggableProps.style}
                          className={`relative z-0 bg-slate-950/70 backdrop-blur-sm rounded-2xl p-3 border transition-all flex flex-col sm:flex-row sm:items-center gap-3 overflow-visible transform-gpu ${
                            snapshot.isDragging
                              ? 'border-emerald-500 shadow-lg ring-2 ring-emerald-500/40 scale-[1.01]'
                              : 'border-white/10 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-2.5 flex-1 min-w-0">
                            <div {...provided.dragHandleProps} className="flex-shrink-0 text-slate-500 cursor-move pt-0.5 sm:pt-0">
                              <GripVertical className="w-4 h-4" />
                            </div>

                            <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-4 gap-2 sm:gap-3 items-center">
                              <div className="flex items-center justify-between sm:block gap-2">
                                <span className="font-mono text-[11px] font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded-md">
                                  #{ordem.numeroOS}
                                </span>
                                <p className="text-[11px] text-slate-400 sm:mt-0.5">{dataFormatada}</p>
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-xs sm:text-sm text-white truncate">{ordem.clienteNome}</p>
                                <p className="text-[11px] text-slate-400 truncate">{ordem.aparelhoMarca} {ordem.aparelhoModelo}</p>
                              </div>
                              <div className="text-xs text-slate-300 line-clamp-1">
                                {ordem.defeito}
                              </div>
                              <div className="flex sm:justify-start justify-between items-center gap-2">
                                <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10.5px] font-bold tabular-nums">
                                  Lucro: R$ {lucroEntregue.toFixed(2)}
                                </Badge>
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-1.5 justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-white/10 shrink-0">
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20" onClick={() => openWhatsApp(ordem.clienteNome, ordem.numeroOS.toString())} title="WhatsApp" aria-label="Enviar mensagem no WhatsApp">
                              <MessageCircle className="w-3.5 h-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-slate-300 hover:text-white" onClick={() => handleGerarOSTermica(ordem)} title="Imprimir OS (Térmica)" aria-label="Imprimir OS Térmica">
                              <Printer className="w-3.5 h-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-blue-400 hover:text-blue-300" onClick={() => handleGerarOSA4(ordem)} title="Imprimir OS (A4)" aria-label="Imprimir OS A4">
                              <FileText className="w-3.5 h-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-amber-400 hover:text-amber-300" onClick={() => handleGerarTermoRetirada(ordem)} title="Termo de Retirada" aria-label="Gerar Termo de Retirada">
                              <FileCheck className="w-3.5 h-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-slate-800/80 border-white/10 text-slate-300 hover:text-white" onClick={() => handleEdit(ordem)} title="Editar OS" aria-label="Editar OS">
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-xl bg-rose-500/10 border-rose-500/25 text-rose-400 hover:bg-rose-500/20" onClick={() => handleDelete(ordem.id)} title="Excluir OS" aria-label="Excluir OS">
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </Draggable>
                    );
                  })}
                  {provided.placeholder}
                </div>
                {ordensEntregues.length === 0 && (
                  <p className="text-center text-slate-400 text-xs sm:text-sm py-4">Arraste OS finalizadas para cá</p>
                )}
              </div>
            )}
          </StrictModeDroppable>
        </div>
      </DragDropContext>

      {ordensFiltradas.length === 0 && !showForm && (
        <GlassCard className="p-8 text-center text-gray-500 rounded-3xl">
          <p>Nenhuma ordem de serviço encontrada</p>
        </GlassCard>
      )}
    </div>
  );
}
