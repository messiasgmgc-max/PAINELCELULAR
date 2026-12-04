'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  ShoppingBag, 
  Package, 
  User, 
  DollarSign, 
  Calendar, 
  CreditCard, 
  CheckCircle2, 
  FileText, 
  Sparkles,
  TrendingUp,
  AlertCircle,
  MessageCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabaseClient';
import { toast } from 'sonner';
import { cn, getAparelhoCodigo, parseMonetaryValue, obterDataHoraVenda } from '@/lib/utils';
import { Aparelho } from '@/lib/db/types';
import { CompradorAutocomplete } from '@/components/CompradorAutocomplete';
import { useCompradores } from '@/hooks/useCompradores';
import { useAuth } from '@/hooks/useAuth';
import { logVenda, logEstoque } from '@/lib/logger';
import { estaNoEstoque, patchRestauracao, patchSaida } from '@/lib/estoque/ciclo';
import type { OrigemMovimentacao, PatchCiclo, TipoMovimentacao } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import { registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { custoEfetivo } from '@/lib/estoque/precificacao';

interface MarcarVendidoModalProps {
  isOpen: boolean;
  onClose: () => void;
  aparelho: Aparelho | null;
  lojaId: string | null;
  tipoInicial?: 'atacado' | 'varejo';
  onSuccess: () => Promise<void>;
}

const FORMAS_PAGAMENTO = [
  { id: 'pix', label: 'PIX' },
  { id: 'dinheiro', label: 'Dinheiro' },
  { id: 'cartao_credito', label: 'Cartão de Crédito' },
  { id: 'cartao_debito', label: 'Cartão de Débito' },
  { id: 'fiado', label: 'A Prazo / Fiado' },
  { id: 'troca', label: 'Troca / Base de Troca' },
];

export function MarcarVendidoModal({
  isOpen,
  onClose,
  aparelho,
  lojaId,
  tipoInicial = 'atacado',
  onSuccess,
}: MarcarVendidoModalProps) {
  const [tipoVenda, setTipoVenda] = useState<'atacado' | 'varejo' | 'manutencao' | 'perda'>('atacado');
  const [comprador, setComprador] = useState('');
  const [compradorTelefone, setCompradorTelefone] = useState('');
  const [valorVenda, setValorVenda] = useState<string>('');
  const [metodoPgto, setMetodoPgto] = useState<string>('pix');
  const [dataVenda, setDataVenda] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [dataVencimento, setDataVencimento] = useState<string>('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [dadosPendente, setDadosPendente] = useState(false);
  const { usuario } = useAuth();

  // Hook de compradores frequentes (banco de dados)
  const { compradores, buscarCompradores, upsertComprador } = useCompradores(lojaId);

  // Preenche dados padrão ao abrir para um aparelho
  useEffect(() => {
    if (isOpen && aparelho) {
      const tipo = tipoInicial || 'varejo';
      setTipoVenda(tipo);
      
      const precoPadrao = tipo === 'atacado' 
        ? ((aparelho as any).precoAtacado || (aparelho as any).preco_atacado || aparelho.preco || 0)
        : (aparelho.preco || 0);

      setValorVenda(precoPadrao > 0 ? String(precoPadrao) : '');
      const compInicial = aparelho.cliente || '';
      setComprador(compInicial);
      const matchComp = compradores.find(c => c.nome.trim().toLowerCase() === compInicial.trim().toLowerCase());
      setCompradorTelefone(matchComp?.telefone || '');
      setObservacoes('');
      setDataVenda(new Date().toISOString().split('T')[0]);
      setMetodoPgto('pix');
    }
  }, [isOpen, aparelho, tipoInicial, compradores]);

  const handleCompradorChange = (novoNome: string) => {
    setComprador(novoNome);
    if (!novoNome.trim()) {
      setCompradorTelefone('');
      return;
    }
    const matchComp = compradores.find(c => c.nome.trim().toLowerCase() === novoNome.trim().toLowerCase());
    if (matchComp?.telefone) {
      setCompradorTelefone(matchComp.telefone);
    }
  };

  // Atualiza preço sugerido ao mudar tipo de venda
  const handleTipoVendaChange = (novoTipo: 'atacado' | 'varejo' | 'manutencao' | 'perda') => {
    setTipoVenda(novoTipo);
    if (!aparelho) return;

    if (novoTipo === 'atacado') {
      const precoAtac = (aparelho as any).precoAtacado || aparelho.preco || 0;
      setValorVenda(precoAtac > 0 ? String(precoAtac) : '');
    } else if (novoTipo === 'varejo') {
      setValorVenda(aparelho.preco > 0 ? String(aparelho.preco) : '');
    } else if (novoTipo === 'manutencao' || novoTipo === 'perda') {
      setValorVenda('0');
    }
  };

  const custoNum = custoEfetivo(aparelho);
  const valorVendaNum = parseMonetaryValue(valorVenda);
  const lucroNum = valorVendaNum - custoNum;
  const margemPercent = custoNum > 0 ? ((lucroNum / custoNum) * 100).toFixed(1) : '100';

  if (!isOpen || !aparelho) return null;

  const handleConfirmarVenda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aparelho) return;

    const isVendaRapida = tipoVenda === 'varejo' && dadosPendente;

    if (!comprador.trim() && !isVendaRapida) {
      toast.error(tipoVenda === 'atacado' ? 'Informe o nome do comprador/lojista (ex: "Junior").' : 'Informe o nome do cliente.');
      return;
    }

    setSalvando(true);
    const toastId = toast.loading('Registrando saída/venda do aparelho...');

    try {
      const compradorFinal = comprador.trim() || (tipoVenda === 'atacado' ? 'Lojista / Revenda' : 'Cliente Balcão');
      const dataIso = obterDataHoraVenda(dataVenda);
      const isFiado = metodoPgto === 'fiado';
      const dataVencIso = (isFiado && dataVencimento) ? obterDataHoraVenda(dataVencimento) : undefined;

      // Monta tag estruturada de baixa no estoque
      const obsBaixa = [
        `BAIXA_ESTOQUE:${dataIso}:Venda ${tipoVenda.toUpperCase()} para ${compradorFinal} por R$ ${valorVendaNum.toFixed(2)} | Custo: R$ ${custoNum.toFixed(2)} | Lucro: R$ ${lucroNum.toFixed(2)} | Pgto: ${metodoPgto}`,
        observacoes ? `Obs: ${observacoes.trim()}` : '',
        `ID: ${getAparelhoCodigo(aparelho)}`,
        aparelho.imei ? `IMEI: ${aparelho.imei}` : ''
      ].filter(Boolean).join(' | ');

      // 1. Tira o aparelho do estoque pelo módulo de ciclo de vida (grava a movimentação).
      // A condição física não é tocada: 'vendido' vai só em status.
      const dataVendaDate = new Date(dataIso);
      const dataSaida = Number.isNaN(dataVendaDate.getTime()) ? new Date() : dataVendaDate;
      const camposDaVenda = { cliente: compradorFinal, observacoes: obsBaixa };

      let patchAparelho: PatchCiclo;
      let tipoMovimentacao: TipoMovimentacao;
      let origemMovimentacao: OrigemMovimentacao;
      if (tipoVenda === 'manutencao') {
        // Continua sendo da loja: sem ativo=false e sem data_saida.
        patchAparelho = { status: 'manutencao', ...camposDaVenda };
        tipoMovimentacao = 'saida';
        origemMovimentacao = 'manutencao';
      } else if (tipoVenda === 'perda') {
        patchAparelho = { ...patchSaida('baixado', 'perda', dataSaida), ...camposDaVenda };
        tipoMovimentacao = 'baixa';
        origemMovimentacao = 'manual';
      } else {
        patchAparelho = { ...patchSaida('vendido', 'venda', dataSaida), ...camposDaVenda };
        tipoMovimentacao = 'venda';
        origemMovimentacao = tipoVenda === 'atacado' ? 'atacado' : 'venda';
      }

      // Venda (varejo/atacado) grava venda e baixa juntas no banco, mais abaixo.
      const ehVenda = tipoVenda === 'varejo' || tipoVenda === 'atacado';
      const resultadoEstoque = ehVenda ? null : await aplicarMudancaEstoque(supabase, {
        ids: [aparelho.id],
        patch: patchAparelho,
        tipo: tipoMovimentacao,
        origem: origemMovimentacao,
        lojaId: lojaId || usuario?.lojaId || null,
        usuarioId: usuario?.id,
        usuarioNome: usuario?.nome,
        observacao: `Saída ${tipoVenda.toUpperCase()} para ${compradorFinal}`,
        filtroElegivel: estaNoEstoque,
      });

      if (resultadoEstoque && resultadoEstoque.afetados === 0) {
        throw new Error('este aparelho não está mais no estoque (já foi vendido ou baixado). Atualize a lista.');
      }
      if (resultadoEstoque && !resultadoEstoque.auditoriaRegistrada) {
        toast.warning('Saída registrada, mas a movimentação não foi gravada no histórico do estoque.', { duration: 8000 });
      }

      const isDadosPendente = tipoVenda === 'varejo' && (
        dadosPendente || 
        !comprador.trim() || 
        comprador.toLowerCase().includes('cliente final') || 
        comprador.toLowerCase().includes('cliente balcão') || 
        comprador.toLowerCase().includes('pendente')
      );

      // 2. Insere registro na tabela 'vendas' para alimentar relatórios e gráficos
      const payloadVenda: any = {
        clienteNome: compradorFinal,
        vendedor: 'Sistema',
        tipoEntrega: tipoVenda === 'atacado' ? 'Atacado / Lojista' : 'Varejo',
        valor: valorVendaNum,
        custo: custoNum,
        lucro: lucroNum,
        percentualLucro: parseFloat(margemPercent) || 0,
        dataPagamento: dataIso,
        dataVencimento: dataVencIso,
        status: isFiado ? 'pendente' : 'pago',
        metodo: metodoPgto,
        saldoDevedor: isFiado ? valorVendaNum : 0,
        valorPago: isFiado ? 0 : valorVendaNum,
        historicoAbatimentos: [],
        descricao: `Venda ${tipoVenda.toUpperCase()} - ${aparelho.marca} ${aparelho.modelo} (${aparelho.capacidade || ''} ${aparelho.cor || ''})`,
        garantia: tipoVenda === 'atacado' ? 'Garantia de Atacado (Teste)' : '90 dias',
        descontoTotal: 0,
        taxa_cartao: 0,
        dados_cliente_pendente: isDadosPendente,
        itens: [
          {
            id: Date.now().toString(),
            aparelhoId: aparelho.id,
            // Estado físico antes da venda, para um estorno devolver o aparelho como estava.
            condicaoOriginal: aparelho.condicao,
            descricao: `${aparelho.marca} ${aparelho.modelo} - ${aparelho.capacidade || ''} ${aparelho.cor || ''} (IMEI/ID: ${aparelho.imei || getAparelhoCodigo(aparelho)})`,
            quantidade: 1,
            valorInterno: custoNum,
            valorExibir: valorVendaNum,
            desconto: 0,
            tipoDesconto: 'R$',
            total: valorVendaNum,
            observacao: observacoes || `Vendido em ${tipoVenda}`,
          },
        ],
        pagamentos: [
          {
            id: Date.now().toString(),
            metodo: metodoPgto,
            valor: isFiado ? 0 : valorVendaNum,
            parcelas: 1,
          },
        ],
        loja_id: lojaId || null,
        lojaId: lojaId || null,
      };

      if (ehVenda) {
        await registrarVendaAtomica(supabase, {
          venda: { ...payloadVenda, loja_id: payloadVenda.loja_id || usuario?.lojaId || null },
          aparelhoIds: [aparelho.id],
          camposAparelho: { [aparelho.id]: camposDaVenda },
          origem: tipoVenda === 'atacado' ? 'atacado' : 'venda',
          usuarioId: usuario?.id || null,
          usuarioNome: usuario?.nome || null,
          observacao: `Venda ${tipoVenda.toUpperCase()} para ${compradorFinal}`,
        });
      } else {
        let { error: errVenda } = await supabase.from('vendas').insert([payloadVenda]);
        if (errVenda) {
          console.warn('Tentando inserção de venda em formato compatível com o schema:', errVenda);
          const {
            lojaId: _lid,
            saldoDevedor: _sd,
            valorPago: _vp,
            dataVencimento: _dv,
            taxaJurosMensal: _tjm,
            valorJuros: _vj,
            historicoAbatimentos: _ha,
            ...payloadCompativel
          } = payloadVenda;

          const resFallback = await supabase.from('vendas').insert([payloadCompativel]);
          if (resFallback.error) {
            console.error('Falha no fallback de inserção na tabela vendas:', resFallback.error);
            // Sem a venda, a saída não tem lastro: o aparelho volta como estava.
            const reversao = await aplicarMudancaEstoque(supabase, {
              ids: [aparelho.id],
              loteId: resultadoEstoque?.loteId,
              patch: {
                ...patchRestauracao(),
                status: aparelho.status === 'manutencao' ? 'manutencao' : 'disponivel',
                cliente: aparelho.cliente ?? null,
                observacoes: aparelho.observacoes ?? null,
              },
              tipo: 'restauracao',
              origem: origemMovimentacao,
              lojaId: lojaId || usuario?.lojaId || null,
              usuarioId: usuario?.id,
              usuarioNome: usuario?.nome,
              observacao: 'Venda não gravada: saída desfeita.',
            }).catch((erroReversao) => {
              console.error('Falha ao desfazer a saída sem venda:', erroReversao);
              return null;
            });
            throw new Error(
              `a venda não foi gravada (${resFallback.error.message}). ` +
                (reversao && reversao.afetados > 0 ? 'O aparelho continua no estoque.' : 'Confira o aparelho no estoque.')
            );
          }
        }
      }

      // Salva no banco de dados para autocomplete futuro apenas se for nome preenchido e não genérico
      if (comprador.trim() && !['cliente balcão', 'cliente final', 'venda varejo', 'lojista / revenda', 'pendente'].includes(comprador.trim().toLowerCase())) {
        await upsertComprador(compradorFinal, tipoVenda === 'atacado' ? 'lojista' : 'cliente');
      }

      // Grava logs de auditoria com os valores numéricos e status corretos
      logVenda({
        clienteNome: compradorFinal,
        valorTotal: valorVendaNum,
        tipoVenda,
        formaPagamento: metodoPgto,
        itensCount: 1,
      }, usuario, lojaId);

      logEstoque({
        id: aparelho.id,
        modelo: aparelho.modelo,
        marca: aparelho.marca,
        imei: aparelho.imei,
        status: tipoVenda === 'manutencao' ? 'manutencao' : 'vendido',
        precoVenda: valorVendaNum,
        comprador: compradorFinal,
      }, tipoVenda === 'manutencao' ? 'Envio para Manutenção' : 'Saída de Estoque / Venda', usuario, lojaId);

      toast.success(`🎉 Venda de ${aparelho.modelo} registrada com sucesso para ${compradorFinal}!`, { id: toastId, duration: 5000 });

      // Se for venda de atacado, notifica o lojista automaticamente no WhatsApp com itens e saldo devedor
      if (tipoVenda === 'atacado') {
        try {
          fetch('/api/atacado/notificar-venda', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lojaId: lojaId || null,
              compradorNome: compradorFinal,
              compradorTelefone: compradorTelefone || undefined,
              itens: [
                {
                  modelo: aparelho.modelo,
                  capacidade: aparelho.capacidade,
                  cor: aparelho.cor,
                  imei: aparelho.imei,
                  codigo: getAparelhoCodigo(aparelho),
                  valor: valorVendaNum,
                },
              ],
              valorTotal: valorVendaNum,
              formaPagamento: metodoPgto,
              dataVencimento: dataVencIso,
            }),
          })
            .then(async (r) => {
              const j = await r.json();
              if (j.enviado) {
                toast.success(`📲 Comprovante e saldo devedor enviados no WhatsApp de ${compradorFinal}!`, { duration: 6000 });
              }
            })
            .catch((eW) => console.warn('Aviso notificação WhatsApp atacado:', eW));
        } catch (eW) {
          console.warn('Aviso disparo WhatsApp atacado:', eW);
        }
      }

      await onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Erro ao registrar venda:', err);
      toast.error(`Erro ao registrar venda: ${err.message || 'Falha no banco de dados'}`, { id: toastId });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-4 sm:p-6 shadow-2xl space-y-4 text-white max-h-[92dvh] overflow-y-auto my-auto">
        
        {/* CABEÇALHO */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold border border-emerald-500/30">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg text-white">Marcar como Vendido / Baixa</h3>
              <p className="text-xs text-slate-400">
                Registre o comprador e os detalhes financeiros da saída
              </p>
            </div>
          </div>

          <button onClick={onClose} className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* RESUMO DO APARELHO */}
        <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-white flex items-center gap-2">
              <span>{aparelho.marca} {aparelho.modelo}</span>
              {aparelho.capacidade && <span className="text-xs text-slate-400 font-normal">({aparelho.capacidade})</span>}
            </span>
            <Badge variant="outline" className="text-[10px] bg-slate-900 border-slate-700 text-slate-300">
              ID: {getAparelhoCodigo(aparelho)}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            {aparelho.cor && <span>Cor: <strong className="text-slate-200">{aparelho.cor}</strong></span>}
            {aparelho.imei && <span>· IMEI: <strong className="text-slate-200">{aparelho.imei}</strong></span>}
            <span>· Custo: <strong className="text-slate-200">R$ {custoNum.toFixed(2).replace('.', ',')}</strong></span>
          </div>
        </div>

        <form onSubmit={handleConfirmarVenda} className="space-y-4 pt-1">
          
          {/* SELETOR DO TIPO DE SAÍDA */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">Tipo de Saída / Venda *</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleTipoVendaChange('atacado')}
                className={cn(
                  "p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer",
                  tipoVenda === 'atacado'
                    ? "bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-950/30"
                    : "bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800"
                )}
              >
                <Package className="w-4 h-4" /> Venda Atacado (Lojista)
              </button>

              <button
                type="button"
                onClick={() => handleTipoVendaChange('varejo')}
                className={cn(
                  "p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer",
                  tipoVenda === 'varejo'
                    ? "bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-950/30"
                    : "bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800"
                )}
              >
                <User className="w-4 h-4" /> Venda Varejo (Cliente)
              </button>
            </div>
          </div>

          {/* COMPRADOR / DESTINATÁRIO */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-300">
                {tipoVenda === 'atacado' ? (
                  'Nome do Lojista / Comprador *'
                ) : dadosPendente ? (
                  <span className="flex items-center gap-1.5 text-amber-400">
                    <Sparkles className="w-3.5 h-3.5" /> Nome do Cliente (Opcional - Venda Rápida)
                  </span>
                ) : (
                  'Nome do Cliente / Comprador *'
                )}
              </label>
              <span className="text-[10px] text-cyan-400 font-medium">💡 Busca inteligente salva no banco</span>
            </div>

            <CompradorAutocomplete
              value={comprador}
              onChange={handleCompradorChange}
              compradores={compradores}
              onBuscar={(termo) => buscarCompradores(termo, tipoVenda === 'atacado' ? 'lojista' : undefined)}
              tipo={tipoVenda === 'atacado' ? 'lojista' : 'todos'}
              placeholder={
                tipoVenda === 'atacado'
                  ? 'Buscar lojista ou digitar novo (ex: Junior, Tech Cell...)'
                  : dadosPendente
                  ? 'Opcional (se vazio, registra como "Cliente Balcão")'
                  : 'Buscar cliente ou digitar novo nome...'
              }
              required={tipoVenda === 'atacado' || (tipoVenda === 'varejo' && !dadosPendente)}
            />

            {tipoVenda === 'atacado' && (
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                    WhatsApp do Lojista (Comprovante e Saldo)
                  </label>
                  <span className="text-[10px] text-emerald-400 font-medium">📲 Notificação automática</span>
                </div>
                <input
                  type="text"
                  placeholder="(31) 99999-9999 ou +1 (305) 123-4567"
                  value={compradorTelefone}
                  onChange={(e) => setCompradorTelefone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 outline-none font-mono"
                />
              </div>
            )}

            {tipoVenda === 'varejo' && (
              <label className={cn(
                "flex items-center gap-2.5 p-2 rounded-xl border text-xs font-medium cursor-pointer transition-all mt-1",
                dadosPendente 
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-300 shadow-sm" 
                  : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-300"
              )}>
                <input
                  type="checkbox"
                  checked={dadosPendente}
                  onChange={(e) => setDadosPendente(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-700 text-amber-500 focus:ring-amber-500 cursor-pointer shrink-0"
                />
                <div className="flex flex-col leading-tight">
                  <span className="font-bold text-amber-300 flex items-center gap-1">
                    ⚡ Venda Rápida de Balcão
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Não exige nome da cliente agora. Registra como "Cliente Balcão" e permite emitir recibo ou preencher dados depois.
                  </span>
                </div>
              </label>
            )}
          </div>

          {/* VALOR DA VENDA E FORMA DE PAGAMENTO */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300">Valor Negociado (R$) *</label>
              <input
                type="text"
                placeholder="0,00"
                value={valorVenda}
                onChange={(e) => setValorVenda(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white font-bold font-mono placeholder:text-slate-500 focus:border-emerald-500 outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300">Forma de Pagamento</label>
              <select
                value={metodoPgto}
                onChange={(e) => setMetodoPgto(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500 cursor-pointer"
              >
                {FORMAS_PAGAMENTO.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* PREVISÃO DE PAGAMENTO / VENCIMENTO SE FOR FIADO */}
          {metodoPgto === 'fiado' && (
            <div className="space-y-1 bg-amber-500/10 border border-amber-500/30 p-2.5 rounded-2xl">
              <label className="text-xs font-bold text-amber-400">
                📅 Data Prevista de Pagamento / Vencimento
              </label>
              <input
                type="date"
                value={dataVencimento}
                onChange={(e) => setDataVencimento(e.target.value)}
                className="w-full bg-slate-950 border border-amber-500/40 rounded-xl px-3 py-2 text-xs text-amber-300 font-bold outline-none focus:border-amber-400"
              />
              <p className="text-[10px] text-slate-400">
                Utilizada para sinalizar fiados em atraso e calcular juros no extrato de cobrança.
              </p>
            </div>
          )}

          {/* CARD DE LUCRO EM TEMPO REAL */}
          <div className="p-3 bg-slate-950/80 rounded-2xl border border-slate-800 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <TrendingUp className={cn("w-4 h-4", lucroNum >= 0 ? "text-emerald-400" : "text-rose-400")} />
              <span className="text-slate-400 font-semibold">Lucro Estimado:</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={cn("font-mono font-bold text-sm", lucroNum >= 0 ? "text-emerald-400" : "text-rose-400")}>
                R$ {lucroNum.toFixed(2).replace('.', ',')}
              </span>
              <Badge className={cn("text-[10px]", lucroNum >= 0 ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" : "bg-rose-500/20 text-rose-300 border-rose-500/30")}>
                {margemPercent}% margem
              </Badge>
            </div>
          </div>

          {/* DATA E OBSERVAÇÕES */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300">Data da Venda</label>
              <input
                type="date"
                value={dataVenda}
                onChange={(e) => setDataVenda(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300">Observação / Garantia</label>
              <input
                type="text"
                placeholder="Ex: Garantia 30 dias, motoboy..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* BOTÕES DE AÇÃO */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cancelar
            </Button>

            <Button
              type="submit"
              disabled={salvando}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs gap-2 px-5 py-2.5 rounded-xl shadow-lg shadow-emerald-950/40 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" /> Confirmar Venda ({tipoVenda === 'atacado' ? 'Atacado' : 'Varejo'})
            </Button>
          </div>

        </form>

      </div>
    </div>
  );
}
