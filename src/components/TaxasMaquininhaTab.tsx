'use client';

import { useEffect, useMemo, useState } from 'react';
import { 
  Plus, 
  Trash2, 
  Save, 
  Percent, 
  Calculator, 
  Search, 
  TrendingUp, 
  CreditCard, 
  ArrowRightLeft, 
  Edit, 
  X,
  BadgeCheck,
  RotateCcw,
  Eye,
  EyeOff,
  Download,
  MessageCircle,
  Copy,
  Check
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import toast from 'react-hot-toast';

interface LinhaTaxa {
  parcelas: number; // 0 = Débito, 1..24 = Crédito 1x..24x
  label: string;
  taxaBaseMaster: string;
  taxaBaseElo: string;
  taxaClienteMaster: string;
  taxaClienteElo: string;
}

const criarLinhasPadrao = (maxParcelas: number = 24): LinhaTaxa[] => [
  { parcelas: 0, label: 'Débito', taxaBaseMaster: '', taxaBaseElo: '', taxaClienteMaster: '', taxaClienteElo: '' },
  ...Array.from({ length: Math.max(12, maxParcelas) }, (_, index) => ({
    parcelas: index + 1,
    label: `${index + 1}x`,
    taxaBaseMaster: '',
    taxaBaseElo: '',
    taxaClienteMaster: '',
    taxaClienteElo: '',
  })),
];

export function TaxasMaquininhaTab() {
  const { usuario } = useAuth();
  const [perfis, setPerfis] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [perfilNome, setPerfilNome] = useState('');
  const [editingGrupoNome, setEditingGrupoNome] = useState<string | null>(null);
  
  const [usarTaxasAumentadas, setUsarTaxasAumentadas] = useState(false);

  const [linhas, setLinhas] = useState<LinhaTaxa[]>(criarLinhasPadrao(24));

  // Estados da Calculadora
  const [calcPerfil, setCalcPerfil] = useState('');
  const [calcBandeira, setCalcBandeira] = useState<'master' | 'elo'>('master');
  const [calcValorBase, setCalcValorBase] = useState('');
  
  // Modos de cálculo: 'parcelas' (fixo) ou 'alvo' (busca inteligente)
  const [tipoBusca, setTipoBusca] = useState<'parcelas' | 'alvo'>('parcelas');
  // Visualização avançada (Lojista com Lucro/Custo) vs Modo Cliente (Oculta Margens)
  const [modoAvancado, setModoAvancado] = useState(false);
  
  const [calcParcelaSelecionada, setCalcParcelaSelecionada] = useState('Debito'); // Ex: 'Debito', '1', '2', ..., '24'
  const [calcValorAlvo, setCalcValorAlvo] = useState('');
  const [calcModoAlvo, setCalcModoAlvo] = useState<'parcela' | 'total'>('parcela');
  
  const [calcResultado, setCalcResultado] = useState<any>(null);

  // Persistência das preferências por usuário em localStorage
  const storageKey = usuario?.id ? `phonecenter_taxas_prefs_${usuario.id}` : 'phonecenter_taxas_prefs_default';

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.calcPerfil) setCalcPerfil(parsed.calcPerfil);
        if (parsed.calcBandeira) setCalcBandeira(parsed.calcBandeira);
        if (parsed.calcParcelaSelecionada) setCalcParcelaSelecionada(parsed.calcParcelaSelecionada);
        if (parsed.tipoBusca) setTipoBusca(parsed.tipoBusca);
        // Modo Cliente sempre como padrão de abertura conforme solicitado
      }
    } catch (e) {}
  }, [storageKey]);

  useEffect(() => {
    try {
      const prefs = {
        calcPerfil,
        calcBandeira,
        calcParcelaSelecionada,
        tipoBusca,
      };
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch (e) {}
  }, [calcPerfil, calcBandeira, calcParcelaSelecionada, tipoBusca, storageKey]);

  // Cálculo automático em tempo real com debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      if (calcPerfil && calcValorBase && parseFloat(calcValorBase) > 0) {
        calcularMelhorOpcao();
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [calcPerfil, calcValorBase, calcBandeira, calcParcelaSelecionada, calcValorAlvo, calcModoAlvo, tipoBusca]);

  const { config } = useStoreConfig();
  const lojaIdAtual = usuario?.lojaId || usuario?.id;
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const handleCopyWhatsApp = () => {
    if (!tabelaTodasParcelas || tabelaTodasParcelas.length === 0) {
      toast.error('Digite um valor do produto para copiar a simulação!');
      return;
    }

    const nomeLoja = config?.nomeLoja || 'Phone Center';
    const valorProdStr = parseFloat(calcValorBase || '0').toFixed(2).replace('.', ',');
    const bandeiraStr = calcBandeira === 'master' ? 'Master / Visa' : 'Elo / Hiper / Outras';

    let txt = `*${nomeLoja.toUpperCase()} - TABELA DE PARCELAMENTO*\n`;
    txt += `📱 *Maquininha:* ${calcPerfil} (${bandeiraStr})\n`;
    txt += `💵 *Valor à Vista/Produto:* R$ ${valorProdStr}\n\n`;
    txt += `*OPÇÕES DE PARCELAMENTO:*\n`;

    tabelaTodasParcelas.forEach((row) => {
      const valorTotalStr = row.valorTotalCobrado.toFixed(2).replace('.', ',');
      const valorParcStr = row.valorDaParcela.toFixed(2).replace('.', ',');
      if (row.isDebito) {
        txt += `💵 *Débito:* R$ ${valorTotalStr} (Taxa: ${row.taxaCliente.toFixed(2)}%)\n`;
      } else {
        txt += `💳 *${row.labelExibicao}:* R$ ${valorParcStr}/mês (Total: R$ ${valorTotalStr})\n`;
      }
    });

    txt += `\n_Simulação gerada por ${nomeLoja}_`;

    navigator.clipboard.writeText(txt);
    setCopiedWhatsApp(true);
    setTimeout(() => setCopiedWhatsApp(false), 2500);
    toast.success('📲 Tabela copiada! Cole no WhatsApp do cliente.');
  };

  const handleExportPNG = () => {
    if (!tabelaTodasParcelas || tabelaTodasParcelas.length === 0) {
      toast.error('Digite um valor do produto para gerar a imagem PNG!');
      return;
    }

    const canvas = document.createElement('canvas');
    const width = 840;
    const headerHeight = 140;
    const rowHeight = 42;
    const tableHeaderHeight = 45;
    const padding = 32;
    const showAdvancedCols = modoAvancado;

    const totalRows = tabelaTodasParcelas.length;
    const totalHeight = headerHeight + tableHeaderHeight + (totalRows * rowHeight) + (padding * 2) + 50;

    canvas.width = width * 2;
    canvas.height = totalHeight * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(2, 2);

    // Background Gradient (Sleek Dark Theme)
    const bgGradient = ctx.createLinearGradient(0, 0, 0, totalHeight);
    bgGradient.addColorStop(0, '#0f172a');
    bgGradient.addColorStop(1, '#020617');
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, totalHeight);

    // Store Header Info
    const nomeLoja = (config?.nomeLoja || 'PHONE CENTER').toUpperCase();
    const valorProdStr = parseFloat(calcValorBase || '0').toFixed(2).replace('.', ',');
    const bandeiraStr = calcBandeira === 'master' ? 'Master / Visa' : 'Elo / Hiper';

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(nomeLoja, padding, padding + 24);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`TABELA COMPLETA DE PARCELAMENTO`, padding, padding + 48);

    // Sub-banner info box
    ctx.fillStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(padding, padding + 62, width - (padding * 2), 44, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`Maquininha: ${calcPerfil} (${bandeiraStr})   |   Valor do Produto: R$ ${valorProdStr}`, padding + 16, padding + 89);

    // Table Header Bar
    const tableTop = padding + 122;
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(padding, tableTop, width - (padding * 2), tableHeaderHeight, 10);
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px sans-serif';

    const colX = showAdvancedCols 
      ? [padding + 16, padding + 150, padding + 270, padding + 430, padding + 560, width - padding - 16]
      : [padding + 20, padding + 220, padding + 400, width - padding - 20];

    const colTitles = showAdvancedCols
      ? ['MODALIDADE', 'TAXA CLIENTE', 'VALOR PARCELA', 'TOTAL MÁQUINA', 'CUSTO MÁQ.', 'LUCRO TAXA']
      : ['MODALIDADE', 'TAXA CLIENTE', 'VALOR DA PARCELA', 'TOTAL NA MAQUININHA'];

    colTitles.forEach((title, idx) => {
      ctx.textAlign = (idx === colTitles.length - 1) ? 'right' : 'left';
      ctx.fillText(title, colX[idx], tableTop + 27);
    });

    // Table Rows
    let currentY = tableTop + tableHeaderHeight;

    tabelaTodasParcelas.forEach((row, i) => {
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fillRect(padding, currentY, width - (padding * 2), rowHeight);
      }

      ctx.fillStyle = '#ffffff';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';

      // Modalidade
      const modLabel = row.isDebito ? '💵 DÉBITO' : row.labelExibicao;
      ctx.fillText(modLabel, colX[0], currentY + 26);

      // Taxa Cliente
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`${row.taxaCliente.toFixed(2)}%`, colX[1], currentY + 26);

      // Valor Parcela
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      const parcStr = `R$ ${row.valorDaParcela.toFixed(2).replace('.', ',')}${!row.isDebito ? ' /mês' : ''}`;
      ctx.fillText(parcStr, colX[2], currentY + 26);

      // Total na Maquininha
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#cbd5e1';
      const totalStr = `R$ ${row.valorTotalCobrado.toFixed(2).replace('.', ',')}`;
      if (showAdvancedCols) {
        ctx.fillText(totalStr, colX[3], currentY + 26);

        // Custo Maquina
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`${row.taxaBase.toFixed(2)}%`, colX[4], currentY + 26);

        // Lucro
        ctx.textAlign = 'right';
        ctx.fillStyle = row.lucroTaxa > 0 ? '#4ade80' : '#94a3b8';
        ctx.fillText(`${row.lucroTaxa > 0 ? '+ ' : ''}R$ ${row.lucroTaxa.toFixed(2).replace('.', ',')}`, colX[5], currentY + 26);
      } else {
        ctx.textAlign = 'right';
        ctx.fillText(totalStr, colX[3], currentY + 26);
      }

      currentY += rowHeight;
    });

    // Footer Branding
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = '11px sans-serif';
    ctx.fillText(`Simulação gerada por ${nomeLoja} • ${new Date().toLocaleDateString('pt-BR')}`, width / 2, currentY + 30);

    // Download PNG
    const link = document.createElement('a');
    link.download = `Tabela-Parcelamento-${nomeLoja.replace(/\s+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();

    toast.success('📷 Imagem PNG gerada e baixada com sucesso!');
  };

  const [offlineAt, setOfflineAt] = useState<string | null>(null);

  const carregarPerfis = async () => {
    if (!lojaIdAtual) return;
    setLoading(true);
    setOfflineAt(null);
    try {
      const { data, error } = await supabase
        .from('taxas_maquininha')
        .select('*')
        .eq('loja_id', lojaIdAtual)
        .eq('ativo', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setPerfis(data || []);
      if (data && data.length > 0) {
        localStorage.setItem(`phonecenter_taxas_cache_${lojaIdAtual}`, JSON.stringify({
          updatedAt: new Date().toISOString(),
          data
        }));
      }
    } catch (err) {
      const cachedStr = localStorage.getItem(`phonecenter_taxas_cache_${lojaIdAtual}`);
      if (cachedStr) {
        try {
          const cached = JSON.parse(cachedStr);
          setPerfis(cached.data);
          const date = new Date(cached.updatedAt);
          setOfflineAt(`${date.toLocaleDateString('pt-BR')} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`);
        } catch(e) {}
      } else {
        toast.error("Você está offline e não possui taxas salvas.");
      }
    }
    setLoading(false);
  };

  useEffect(() => { carregarPerfis(); }, [lojaIdAtual]);

  // Load preferences
  useEffect(() => {
    if (!usuario?.id) return;
    try {
      const prefsStr = localStorage.getItem(`phonecenter_taxas_prefs_${usuario.id}`);
      if (prefsStr) {
        const prefs = JSON.parse(prefsStr);
        if (prefs.calcPerfil) setCalcPerfil(prefs.calcPerfil);
        if (prefs.calcBandeira) setCalcBandeira(prefs.calcBandeira);
        if (prefs.calcParcelaSelecionada) setCalcParcelaSelecionada(prefs.calcParcelaSelecionada);
        if (prefs.modoAvancado !== undefined) setModoAvancado(prefs.modoAvancado);
      }
    } catch (e) {}
  }, [usuario?.id]);

  // Save preferences
  useEffect(() => {
    if (!usuario?.id) return;
    try {
      localStorage.setItem(`phonecenter_taxas_prefs_${usuario.id}`, JSON.stringify({
        calcPerfil, calcBandeira, calcParcelaSelecionada, modoAvancado
      }));
    } catch (e) {}
  }, [calcPerfil, calcBandeira, calcParcelaSelecionada, modoAvancado, usuario?.id]);

  // Auto calculate
  useEffect(() => {
    const timer = setTimeout(() => {
      calcularMelhorOpcao();
    }, 400);
    return () => clearTimeout(timer);
  }, [calcPerfil, calcValorBase, calcBandeira, calcParcelaSelecionada, calcModoAlvo, calcValorAlvo, tipoBusca]);

  // Input mask value
  const [displayValorBase, setDisplayValorBase] = useState('');
  useEffect(() => {
    if (calcValorBase && !displayValorBase) {
      setDisplayValorBase((parseFloat(calcValorBase) * 100).toString());
    }
  }, [calcValorBase, displayValorBase]);

  const handleValorChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value.replace(/\D/g, '');
    if (!val) {
      setDisplayValorBase('');
      setCalcValorBase('');
      return;
    }
    setDisplayValorBase(val);
    const floatVal = parseFloat(val) / 100;
    setCalcValorBase(floatVal.toString());
  };

  const perfisAgrupados = useMemo(() => {
    const agrupados = new Map<string, any[]>();
    perfis.forEach((perfil) => {
      const nomeBase = perfil.nome?.split(' | ')[0] || 'Sem nome';
      const lista = agrupados.get(nomeBase) ?? [];
      lista.push(perfil);
      agrupados.set(nomeBase, lista);
    });

    const resultado = Array.from(agrupados.entries()).map(([nome, itens]) => ({
      nome,
      itens: itens.sort((a, b) => {
        const strA = (a.nome?.split(' | ')[1] || '').toLowerCase();
        const strB = (b.nome?.split(' | ')[1] || '').toLowerCase();
        if (strA.includes('débito') || strA.includes('debito')) return -1;
        if (strB.includes('débito') || strB.includes('debito')) return 1;
        const numA = parseInt(strA.replace('x', '') || '0');
        const numB = parseInt(strB.replace('x', '') || '0');
        return numA - numB;
      }),
    }));

    if (resultado.length > 0 && !calcPerfil) setCalcPerfil(resultado[0].nome);
    return resultado;
  }, [perfis, calcPerfil]);

  const podeAdicionar = useMemo(() => perfisAgrupados.length < 3, [perfisAgrupados.length]);

  const atualizarLinha = (index: number, campo: keyof LinhaTaxa, valor: string) => {
    setLinhas((prev) => prev.map((linha, i) => i === index ? { ...linha, [campo]: valor } : linha));
  };

  const adicionarLinha = () => {
    setLinhas((prev) => [
      ...prev, 
      { 
        parcelas: prev.length, 
        label: `${prev.length}x`, 
        taxaBaseMaster: '', 
        taxaBaseElo: '', 
        taxaClienteMaster: '', 
        taxaClienteElo: '' 
      }
    ]);
  };

  const resetarFormulario = () => {
    setPerfilNome('');
    setEditingGrupoNome(null);
    setUsarTaxasAumentadas(false);
    setLinhas(criarLinhasPadrao(24));
    setMostrarFormulario(false);
  };

  const editarPerfil = (grupoNome: string) => {
    const grupo = perfisAgrupados.find(g => g.nome === grupoNome);
    if (!grupo) return;

    setEditingGrupoNome(grupoNome);
    setPerfilNome(grupoNome);

    // Descobre qual a maior parcela salva neste perfil (ex: 21, 24)
    let maiorParcela = 24;
    grupo.itens.forEach((item: any) => {
      const parte = (item.nome?.split(' | ')[1] || '').toLowerCase();
      if (!parte.includes('débito') && !parte.includes('debito')) {
        const num = parseInt(parte.replace('x', '') || '0');
        if (num > maiorParcela) maiorParcela = num;
      }
    });

    const novasLinhas = criarLinhasPadrao(maiorParcela).map((linhaPadrao) => {
      const itemEncontrado = grupo.itens.find((item: any) => {
        const parte = (item.nome?.split(' | ')[1] || '').toLowerCase();
        if (linhaPadrao.parcelas === 0) {
          return parte.includes('débito') || parte.includes('debito') || parte === '0x';
        }
        return parte === `${linhaPadrao.parcelas}x` || parte === `${linhaPadrao.parcelas}`;
      });

      if (itemEncontrado) {
        return {
          ...linhaPadrao,
          taxaBaseMaster: itemEncontrado.taxa_base_master !== null && itemEncontrado.taxa_base_master !== undefined ? String(itemEncontrado.taxa_base_master) : '',
          taxaBaseElo: itemEncontrado.taxa_base_elo !== null && itemEncontrado.taxa_base_elo !== undefined ? String(itemEncontrado.taxa_base_elo) : '',
          taxaClienteMaster: itemEncontrado.taxa_cliente_master !== null && itemEncontrado.taxa_cliente_master !== undefined ? String(itemEncontrado.taxa_cliente_master) : '',
          taxaClienteElo: itemEncontrado.taxa_cliente_elo !== null && itemEncontrado.taxa_cliente_elo !== undefined ? String(itemEncontrado.taxa_cliente_elo) : '',
        };
      }
      return linhaPadrao;
    });

    setLinhas(novasLinhas);

    const temAumentada = grupo.itens.some(
      (i: any) => Number(i.taxa_cliente_master) !== Number(i.taxa_base_master) || Number(i.taxa_cliente_elo) !== Number(i.taxa_base_elo)
    );
    setUsarTaxasAumentadas(temAumentada);
    setMostrarFormulario(true);
  };

  const salvarPerfil = async () => {
    if (!lojaIdAtual) return alert('Erro: Loja não identificada.');
    if (!perfilNome.trim()) return alert('Dê um nome para o perfil.');
    if (!editingGrupoNome && !podeAdicionar) return alert('Máximo de 3 perfis por loja.');

    const preenchidas = linhas.filter((linha) => linha.taxaBaseMaster.trim() !== '');
    if (preenchidas.length === 0) return alert('Preencha pelo menos a taxa Base Master (Débito ou parcelas).');

    // Se estiver editando, desativa o grupo antigo primeiro
    if (editingGrupoNome) {
      const idsAntigos = perfisAgrupados.find(g => g.nome === editingGrupoNome)?.itens.map((i: any) => i.id);
      if (idsAntigos && idsAntigos.length > 0) {
        await supabase.from('taxas_maquininha').update({ ativo: false }).in('id', idsAntigos);
      }
    }

    const inserts = preenchidas.map((linha) => {
      const tBaseMaster = Number(linha.taxaBaseMaster || 0);
      const tBaseElo = linha.taxaBaseElo ? Number(linha.taxaBaseElo) : tBaseMaster;
      const tCliMaster = usarTaxasAumentadas && linha.taxaClienteMaster ? Number(linha.taxaClienteMaster) : tBaseMaster;
      const tCliElo = usarTaxasAumentadas && linha.taxaClienteElo ? Number(linha.taxaClienteElo) : tBaseElo;

      const rotulo = linha.parcelas === 0 ? 'Débito' : `${linha.parcelas}x`;

      return {
        loja_id: lojaIdAtual,
        nome: `${perfilNome.trim()} | ${rotulo}`,
        taxa_base_master: tBaseMaster,
        taxa_base_elo: tBaseElo,
        taxa_cliente_master: tCliMaster,
        taxa_cliente_elo: tCliElo,
        ativo: true,
      };
    });

    const { error } = await supabase.from('taxas_maquininha').insert(inserts);

    if (!error) {
      resetarFormulario();
      await carregarPerfis();
      alert(editingGrupoNome ? 'Perfil de taxas atualizado com sucesso!' : 'Perfil de taxas salvo com sucesso!');
    } else {
      alert(`Erro ao salvar perfil: ${error.message}`);
    }
  };

  const removerPerfil = async (grupoNome: string) => {
    if (!confirm(`Tem certeza que deseja excluir o perfil "${grupoNome}"?`)) return;
    const idsParaRemover = perfisAgrupados.find(g => g.nome === grupoNome)?.itens.map(i => i.id);
    if (!idsParaRemover || idsParaRemover.length === 0) return;
    await supabase.from('taxas_maquininha').update({ ativo: false }).in('id', idsParaRemover);
    await carregarPerfis();
    if (calcPerfil === grupoNome) setCalcPerfil(''); 
    if (editingGrupoNome === grupoNome) resetarFormulario();
  };

  const calcularMelhorOpcao = () => {
    const grupo = perfisAgrupados.find(g => g.nome === calcPerfil);
    if (!grupo || !calcValorBase) return;

    const base = parseFloat(calcValorBase);

    // FUNÇÃO AUXILIAR PARA FAZER A MATEMÁTICA
    const processarItem = (perfil: any) => {
      const parte = (perfil.nome?.split(' | ')[1] || '1x').toLowerCase();
      const isDebito = parte.includes('débito') || parte.includes('debito') || parte === '0x';
      const numParcelas = isDebito ? 1 : (parseInt(parte.replace('x', '')) || 1);
      const labelExibicao = isDebito ? 'Débito À Vista' : `${numParcelas}x`;

      const taxaBase = calcBandeira === 'master' ? Number(perfil.taxa_base_master) : Number(perfil.taxa_base_elo);
      const taxaCliente = calcBandeira === 'master' ? Number(perfil.taxa_cliente_master) : Number(perfil.taxa_cliente_elo);

      const valorTotalCobrado = base / (1 - (taxaCliente / 100)); 
      const valorDaParcela = valorTotalCobrado / numParcelas;
      const custoMaquininha = valorTotalCobrado * (taxaBase / 100);
      const valorLiquidoRecebido = valorTotalCobrado - custoMaquininha;
      const lucroTaxa = valorLiquidoRecebido - base;

      return { numParcelas, labelExibicao, isDebito, taxaCliente, taxaBase, valorTotalCobrado, valorDaParcela, lucroTaxa };
    };

    if (tipoBusca === 'parcelas') {
      // MODO: BUSCAR PARCELA/MODALIDADE ESPECÍFICA
      const isBuscandoDebito = calcParcelaSelecionada.toLowerCase().includes('debito') || calcParcelaSelecionada === '0';
      
      const perfilExato = grupo.itens.find(p => {
        const parte = (p.nome?.split(' | ')[1] || '').toLowerCase();
        if (isBuscandoDebito) {
          return parte.includes('débito') || parte.includes('debito') || parte === '0x';
        }
        return parte === `${calcParcelaSelecionada}x` || parte === calcParcelaSelecionada;
      });

      if (!perfilExato) {
        alert(isBuscandoDebito ? 'A modalidade Débito não está cadastrada neste perfil de taxa.' : 'Esta quantidade de parcelas não está cadastrada neste perfil de taxa.');
        return;
      }
      setCalcResultado(processarItem(perfilExato));

    } else {
      // MODO: BUSCAR POR ALVO (INTELIGENTE)
      if (!calcValorAlvo) return;
      const alvo = parseFloat(calcValorAlvo);
      let melhorOpcao = null;
      let menorDiferenca = Infinity;

      grupo.itens.forEach(perfil => {
        const resultadoItem = processarItem(perfil);
        const valorComparacao = calcModoAlvo === 'parcela' ? resultadoItem.valorDaParcela : resultadoItem.valorTotalCobrado;
        const diferenca = Math.abs(valorComparacao - alvo);

        if (diferenca < menorDiferenca) {
          menorDiferenca = diferenca;
          melhorOpcao = resultadoItem;
        }
      });
      setCalcResultado(melhorOpcao);
    }
  };

  const tabelaTodasParcelas = useMemo(() => {
    const grupo = perfisAgrupados.find((g) => g.nome === calcPerfil);
    if (!grupo || !calcValorBase || isNaN(parseFloat(calcValorBase))) return [];

    const base = parseFloat(calcValorBase);

    return grupo.itens.map((perfil: any) => {
      const parte = (perfil.nome?.split(' | ')[1] || '1x').toLowerCase();
      const isDebito = parte.includes('débito') || parte.includes('debito') || parte === '0x';
      const numParcelas = isDebito ? 1 : parseInt(parte.replace('x', '')) || 1;
      const labelExibicao = isDebito ? 'Débito (À Vista)' : `${numParcelas}x`;

      const taxaBase = calcBandeira === 'master' ? Number(perfil.taxa_base_master) : Number(perfil.taxa_base_elo);
      const taxaCliente = calcBandeira === 'master' ? Number(perfil.taxa_cliente_master) : Number(perfil.taxa_cliente_elo);

      const valorTotalCobrado = base / (1 - taxaCliente / 100);
      const valorDaParcela = valorTotalCobrado / numParcelas;
      const custoMaquininha = valorTotalCobrado * (taxaBase / 100);
      const valorLiquidoRecebido = valorTotalCobrado - custoMaquininha;
      const lucroTaxa = valorLiquidoRecebido - base;

      return {
        id: perfil.id,
        numParcelas,
        labelExibicao,
        isDebito,
        taxaCliente,
        taxaBase,
        valorTotalCobrado,
        valorDaParcela,
        lucroTaxa,
        valorLiquidoRecebido,
      };
    });
  }, [perfisAgrupados, calcPerfil, calcValorBase, calcBandeira]);

  // Ouvinte para ações disparadas pela Barra Flutuante Mobile (MobileNav)
  useEffect(() => {
    const handleAction = (e: any) => {
      const act = e.detail?.action;
      if (act === 'copiar-whatsapp') {
        handleCopyWhatsApp();
      } else if (act === 'baixar-png') {
        handleExportPNG();
      } else if (act === 'toggle-modo') {
        setModoAvancado((prev) => {
          const next = !prev;
          toast.success(next ? 'Modo Lojista ativado (mostra lucros)' : 'Modo Cliente ativado (oculta lucros)');
          return next;
        });
      } else if (act === 'zerar-valor') {
        setDisplayValorBase('');
        setCalcValorBase('');
        toast.success('Valor zerado.');
      }
    };

    window.addEventListener('phonecenter:action' as any, handleAction);
    return () => window.removeEventListener('phonecenter:action' as any, handleAction);
  }, [tabelaTodasParcelas, modoAvancado, calcValorBase, calcPerfil, calcBandeira, config]);

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6 px-2 pb-16 font-sans">
      {offlineAt && (
        <div className="bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs px-4 py-2 rounded-xl mb-4 font-semibold flex items-center justify-center">
          ⚠️ Você está offline. Exibindo taxas cacheadas em: {offlineAt}
        </div>
      )}
      
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">Taxas de Maquininha</h1>
        <p className="text-sm md:text-base font-medium text-slate-600 dark:text-slate-400">Calcule as parcelas no Débito ou Crédito (até 24x) pro cliente e veja seu lucro real.</p>
      </div>

      {/* BLOCO DA CALCULADORA */}
      {perfisAgrupados.length > 0 && (
        <div className="rounded-[2rem] border border-cyan-500/30 bg-slate-950 p-5 md:p-6 text-white shadow-xl shadow-cyan-900/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-cyan-400">
              <Calculator className="w-4 h-4" /> Simulador de Taxas
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* TOGGLE MODO CLIENTE vs MODO LOJISTA */}
              <button 
                type="button"
                onClick={() => setModoAvancado(!modoAvancado)}
                className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border transition-all cursor-pointer ${
                  modoAvancado 
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30 shadow-md shadow-amber-950/20' 
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30 shadow-md shadow-emerald-950/20'
                }`}
              >
                {modoAvancado ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-amber-400" />
                    <span>Modo Lojista (Ver Lucro/Custo)</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Modo Cliente (Ocultar Lucro)</span>
                  </>
                )}
              </button>

              {/* BOTÃO PARA ALTERNAR O MODO DE BUSCA */}
              <button 
                onClick={() => {
                  setTipoBusca(prev => prev === 'parcelas' ? 'alvo' : 'parcelas');
                  setCalcResultado(null);
                }}
                className="flex items-center gap-2 text-[11px] font-bold bg-cyan-950/40 text-cyan-300 px-3 py-1.5 rounded-full border border-cyan-500/20 hover:bg-cyan-900/40 transition-colors uppercase tracking-wider"
              >
                <ArrowRightLeft className="w-3 h-3" />
                {tipoBusca === 'parcelas' ? 'Busca por Alvo' : 'Seleção Direta'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 lg:gap-5 items-end">
            <div className="w-full">
              <label className="mb-2 block text-[13px] font-semibold text-slate-300">Maquininha</label>
              <select 
                className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-sm font-medium text-white outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all cursor-pointer" 
                value={calcPerfil} 
                onChange={(e) => { setCalcPerfil(e.target.value); setCalcResultado(null); }}
              >
                {perfisAgrupados.map(g => <option key={g.nome} value={g.nome}>{g.nome}</option>)}
              </select>
            </div>
            
            <div className="w-full">
              <label className="mb-2 block text-[13px] font-semibold text-slate-300">Bandeira</label>
              <select className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-sm font-medium text-white outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all cursor-pointer" value={calcBandeira} onChange={(e) => setCalcBandeira(e.target.value as 'master'|'elo')}>
                <option value="master">Master / Visa</option>
                <option value="elo">Elo / Hiper / Outras</option>
              </select>
            </div>
            
            <div className="w-full">
              <label className="mb-2 block text-[13px] font-semibold text-slate-300">Valor Produto (R$)</label>
              <input type="text" inputMode="decimal" autoFocus className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-sm font-bold text-white outline-none placeholder:text-slate-500 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all" placeholder="R$ 0,00" value={displayValorBase ? 'R$ ' + (parseFloat(displayValorBase) / 100).toLocaleString('pt-BR', {minimumFractionDigits: 2}) : ''} onChange={handleValorChange} />
              {/* Atalhos rápidos de valor no mobile */}
              <div className="flex md:hidden items-center gap-1.5 mt-2">
                {[100, 500, 1000].map((inc) => (
                  <button
                    key={inc}
                    type="button"
                    onClick={() => {
                      const curr = parseFloat(calcValorBase || '0');
                      const next = curr + inc;
                      setCalcValorBase(next.toString());
                      setDisplayValorBase((next * 100).toString());
                    }}
                    className="flex-1 py-1.5 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 text-xs font-bold rounded-lg border border-slate-700 transition-all cursor-pointer active:scale-95"
                  >
                    +{inc}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setCalcValorBase('');
                    setDisplayValorBase('');
                  }}
                  className="px-2.5 py-1.5 bg-slate-800/80 hover:bg-slate-700/80 text-rose-300 text-xs font-bold rounded-lg border border-slate-700 transition-all cursor-pointer active:scale-95"
                >
                  Limpar
                </button>
              </div>
            </div>
            
            <div className="w-full">
              <label className="mb-2 block text-[13px] font-semibold text-cyan-300">
                {tipoBusca === 'parcelas' ? 'Modalidade / Parcelas' : 'Alvo do Cliente'}
              </label>
              
              {tipoBusca === 'parcelas' ? (
                <select 
                  className="w-full rounded-xl border border-cyan-500/30 bg-slate-900/80 px-3.5 py-2.5 text-sm font-medium text-white outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all cursor-pointer" 
                  value={calcParcelaSelecionada} 
                  onChange={(e) => setCalcParcelaSelecionada(e.target.value)}
                >
                  {perfisAgrupados.find(g => g.nome === calcPerfil)?.itens.map(p => {
                    const parte = p.nome?.split(' | ')[1] || '1x';
                    const isDebito = parte.toLowerCase().includes('débito') || parte.toLowerCase().includes('debito') || parte === '0x';
                    const val = isDebito ? 'Debito' : parte.replace('x', '');
                    const labelStr = isDebito ? '💵 DÉBITO (À Vista)' : `💳 ${parte}`;
                    return <option key={p.id} value={val}>{labelStr}</option>;
                  })}
                </select>
              ) : (
                <div className="flex rounded-xl border border-cyan-500/30 bg-slate-900/80 overflow-hidden focus-within:border-cyan-500 focus-within:ring-1 focus-within:ring-cyan-500 transition-all">
                  <input type="number" className="w-full bg-transparent px-3.5 py-2.5 text-sm font-medium text-white outline-none placeholder:text-slate-500" placeholder="Ex: 350" value={calcValorAlvo} onChange={(e) => setCalcValorAlvo(e.target.value)} />
                  <select className="bg-slate-800/80 px-2 py-2.5 text-xs font-semibold text-slate-300 outline-none border-l border-white/10 cursor-pointer" value={calcModoAlvo} onChange={(e) => setCalcModoAlvo(e.target.value as 'parcela'|'total')}>
                    <option value="parcela">/mês</option>
                    <option value="total">Total</option>
                  </select>
                </div>
              )}
            </div>
            
            <div className="w-full sm:col-span-2 lg:col-span-1">
              <Button onClick={calcularMelhorOpcao} className="w-full gap-2 bg-cyan-600 font-semibold text-white hover:bg-cyan-500 rounded-xl h-[42px] shadow-lg shadow-cyan-900/20">
                <Search className="w-4 h-4" /> Calcular
              </Button>
            </div>
          </div>

          {calcResultado && (
            <div className="mt-6 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-5 flex flex-col md:flex-row md:items-center justify-between gap-5 animate-in fade-in slide-in-from-top-2">
              <div className="flex-1">
                <p className="text-[11px] font-bold text-emerald-400 uppercase tracking-widest mb-1">
                  {tipoBusca === 'parcelas' ? 'Resultado do Cálculo' : 'A melhor opção pro cliente é'}
                </p>
                <p className="text-2xl md:text-3xl font-extrabold text-white tracking-tight">
                  {calcResultado.isDebito ? (
                    <>💳 <span className="text-purple-300">DÉBITO</span>: <span className="text-emerald-400">R$ {calcResultado.valorTotalCobrado.toFixed(2)}</span></>
                  ) : (
                    <>{calcResultado.numParcelas}x de <span className="text-emerald-400">R$ {calcResultado.valorDaParcela.toFixed(2)}</span></>
                  )}
                </p>
                <p className="text-[13px] font-medium text-slate-300 mt-2">
                  Total passado na máquina: <strong className="text-white">R$ {calcResultado.valorTotalCobrado.toFixed(2)}</strong>
                </p>
              </div>
              {modoAvancado && (
                <div className="flex-1 text-left md:text-right border-t md:border-t-0 md:border-l border-white/10 pt-4 md:pt-0 md:pl-6">
                  <p className="text-[11px] font-bold text-slate-400 flex items-center md:justify-end gap-1.5 uppercase tracking-widest">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-400"/> Lucro líquido na taxa
                  </p>
                  <p className={`text-xl md:text-2xl font-extrabold tracking-tight mt-1 ${calcResultado.lucroTaxa > 0 ? 'text-emerald-400' : 'text-slate-300'}`}>
                    + R$ {calcResultado.lucroTaxa.toFixed(2)}
                  </p>
                  <p className="text-[12px] font-medium text-slate-400 mt-2 bg-black/20 inline-block px-2.5 py-1 rounded-md">
                    Taxa Cliente: <span className="text-white">{calcResultado.taxaCliente}%</span> • Custo Máq: <span className="text-white">{calcResultado.taxaBase}%</span>
                  </p>
                </div>
              )}
            </div>
          )}

          {/* TABELA COMPARATIVA DE TODAS AS PARCELAS */}
          {tabelaTodasParcelas.length > 0 && (
            <div className="mt-6 rounded-2xl border border-white/10 bg-slate-900/90 p-4 md:p-5 animate-in fade-in slide-in-from-bottom-2">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-3 mb-3 border-b border-white/10 gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-widest flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-cyan-400" /> Tabela Completa de Parcelamento ({calcPerfil} - {calcBandeira === 'master' ? 'Master / Visa' : 'Elo / Hiper'})
                  </h3>
                  <span className="text-xs font-semibold text-slate-400 bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-700/60">
                    Valor Produto: <strong className="text-white">R$ {parseFloat(calcValorBase || '0').toFixed(2).replace('.', ',')}</strong>
                  </span>
                </div>
                
                <div className="flex flex-wrap items-center gap-2">


                  {/* BOTÃO BAIXAR IMAGEM PNG */}
                  <Button
                    onClick={handleExportPNG}
                    className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs h-8 px-3 rounded-xl gap-1.5 shadow-md shadow-cyan-950/30 shrink-0 border border-cyan-400/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    <Download className="w-3.5 h-3.5" /> Baixar PNG
                  </Button>

                  {/* BOTÃO COPIAR TABELA WHATSAPP */}
                  <Button
                    onClick={handleCopyWhatsApp}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-8 px-3 rounded-xl gap-1.5 shadow-md shadow-emerald-950/30 shrink-0 border border-emerald-400/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    {copiedWhatsApp ? <Check className="w-3.5 h-3.5 text-white" /> : <MessageCircle className="w-3.5 h-3.5" />}
                    {copiedWhatsApp ? 'Copiado!' : 'Copiar WhatsApp'}
                  </Button>
                </div>
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs font-medium border-collapse min-w-[500px]">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 px-3">Modalidade</th>
                      <th className="py-2.5 px-3">Taxa Cliente</th>
                      <th className="py-2.5 px-3">Valor da Parcela</th>
                      <th className="py-2.5 px-3 text-right">Total na Maquininha</th>
                      {modoAvancado && <th className="py-2.5 px-3">Custo Máquina</th>}
                      {modoAvancado && <th className="py-2.5 px-3 text-right">Lucro na Taxa</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {tabelaTodasParcelas.map((row) => {
                      const isSelected = calcResultado && (
                        (row.isDebito && calcResultado.isDebito) ||
                        (!row.isDebito && !calcResultado.isDebito && row.numParcelas === calcResultado.numParcelas)
                      );

                      return (
                        <tr 
                          key={row.id}
                          className={`transition-colors ${
                            isSelected 
                              ? 'bg-cyan-500/25 font-bold border-l-4 border-cyan-400' 
                              : row.isDebito 
                                ? 'bg-purple-950/20 hover:bg-purple-950/40' 
                                : 'hover:bg-white/5'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            {row.isDebito ? (
                              <span className="bg-purple-600 text-white text-[10px] px-2 py-0.5 rounded font-black uppercase tracking-wider">
                                💵 DÉBITO
                              </span>
                            ) : (
                              <span className="text-white font-extrabold text-xs">{row.labelExibicao}</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-cyan-300 font-semibold">
                            {row.taxaCliente.toFixed(2)}%
                          </td>

                          <td className="py-2.5 px-3 text-white font-black text-xs sm:text-sm">
                            R$ {row.valorDaParcela.toFixed(2).replace('.', ',')}
                            {!row.isDebito && <span className="text-[10px] text-slate-400 font-normal"> /mês</span>}
                          </td>

                          <td className="py-2.5 px-3 text-slate-200">
                            R$ {row.valorTotalCobrado.toFixed(2).replace('.', ',')}
                          </td>

                          {modoAvancado && (
                            <td className="py-2.5 px-3 text-slate-400">
                              {row.taxaBase.toFixed(2)}%
                            </td>
                          )}

                          {modoAvancado && (
                            <td className="py-2.5 px-3 text-right font-bold">
                              <span className={row.lucroTaxa > 0 ? 'text-emerald-400' : 'text-slate-400'}>
                                {row.lucroTaxa > 0 ? `+ R$ ${row.lucroTaxa.toFixed(2).replace('.', ',')}` : `R$ ${row.lucroTaxa.toFixed(2).replace('.', ',')}`}
                              </span>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE LIST */}
              <div className="block md:hidden space-y-1.5 mt-3 max-h-[65vh] overflow-y-auto pr-1 scrollbar-soft">
                {tabelaTodasParcelas.map((row) => {
                  const isSelected = calcResultado && (
                    (row.isDebito && calcResultado.isDebito) ||
                    (!row.isDebito && !calcResultado.isDebito && row.numParcelas === calcResultado.numParcelas)
                  );
                  
                  return (
                    <div 
                      key={row.id} 
                      onClick={() => {
                        const txt = row.isDebito
                          ? `Débito: R$ ${row.valorTotalCobrado.toFixed(2).replace('.', ',')}`
                          : `${row.labelExibicao}: ${row.numParcelas}x de R$ ${row.valorDaParcela.toFixed(2).replace('.', ',')} (Total: R$ ${row.valorTotalCobrado.toFixed(2).replace('.', ',')})`;
                        navigator.clipboard.writeText(txt);
                        toast.success(`Copiado: ${txt}`);
                      }}
                      className={`w-full h-[52px] px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer select-none group ${
                        isSelected 
                          ? 'border-cyan-400 bg-cyan-950/40 shadow-lg shadow-cyan-900/20' 
                          : 'border-white/10 bg-slate-900/80 hover:bg-slate-800/80 active:bg-blue-950/40'
                      }`}
                    >
                      {/* Parcela badge */}
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 font-extrabold text-xs transition-transform group-hover:scale-105 ${
                        row.isDebito
                          ? 'bg-purple-950/60 border border-purple-500/40 text-purple-300'
                          : 'bg-blue-950/50 border border-blue-500/30 text-cyan-300'
                      }`}>
                        {row.isDebito ? 'DÉB' : row.labelExibicao}
                      </div>

                      {/* Valor Parcela + Total */}
                      <div className="flex-1 min-w-0 pr-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-sm text-white">
                            {row.isDebito
                              ? `R$ ${row.valorTotalCobrado.toFixed(2).replace('.', ',')}`
                              : `${row.numParcelas}x R$ ${row.valorDaParcela.toFixed(2).replace('.', ',')}`}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-400 truncate flex items-center gap-1.5">
                          <span>Total: R$ {row.valorTotalCobrado.toFixed(2).replace('.', ',')}</span>
                          <span className="text-slate-600">•</span>
                          <span className="text-cyan-400 font-semibold">{row.taxaCliente.toFixed(2)}%</span>
                        </div>
                      </div>

                      {/* Lucro Loja (Se Modo Lojista ativado) ou Atalho Copiar */}
                      <div className="shrink-0 text-right">
                        {modoAvancado && row.lucroTaxa > 0 ? (
                          <div className="flex flex-col items-end">
                            <span className="text-[9.5px] text-emerald-400 bg-emerald-950/50 border border-emerald-500/30 px-1.5 py-0.2 rounded font-bold">
                              +R$ {row.lucroTaxa.toFixed(2).replace('.', ',')}
                            </span>
                            <span className="text-[9px] text-slate-500 mt-0.5">lucro</span>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-500 group-hover:text-cyan-400 font-medium">
                            Copiar
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* BLOCO DE CADASTRO E EDIÇÃO DE PERFIL */}
      <div className="rounded-[2rem] border border-white/10 bg-slate-950 p-5 md:p-6 text-white shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-slate-300">
            <CreditCard className="w-4 h-4 text-cyan-400" /> 
            {editingGrupoNome ? (
              <span className="text-cyan-300">Editando Perfil: {editingGrupoNome}</span>
            ) : (
              <span>Cadastrar Novo Perfil de Taxas (Até 24x)</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {editingGrupoNome && (
              <Button 
                variant="outline" 
                onClick={resetarFormulario} 
                className="gap-1.5 border-white/15 bg-white/10 text-xs font-semibold text-slate-300 hover:bg-white/20 h-[42px] rounded-xl"
              >
                <X className="w-4 h-4" /> Cancelar Edição
              </Button>
            )}
            <Button 
              variant="outline" 
              onClick={() => {
                if (mostrarFormulario && editingGrupoNome) {
                  resetarFormulario();
                } else {
                  setMostrarFormulario((v) => !v);
                }
              }} 
              className="gap-2 border-white/15 bg-white/10 text-sm font-semibold text-white hover:bg-white/20 h-[42px] rounded-xl w-full sm:w-auto"
            >
              <Plus className="w-4 h-4" /> {mostrarFormulario ? 'Fechar Formulário' : 'Adicionar Perfil'}
            </Button>
          </div>
        </div>

        {mostrarFormulario && (
          <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4 md:p-6 backdrop-blur-xl animate-in fade-in zoom-in-95">
            
            <div className="flex flex-col lg:flex-row lg:items-end gap-5 mb-6 pb-6 border-b border-white/10">
              <div className="flex-1">
                <label className="mb-2 block text-[13px] font-semibold text-slate-200">Nome da Maquininha / Perfil</label>
                <input 
                  className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-4 py-2.5 text-sm font-medium text-white outline-none placeholder:text-slate-500 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all" 
                  placeholder="Ex: InfinitePay, Ton, Stone, Mercado Pago..." 
                  value={perfilNome} 
                  onChange={(e) => setPerfilNome(e.target.value)} 
                />
              </div>
              
              <div className="flex items-center gap-3 bg-cyan-950/30 p-3 rounded-xl border border-cyan-500/30 w-full lg:w-auto">
                <input type="checkbox" id="taxas-aumentadas" className="w-5 h-5 accent-cyan-500 rounded cursor-pointer" checked={usarTaxasAumentadas} onChange={(e) => setUsarTaxasAumentadas(e.target.checked)} />
                <label htmlFor="taxas-aumentadas" className="text-[13px] font-bold text-cyan-200 cursor-pointer select-none">
                  Ativar Taxas Aumentadas (Lucro)
                </label>
              </div>
            </div>

            <div className="grid gap-3 xl:max-h-[480px] overflow-y-auto pr-1">
              {linhas.map((linha, index) => {
                const isDebito = linha.parcelas === 0;
                return (
                  <div 
                    key={index} 
                    className={`rounded-xl border p-3.5 flex flex-col md:flex-row md:items-center gap-4 transition-colors ${
                      isDebito 
                        ? 'border-purple-500/30 bg-purple-950/20 hover:border-purple-500/50' 
                        : 'border-white/5 bg-slate-900/60 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2 shrink-0 min-w-[90px]">
                      {isDebito ? (
                        <span className="text-xs font-black bg-purple-600 text-white px-2.5 py-1 rounded-lg uppercase tracking-wider">
                          DÉBITO
                        </span>
                      ) : (
                        <span className="text-base font-extrabold text-white">{linha.label}</span>
                      )}
                    </div>
                    
                    {/* TAXAS BASE */}
                    <div className="flex-1 grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1.5 block">
                          Master/Visa ({isDebito ? 'Débito' : 'Base'})
                        </label>
                        <input 
                          className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm font-medium text-white outline-none focus:border-cyan-500 transition-colors" 
                          type="number" 
                          step="0.01" 
                          placeholder={isDebito ? "Ex: 1.2" : "Ex: 3.5"} 
                          value={linha.taxaBaseMaster} 
                          onChange={(e) => atualizarLinha(index, 'taxaBaseMaster', e.target.value)} 
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1.5 block">
                          Elo ({isDebito ? 'Débito' : 'Base'})
                        </label>
                        <input 
                          className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm font-medium text-white outline-none focus:border-cyan-500 transition-colors" 
                          type="number" 
                          step="0.01" 
                          placeholder={isDebito ? "Ex: 1.99" : "Ex: 4.2"} 
                          value={linha.taxaBaseElo} 
                          onChange={(e) => atualizarLinha(index, 'taxaBaseElo', e.target.value)} 
                        />
                      </div>
                    </div>

                    {/* TAXAS CLIENTE */}
                    {usarTaxasAumentadas && (
                      <div className="flex-1 grid grid-cols-2 gap-3 border-t md:border-t-0 md:border-l border-white/10 pt-3 md:pt-0 md:pl-5">
                        <div>
                          <label className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mb-1.5 block">
                            Master/Visa (Cliente)
                          </label>
                          <input 
                            className="w-full rounded-lg border border-cyan-500/40 bg-cyan-950/40 px-3 py-2 text-sm font-medium text-cyan-100 outline-none focus:border-cyan-400 transition-colors placeholder:text-cyan-800" 
                            type="number" 
                            step="0.01" 
                            placeholder="Ex: 5.0" 
                            value={linha.taxaClienteMaster} 
                            onChange={(e) => atualizarLinha(index, 'taxaClienteMaster', e.target.value)} 
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mb-1.5 block">
                            Elo (Cliente)
                          </label>
                          <input 
                            className="w-full rounded-lg border border-cyan-500/40 bg-cyan-950/40 px-3 py-2 text-sm font-medium text-cyan-100 outline-none focus:border-cyan-400 transition-colors placeholder:text-cyan-800" 
                            type="number" 
                            step="0.01" 
                            placeholder="Ex: 6.0" 
                            value={linha.taxaClienteElo} 
                            onChange={(e) => atualizarLinha(index, 'taxaClienteElo', e.target.value)} 
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-white/10">
              <Button type="button" onClick={adicionarLinha} variant="secondary" className="gap-2 bg-white/10 font-semibold text-white hover:bg-white/20 w-full sm:w-auto h-[42px] rounded-xl">
                <Plus className="w-4 h-4" /> Adicionar Parcela Extra (+1x)
              </Button>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                {editingGrupoNome && (
                  <Button type="button" onClick={resetarFormulario} variant="ghost" className="text-slate-400 hover:text-white w-full sm:w-auto">
                    Cancelar
                  </Button>
                )}
                <Button type="button" onClick={salvarPerfil} className="gap-2 bg-cyan-600 font-semibold text-white hover:bg-cyan-500 w-full sm:w-auto h-[42px] rounded-xl shadow-lg shadow-cyan-900/20">
                  <Save className="w-4 h-4" /> {editingGrupoNome ? 'Salvar Alterações' : 'Salvar Perfil'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {!editingGrupoNome && !podeAdicionar && (
          <p className="mt-5 text-[13px] font-medium text-amber-400 bg-amber-500/10 p-3 rounded-xl border border-amber-500/20">
            Você já atingiu o limite de 3 perfis de taxas para esta loja. Use o botão <b>Editar</b> para alterar um perfil existente.
          </p>
        )}
      </div>

      {/* BLOCO DA LISTA DE CADASTRADOS */}
      <div className="rounded-[2rem] border border-slate-200/50 bg-white/80 p-5 md:p-6 shadow-xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-950">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Perfis Cadastrados</h2>
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-200 dark:bg-slate-800 px-2.5 py-1 rounded-md">{perfisAgrupados.length}/3</span>
        </div>

        {loading ? (
          <p className="pt-6 text-sm font-medium text-slate-600 dark:text-slate-400 text-center">Carregando as taxas...</p>
        ) : perfisAgrupados.length === 0 ? (
          <p className="pt-6 text-sm font-medium text-slate-600 dark:text-slate-400 text-center">Nenhum perfil cadastrado. Adicione um perfil acima para simular vendas.</p>
        ) : (
          <div className="space-y-4 pt-5">
            {perfisAgrupados.map((grupo) => (
              <div key={grupo.nome} className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 shadow-sm dark:border-white/10 dark:bg-slate-900/50 hover:border-cyan-500/30 transition-colors">
                
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-4">
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-bold text-slate-900 dark:text-white">{grupo.nome}</p>
                    {editingGrupoNome === grupo.nome && (
                      <span className="text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full">
                        Em edição
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => editarPerfil(grupo.nome)} 
                      className="shrink-0 border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20 rounded-lg font-semibold flex-1 md:flex-none"
                    >
                      <Edit className="w-3.5 h-3.5 mr-1.5" /> Editar Perfil
                    </Button>
                    <Button 
                      variant="destructive" 
                      size="sm" 
                      onClick={() => removerPerfil(grupo.nome)} 
                      className="shrink-0 bg-red-500/15 text-red-600 hover:bg-red-500/30 hover:text-red-500 dark:text-red-400 rounded-lg font-semibold flex-1 md:flex-none"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Excluir
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2.5">
                  {grupo.itens.map((perfil) => {
                    const parte = perfil.nome?.split(' | ')[1] || '1x';
                    const isDebito = parte.toLowerCase().includes('débito') || parte.toLowerCase().includes('debito') || parte === '0x';
                    return (
                      <div 
                        key={perfil.id} 
                        className={`rounded-xl p-2.5 flex flex-col gap-1.5 ${
                          isDebito 
                            ? 'border border-purple-500/40 bg-purple-500/10 dark:bg-purple-950/30' 
                            : 'border border-cyan-500/20 bg-cyan-500/5 dark:bg-cyan-950/20'
                        }`}
                      >
                        <strong className={`text-[12px] font-extrabold pb-1 border-b ${isDebito ? 'text-purple-400 border-purple-500/20' : 'text-cyan-700 dark:text-cyan-400 border-cyan-500/10'}`}>
                          {isDebito ? '💵 DÉBITO' : parte}
                        </strong>
                        
                        <div className="flex justify-between items-center text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          <span>M/V:</span>
                          <span className="font-bold text-slate-900 dark:text-white">{perfil.taxa_cliente_master}%</span>
                        </div>
                        <div className="flex justify-between items-center text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          <span>Elo:</span>
                          <span className="font-bold text-slate-900 dark:text-white">{perfil.taxa_cliente_elo}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}
