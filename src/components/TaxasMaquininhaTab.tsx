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
  Settings,
  Download,
  MessageCircle,
  Copy,
  Check,
  Share2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import {
  compartilharPngNativo,
  desenharRetanguloArredondado,
  dispararDownloadAnchor,
  exportarPngComSuporteIOS,
  podeCompartilharArquivoPng,
  type PngGerado,
} from '@/lib/exportarPng';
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
  const [mostrarGerenciador, setMostrarGerenciador] = useState(false);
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
  // True = cliente paga a taxa (repassar), False = loja absorve a taxa
  const [repassar, setRepassar] = useState(true);
  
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
  }, [calcPerfil, calcValorBase, calcBandeira, calcParcelaSelecionada, calcValorAlvo, calcModoAlvo, tipoBusca, repassar]);

  const { config } = useStoreConfig();
  const lojaIdAtual = usuario?.lojaId || usuario?.id;
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const [exportandoPng, setExportandoPng] = useState(false);
  const [pngPreview, setPngPreview] = useState<PngGerado | null>(null);

  useEffect(() => {
    return () => {
      if (pngPreview?.blobUrl) {
        try {
          URL.revokeObjectURL(pngPreview.blobUrl);
        } catch {
          // ignora
        }
      }
    };
  }, [pngPreview]);

  const fecharPngPreview = () => {
    setPngPreview(null);
  };

  const handleCopyWhatsApp = async () => {
    if (!tabelaTodasParcelas || tabelaTodasParcelas.length === 0) {
      toast.error('Digite um valor do produto para copiar a simulação!');
      return;
    }

    const nomeLoja = config?.nomeLoja || 'Phone Center';
    const valorProdStr = parseFloat(calcValorBase || '0').toFixed(2).replace('.', ',');
    const bandeiraStr = calcBandeira === 'master' ? 'Master / Visa' : 'Elo / Hiper / Outras';
    const modoRepasseStr = repassar ? 'Cliente paga taxa' : 'Loja absorve taxa';

    let txt = `*${nomeLoja.toUpperCase()} - TABELA DE PARCELAMENTO*\n`;
    txt += `📱 *Maquininha:* ${calcPerfil} (${bandeiraStr})\n`;
    txt += `💵 *Valor à Vista/Produto:* R$ ${valorProdStr} (${modoRepasseStr})\n\n`;
    txt += `*OPÇÕES DE PARCELAMENTO:*\n`;

    tabelaTodasParcelas.forEach((row) => {
      const valorTotalStr = row.valorTotalCobrado.toFixed(2).replace('.', ',');
      const valorLiquidoStr = row.valorLiquidoRecebido.toFixed(2).replace('.', ',');
      const valorParcStr = row.valorDaParcela.toFixed(2).replace('.', ',');
      if (row.isDebito) {
        txt += repassar
          ? `💵 *Débito:* R$ ${valorTotalStr} (Taxa: ${row.taxaCliente.toFixed(2)}%)\n`
          : `💵 *Débito:* R$ ${valorTotalStr} (Líquido: R$ ${valorLiquidoStr})\n`;
      } else {
        txt += repassar
          ? `💳 *${row.labelExibicao}:* R$ ${valorParcStr}/mês (Total: R$ ${valorTotalStr})\n`
          : `💳 *${row.labelExibicao}:* R$ ${valorParcStr}/mês (Líquido loja: R$ ${valorLiquidoStr})\n`;
      }
    });

    txt += `\n_Simulação gerada por ${nomeLoja}_`;

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2500);
      toast.success('📲 Tabela copiada! Cole no WhatsApp do cliente.');
    } catch {
      toast.error('Não foi possível copiar automaticamente neste navegador.');
    }
  };

  const handleExportPNG = async () => {
    if (exportandoPng) return;
    if (!tabelaTodasParcelas || tabelaTodasParcelas.length === 0) {
      toast.error('Digite um valor do produto para gerar a imagem PNG!');
      return;
    }

    setExportandoPng(true);
    try {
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
      if (!ctx) {
        toast.error('Não foi possível inicializar a imagem PNG neste dispositivo.');
        return;
      }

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

      // Sub-banner info box (compatível com iOS < 15.4 sem ctx.roundRect)
      ctx.fillStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
      ctx.lineWidth = 1;
      desenharRetanguloArredondado(ctx, padding, padding + 62, width - (padding * 2), 44, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(`Maquininha: ${calcPerfil} (${bandeiraStr})   |   Valor do Produto: R$ ${valorProdStr}`, padding + 16, padding + 89);

      // Table Header Bar
      const tableTop = padding + 122;
      ctx.fillStyle = '#1e293b';
      desenharRetanguloArredondado(ctx, padding, tableTop, width - (padding * 2), tableHeaderHeight, 10);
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

      const resultado = await exportarPngComSuporteIOS(canvas, {
        fileName: `Tabela-Parcelamento-${nomeLoja}`,
        title: `Tabela de Parcelamento — ${nomeLoja}`,
        text: `Simulação ${calcPerfil} (${bandeiraStr}) · R$ ${valorProdStr}`,
      });

      if (resultado.metodo === 'share') {
        toast.success('📷 Imagem compartilhada/salva com sucesso!');
      } else if (resultado.metodo === 'download') {
        toast.success('📷 Imagem PNG gerada e baixada com sucesso!');
      } else if (resultado.metodo === 'preview') {
        setPngPreview(resultado.preview);
        toast.success('📷 Imagem pronta! Toque em Salvar/Compartilhar ou segure o dedo na imagem.');
      }
    } catch (err) {
      console.error('[TaxasMaquininhaTab] Erro ao exportar PNG:', err);
      toast.error('Não foi possível gerar o PNG da tabela. Tente novamente.');
    } finally {
      setExportandoPng(false);
    }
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
  }, [calcPerfil, calcValorBase, calcBandeira, calcParcelaSelecionada, calcModoAlvo, calcValorAlvo, tipoBusca, repassar]);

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

      const valorTotalCobrado = repassar ? base / (1 - (taxaCliente / 100)) : base;
      const valorDaParcela = valorTotalCobrado / numParcelas;
      const custoMaquininha = valorTotalCobrado * (taxaBase / 100);
      const valorLiquidoRecebido = valorTotalCobrado - custoMaquininha;
      const lucroTaxa = repassar ? valorLiquidoRecebido - base : -custoMaquininha;

      return { numParcelas, labelExibicao, isDebito, taxaCliente, taxaBase, valorTotalCobrado, valorDaParcela, lucroTaxa, valorLiquidoRecebido };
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

      const valorTotalCobrado = repassar ? base / (1 - taxaCliente / 100) : base;
      const valorDaParcela = valorTotalCobrado / numParcelas;
      const custoMaquininha = valorTotalCobrado * (taxaBase / 100);
      const valorLiquidoRecebido = valorTotalCobrado - custoMaquininha;
      const lucroTaxa = repassar ? valorLiquidoRecebido - base : -custoMaquininha;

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
  }, [perfisAgrupados, calcPerfil, calcValorBase, calcBandeira, repassar]);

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
  }, [tabelaTodasParcelas, modoAvancado, calcValorBase, calcPerfil, calcBandeira, config, repassar, exportandoPng]);

  const fmtBRL = (val: number) =>
    val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const debitoRow = tabelaTodasParcelas.find((r) => r.isDebito);
  const parcelasRows = tabelaTodasParcelas.filter((r) => !r.isDebito);

  return (
    <div className="w-full max-w-4xl mx-auto space-y-3.5 px-1 sm:px-2 pb-28 sm:pb-16 font-sans">
      {offlineAt && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/15 px-3.5 py-2 text-amber-200 text-xs font-semibold flex items-center justify-center backdrop-blur-md">
          ⚠️ Você está offline. Exibindo taxas cacheadas em: {offlineAt}
        </div>
      )}

      {/* Cabeçalho limpo e compacto */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Taxas</h1>
          {calcPerfil && (
            <span className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 inline-flex items-center gap-1 max-w-[180px] truncate">
              <CreditCard className="w-3 h-3 shrink-0" />
              <span className="truncate">{calcPerfil}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {perfisAgrupados.length > 0 && (
            <button
              type="button"
              onClick={() => setModoAvancado(!modoAvancado)}
              title={modoAvancado ? 'Modo Lojista ativo (ver lucro/custo)' : 'Modo Cliente ativo (oculta margens)'}
              aria-label={modoAvancado ? 'Ativar Modo Cliente' : 'Ativar Modo Lojista'}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                modoAvancado
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
              }`}
            >
              {modoAvancado ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{modoAvancado ? 'Lojista' : 'Cliente'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMostrarGerenciador(true)}
            title="Gerenciar perfis e taxas (criar, editar, remover)"
            aria-label="Gerenciar perfis de maquininha"
            className="w-8 h-8 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-white/10 hover:border-cyan-500/40 flex items-center justify-center text-slate-300 hover:text-cyan-300 transition-all cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Seletor de maquininha em chips horizontais compactos */}
      {perfisAgrupados.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x overscroll-contain">
          {perfisAgrupados.map((g) => {
            const ativo = g.nome === calcPerfil;
            return (
              <button
                key={g.nome}
                type="button"
                onClick={() => {
                  setCalcPerfil(g.nome);
                  setCalcResultado(null);
                }}
                className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  ativo
                    ? 'bg-cyan-600 text-white border-cyan-400 shadow-md shadow-cyan-600/25'
                    : 'bg-slate-900/60 backdrop-blur-md text-slate-400 border-white/10 hover:text-white hover:border-white/20'
                }`}
              >
                {g.nome}
              </button>
            );
          })}
        </div>
      )}

      {/* BLOCO DA CALCULADORA (Glass Card) */}
      {perfisAgrupados.length > 0 && (
        <div className="space-y-3.5">
          <div className="relative rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 p-4 sm:p-5 space-y-3.5 overflow-hidden shadow-xl shadow-black/20">
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-50 pointer-events-none" />

            {/* Rótulo + Zerar */}
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="taxas-valor-venda"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
              >
                <Calculator className="w-3.5 h-3.5 text-cyan-400" />
                Valor da venda
              </label>
              <button
                type="button"
                onClick={() => {
                  setCalcValorBase('');
                  setDisplayValorBase('');
                  setCalcResultado(null);
                }}
                className="text-[11px] font-bold text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Zerar
              </button>
            </div>

            {/* Campo de valor grande */}
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base font-black text-cyan-400 pointer-events-none">
                R$
              </span>
              <input
                id="taxas-valor-venda"
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                value={
                  displayValorBase
                    ? (parseFloat(displayValorBase) / 100).toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })
                    : ''
                }
                onChange={handleValorChange}
                className="w-full h-14 pl-12 pr-4 rounded-2xl bg-slate-950/75 border border-white/10 text-2xl font-black text-white tracking-tight tabular-nums placeholder:text-slate-600 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/40 transition-all"
              />
            </div>

            {/* Atalhos rápidos de valor */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[1000, 1500, 2890, 4490, 6190].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setCalcValorBase(v.toString());
                    setDisplayValorBase((v * 100).toString());
                  }}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-[11px] font-bold text-slate-200 transition-all cursor-pointer active:scale-95"
                >
                  R$ {v.toLocaleString('pt-BR')}
                </button>
              ))}
            </div>

            {/* Toggle Cliente paga taxa / Loja absorve taxa */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/60 border border-white/10">
              <button
                type="button"
                onClick={() => setRepassar(true)}
                className={`h-9 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  repassar
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Cliente paga taxa
              </button>
              <button
                type="button"
                onClick={() => setRepassar(false)}
                className={`h-9 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  !repassar
                    ? 'bg-amber-600 text-white shadow-md shadow-amber-600/25'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Loja absorve taxa
              </button>
            </div>

            {/* Controles compactos: Bandeira + Tipo de Busca */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/50 border border-white/10">
                <button
                  type="button"
                  onClick={() => setCalcBandeira('master')}
                  className={`h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    calcBandeira === 'master'
                      ? 'bg-slate-800 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Master / Visa
                </button>
                <button
                  type="button"
                  onClick={() => setCalcBandeira('elo')}
                  className={`h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    calcBandeira === 'elo'
                      ? 'bg-slate-800 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Elo / Hiper
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTipoBusca((prev) => (prev === 'parcelas' ? 'alvo' : 'parcelas'));
                    setCalcResultado(null);
                  }}
                  className="h-9 px-3 rounded-xl bg-cyan-950/40 text-cyan-300 border border-cyan-500/25 hover:bg-cyan-900/40 text-[11px] font-bold inline-flex items-center gap-1.5 transition-all shrink-0 cursor-pointer"
                >
                  <ArrowRightLeft className="w-3 h-3" />
                  {tipoBusca === 'parcelas' ? 'Por alvo' : 'Direto'}
                </button>

                {tipoBusca === 'parcelas' ? (
                  <select
                    aria-label="Modalidade ou parcela"
                    className="flex-1 min-w-0 h-9 rounded-xl border border-white/10 bg-slate-950/70 px-2.5 text-xs font-semibold text-white outline-none focus:border-cyan-500 cursor-pointer"
                    value={calcParcelaSelecionada}
                    onChange={(e) => setCalcParcelaSelecionada(e.target.value)}
                  >
                    {perfisAgrupados
                      .find((g) => g.nome === calcPerfil)
                      ?.itens.map((p) => {
                        const parte = p.nome?.split(' | ')[1] || '1x';
                        const isDebito =
                          parte.toLowerCase().includes('débito') ||
                          parte.toLowerCase().includes('debito') ||
                          parte === '0x';
                        const val = isDebito ? 'Debito' : parte.replace('x', '');
                        const labelStr = isDebito ? 'Débito' : parte;
                        return (
                          <option key={p.id} value={val}>
                            {labelStr}
                          </option>
                        );
                      })}
                  </select>
                ) : (
                  <div className="flex flex-1 min-w-0 h-9 rounded-xl border border-cyan-500/30 bg-slate-950/70 overflow-hidden focus-within:border-cyan-500">
                    <input
                      type="number"
                      className="w-full min-w-0 bg-transparent px-2.5 text-xs font-bold text-white outline-none placeholder:text-slate-500"
                      placeholder="Ex: 350"
                      value={calcValorAlvo}
                      onChange={(e) => setCalcValorAlvo(e.target.value)}
                    />
                    <select
                      className="bg-slate-800/80 px-2 text-[11px] font-bold text-slate-300 outline-none border-l border-white/10 cursor-pointer"
                      value={calcModoAlvo}
                      onChange={(e) => setCalcModoAlvo(e.target.value as 'parcela' | 'total')}
                    >
                      <option value="parcela">/mês</option>
                      <option value="total">Total</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Resultado destacado (se houver) */}
          {calcResultado && calcValorBase && parseFloat(calcValorBase) > 0 && (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 backdrop-blur-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  {tipoBusca === 'parcelas' ? 'Simulação selecionada' : 'Melhor opção'}
                </p>
                <p className="text-xl sm:text-2xl font-black text-white tracking-tight tabular-nums">
                  {calcResultado.isDebito ? (
                    <>
                      Débito:{' '}
                      <span className="text-emerald-400">
                        {fmtBRL(calcResultado.valorTotalCobrado)}
                      </span>
                    </>
                  ) : (
                    <>
                      {calcResultado.numParcelas}x de{' '}
                      <span className="text-emerald-400">
                        {fmtBRL(calcResultado.valorDaParcela)}
                      </span>
                    </>
                  )}
                </p>
                <p className="text-[11px] font-medium text-slate-300 tabular-nums">
                  {repassar
                    ? `Total na máquina: ${fmtBRL(calcResultado.valorTotalCobrado)}`
                    : `Líquido loja: ${fmtBRL(calcResultado.valorLiquidoRecebido ?? calcResultado.valorTotalCobrado)}`}
                </p>
              </div>

              {modoAvancado && (
                <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-white/10 pt-2 sm:pt-0 sm:pl-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center sm:justify-end gap-1">
                    <TrendingUp className="w-3 h-3 text-emerald-400" />
                    {calcResultado.lucroTaxa >= 0 ? 'Lucro na taxa' : 'Custo da taxa'}
                  </p>
                  <p
                    className={`text-lg font-black tabular-nums ${
                      calcResultado.lucroTaxa >= 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {calcResultado.lucroTaxa >= 0 ? '+' : ''}
                    {fmtBRL(calcResultado.lucroTaxa)}
                  </p>
                  <p className="text-[10.5px] text-slate-400 tabular-nums">
                    Cliente {calcResultado.taxaCliente.toFixed(2)}% • Máq {calcResultado.taxaBase.toFixed(2)}%
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Débito rápido */}
          {debitoRow && (
            <button
              type="button"
              onClick={() => {
                const txt = repassar
                  ? `Débito: ${fmtBRL(debitoRow.valorTotalCobrado)} (Taxa ${debitoRow.taxaCliente.toFixed(2).replace('.', ',')}%)`
                  : `Débito: ${fmtBRL(debitoRow.valorTotalCobrado)} (Líquido: ${fmtBRL(debitoRow.valorLiquidoRecebido)})`;
                navigator.clipboard.writeText(txt);
                toast.success(`Copiado: ${txt}`);
              }}
              className="w-full rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-white/10 hover:border-cyan-500/30 px-4 py-2.5 flex items-center justify-between text-xs transition-colors cursor-pointer"
            >
              <span className="font-bold text-slate-300">
                Débito ({debitoRow.taxaCliente.toFixed(2).replace('.', ',')}%)
              </span>
              <span className="font-black text-emerald-300 tabular-nums">
                {fmtBRL(repassar ? debitoRow.valorTotalCobrado : debitoRow.valorLiquidoRecebido)}
              </span>
            </button>
          )}

          {/* Tabela de parcelas compacta e legível em 360px/412px */}
          {tabelaTodasParcelas.length > 0 ? (
            <div className="rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 overflow-hidden shadow-xl shadow-black/20">
              {/* Cabeçalho */}
              <div
                className={`grid px-3 sm:px-4 py-2.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 border-b border-white/10 bg-slate-950/50 ${
                  modoAvancado
                    ? 'grid-cols-[44px_1fr_1fr_52px] md:grid-cols-[56px_1fr_1fr_68px_68px_1fr]'
                    : 'grid-cols-[44px_1fr_1fr_52px]'
                }`}
              >
                <span>Parc.</span>
                <span>Parcela</span>
                <span className="text-right">{repassar ? 'Total' : 'Líquido'}</span>
                <span className="text-right">Taxa</span>
                {modoAvancado && <span className="hidden md:block text-right">Custo</span>}
                {modoAvancado && <span className="hidden md:block text-right">Lucro</span>}
              </div>

              {/* Linhas */}
              <div className="divide-y divide-white/5">
                {parcelasRows.map((row) => {
                  const isSelected =
                    calcResultado &&
                    !calcResultado.isDebito &&
                    row.numParcelas === calcResultado.numParcelas;

                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => {
                        const txt = repassar
                          ? `${row.labelExibicao}: ${row.numParcelas}x de ${fmtBRL(row.valorDaParcela)} (Total: ${fmtBRL(row.valorTotalCobrado)})`
                          : `${row.labelExibicao}: ${row.numParcelas}x de ${fmtBRL(row.valorDaParcela)} (Líquido loja: ${fmtBRL(row.valorLiquidoRecebido)})`;
                        navigator.clipboard.writeText(txt);
                        toast.success(`Copiado: ${txt}`);
                      }}
                      className={`w-full text-left grid px-3 sm:px-4 py-2.5 items-center text-xs transition-colors cursor-pointer ${
                        modoAvancado
                          ? 'grid-cols-[44px_1fr_1fr_52px] md:grid-cols-[56px_1fr_1fr_68px_68px_1fr]'
                          : 'grid-cols-[44px_1fr_1fr_52px]'
                      } ${
                        isSelected
                          ? 'bg-cyan-500/15 hover:bg-cyan-500/20'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <span className="font-extrabold text-cyan-300">{row.labelExibicao}</span>
                      <span className="font-bold text-white tabular-nums">
                        {fmtBRL(row.valorDaParcela)}
                      </span>
                      <div className="text-right tabular-nums">
                        <span className="font-bold text-emerald-300 block">
                          {fmtBRL(repassar ? row.valorTotalCobrado : row.valorLiquidoRecebido)}
                        </span>
                        {modoAvancado && (
                          <span
                            className={`md:hidden text-[9.5px] font-bold block ${
                              row.lucroTaxa >= 0 ? 'text-emerald-400/90' : 'text-amber-400/90'
                            }`}
                          >
                            {row.lucroTaxa >= 0 ? '+' : ''}
                            {fmtBRL(row.lucroTaxa)}
                          </span>
                        )}
                      </div>
                      <span className="text-right text-[10.5px] text-slate-400 tabular-nums">
                        {row.taxaCliente.toFixed(2).replace('.', ',')}%
                      </span>
                      {modoAvancado && (
                        <span className="hidden md:block text-right text-[11px] text-slate-400 tabular-nums">
                          {row.taxaBase.toFixed(2).replace('.', ',')}%
                        </span>
                      )}
                      {modoAvancado && (
                        <span
                          className={`hidden md:block text-right text-[11px] font-bold tabular-nums ${
                            row.lucroTaxa >= 0 ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {row.lucroTaxa >= 0 ? '+' : ''}
                          {fmtBRL(row.lucroTaxa)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 p-6 text-center text-xs text-slate-400">
              Digite o valor da venda acima para ver todas as parcelas e taxas.
            </div>
          )}

          {/* Ações principais: Copiar WhatsApp + Baixar PNG */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="flex-1 h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition-all active:scale-[0.99] cursor-pointer"
            >
              {copiedWhatsApp ? <Check className="w-4 h-4" /> : <MessageCircle className="w-4 h-4" />}
              <span>{copiedWhatsApp ? 'Simulação copiada!' : 'Copiar para WhatsApp'}</span>
              {!copiedWhatsApp && <Copy className="w-3.5 h-3.5 opacity-80" />}
            </button>

            <button
              type="button"
              onClick={handleExportPNG}
              disabled={exportandoPng}
              title="Baixar ou salvar tabela em imagem PNG"
              className="h-11 px-4 rounded-2xl bg-slate-900/75 hover:bg-slate-800 border border-cyan-500/30 text-cyan-300 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer active:scale-[0.99] disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>{exportandoPng ? 'Gerando...' : 'PNG'}</span>
            </button>
          </div>
        </div>
      )}

      {/* POP-UP DE GERENCIAMENTO DE PERFIS (ABERTO PELA ENGRENAGEM NO TOPO) */}
      {mostrarGerenciador && (
        <div
          className="fixed inset-0 z-[1010] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-md p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setMostrarGerenciador(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Gerenciar perfis de maquininha"
        >
          <div
            className="relative w-full sm:max-w-3xl max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-white/15 bg-slate-900/95 backdrop-blur-2xl text-white shadow-2xl overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Reflexo de vidro no topo */}
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-50 pointer-events-none" />
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-600/80" />
            </div>

            {/* Header fixo do modal */}
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
                  <Settings className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                    {editingGrupoNome ? `Editando: ${editingGrupoNome}` : 'Gerenciar Perfis (Até 24x)'}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {perfisAgrupados.length}/3 perfis cadastrados nesta loja
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMostrarGerenciador(false)}
                aria-label="Fechar gerenciador de perfis"
                className="w-8 h-8 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Conteúdo rolável do modal */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Ação Novo Perfil */}
              <div className="flex items-center justify-end gap-2">
                {editingGrupoNome && (
                  <Button
                    variant="outline"
                    onClick={resetarFormulario}
                    className="gap-1.5 border-white/15 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/15 h-9 rounded-xl"
                  >
                    <X className="w-3.5 h-3.5" /> Cancelar edição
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
                  className="gap-1.5 border-cyan-500/30 bg-cyan-500/15 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 h-9 rounded-xl w-full sm:w-auto"
                >
                  <Plus className="w-3.5 h-3.5" /> {mostrarFormulario ? 'Fechar formulário' : 'Novo Perfil'}
                </Button>
              </div>

              {mostrarFormulario && (
                <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3.5 sm:p-5 animate-in fade-in zoom-in-95">
                  <div className="flex flex-col lg:flex-row lg:items-end gap-4 mb-5 pb-5 border-b border-white/10">
                    <div className="flex-1">
                      <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                        Nome da Maquininha / Perfil
                      </label>
                      <input
                        className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-sm font-medium text-white outline-none placeholder:text-slate-500 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all"
                        placeholder="Ex: InfinitePay, Ton, Stone, Mercado Pago..."
                        value={perfilNome}
                        onChange={(e) => setPerfilNome(e.target.value)}
                      />
                    </div>

                    <div className="flex items-center gap-2.5 bg-cyan-950/30 px-3 py-2.5 rounded-xl border border-cyan-500/30 w-full lg:w-auto">
                      <input
                        type="checkbox"
                        id="taxas-aumentadas"
                        className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
                        checked={usarTaxasAumentadas}
                        onChange={(e) => setUsarTaxasAumentadas(e.target.checked)}
                      />
                      <label
                        htmlFor="taxas-aumentadas"
                        className="text-xs font-bold text-cyan-200 cursor-pointer select-none"
                      >
                        Ativar Taxas Aumentadas (Lucro)
                      </label>
                    </div>
                  </div>

                  <div className="grid gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {linhas.map((linha, index) => {
                      const isDebito = linha.parcelas === 0;
                      return (
                        <div
                          key={index}
                          className={`rounded-xl border p-3 flex flex-col md:flex-row md:items-center gap-3 transition-colors ${
                            isDebito
                              ? 'border-purple-500/30 bg-purple-950/20 hover:border-purple-500/50'
                              : 'border-white/5 bg-slate-900/60 hover:border-white/10'
                          }`}
                        >
                          <div className="flex items-center gap-2 shrink-0 min-w-[78px]">
                            {isDebito ? (
                              <span className="text-[10px] font-black bg-purple-600 text-white px-2 py-0.5 rounded-lg uppercase tracking-wider">
                                DÉBITO
                              </span>
                            ) : (
                              <span className="text-sm font-extrabold text-cyan-300">{linha.label}</span>
                            )}
                          </div>

                          <div className="flex-1 grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1 block">
                                M/V ({isDebito ? 'Déb.' : 'Base'})
                              </label>
                              <input
                                className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-cyan-500 transition-colors"
                                type="number"
                                step="0.01"
                                placeholder={isDebito ? 'Ex: 1.2' : 'Ex: 3.5'}
                                value={linha.taxaBaseMaster}
                                onChange={(e) => atualizarLinha(index, 'taxaBaseMaster', e.target.value)}
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1 block">
                                Elo ({isDebito ? 'Déb.' : 'Base'})
                              </label>
                              <input
                                className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-cyan-500 transition-colors"
                                type="number"
                                step="0.01"
                                placeholder={isDebito ? 'Ex: 1.99' : 'Ex: 4.2'}
                                value={linha.taxaBaseElo}
                                onChange={(e) => atualizarLinha(index, 'taxaBaseElo', e.target.value)}
                              />
                            </div>
                          </div>

                          {usarTaxasAumentadas && (
                            <div className="flex-1 grid grid-cols-2 gap-2.5 border-t md:border-t-0 md:border-l border-white/10 pt-2.5 md:pt-0 md:pl-4">
                              <div>
                                <label className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mb-1 block">
                                  M/V (Cliente)
                                </label>
                                <input
                                  className="w-full rounded-lg border border-cyan-500/40 bg-cyan-950/40 px-2.5 py-1.5 text-xs font-medium text-cyan-100 outline-none focus:border-cyan-400 transition-colors placeholder:text-cyan-800"
                                  type="number"
                                  step="0.01"
                                  placeholder="Ex: 5.0"
                                  value={linha.taxaClienteMaster}
                                  onChange={(e) => atualizarLinha(index, 'taxaClienteMaster', e.target.value)}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mb-1 block">
                                  Elo (Cliente)
                                </label>
                                <input
                                  className="w-full rounded-lg border border-cyan-500/40 bg-cyan-950/40 px-2.5 py-1.5 text-xs font-medium text-cyan-100 outline-none focus:border-cyan-400 transition-colors placeholder:text-cyan-800"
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

                  <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-4 border-t border-white/10">
                    <Button
                      type="button"
                      onClick={adicionarLinha}
                      variant="secondary"
                      className="gap-1.5 bg-white/10 font-semibold text-white hover:bg-white/20 w-full sm:w-auto h-9 rounded-xl text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Parcela Extra (+1x)
                    </Button>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      {editingGrupoNome && (
                        <Button
                          type="button"
                          onClick={resetarFormulario}
                          variant="ghost"
                          className="text-slate-400 hover:text-white w-full sm:w-auto h-9 text-xs"
                        >
                          Cancelar
                        </Button>
                      )}
                      <Button
                        type="button"
                        onClick={salvarPerfil}
                        className="gap-1.5 bg-cyan-600 font-bold text-white hover:bg-cyan-500 w-full sm:w-auto h-9 rounded-xl text-xs shadow-lg shadow-cyan-900/20"
                      >
                        <Save className="w-3.5 h-3.5" /> {editingGrupoNome ? 'Salvar Alterações' : 'Salvar Perfil'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {!editingGrupoNome && !podeAdicionar && (
                <p className="text-xs font-medium text-amber-300 bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/20">
                  Limite de 3 perfis atingido para esta loja. Use <b>Editar</b> para atualizar um perfil existente.
                </p>
              )}

              {/* Lista de cadastrados */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-white/10">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                    Perfis Cadastrados
                  </h3>
                  <span className="text-[11px] font-bold text-cyan-300 bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded-lg">
                    {perfisAgrupados.length}/3
                  </span>
                </div>

                {loading ? (
                  <p className="py-5 text-xs font-medium text-slate-400 text-center">
                    Carregando as taxas...
                  </p>
                ) : perfisAgrupados.length === 0 ? (
                  <p className="py-5 text-xs font-medium text-slate-400 text-center">
                    Nenhum perfil cadastrado. Toque em <b>Novo Perfil</b> acima para começar.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {perfisAgrupados.map((grupo) => (
                      <div
                        key={grupo.nome}
                        className="rounded-2xl border border-white/10 bg-slate-950/50 p-3.5 hover:border-cyan-500/30 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-sm sm:text-base font-extrabold text-white truncate">
                              {grupo.nome}
                            </p>
                            {editingGrupoNome === grupo.nome && (
                              <span className="shrink-0 text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full">
                                Em edição
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => editarPerfil(grupo.nome)}
                              className="h-8 px-2.5 border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 rounded-xl text-[11px] font-bold"
                            >
                              <Edit className="w-3 h-3 mr-1" /> Editar
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => removerPerfil(grupo.nome)}
                              aria-label={`Remover perfil ${grupo.nome}`}
                              className="h-8 px-2.5 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 rounded-xl text-[11px] font-bold"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1.5">
                          {grupo.itens.map((perfil) => {
                            const parte = perfil.nome?.split(' | ')[1] || '1x';
                            const isDebito =
                              parte.toLowerCase().includes('débito') ||
                              parte.toLowerCase().includes('debito') ||
                              parte === '0x';
                            return (
                              <div
                                key={perfil.id}
                                className={`rounded-xl p-2 flex flex-col gap-0.5 ${
                                  isDebito
                                    ? 'border border-purple-500/30 bg-purple-950/25'
                                    : 'border border-white/10 bg-slate-900/60'
                                }`}
                              >
                                <strong
                                  className={`text-[10.5px] font-extrabold ${
                                    isDebito ? 'text-purple-300' : 'text-cyan-300'
                                  }`}
                                >
                                  {isDebito ? 'DÉBITO' : parte}
                                </strong>
                                <div className="flex justify-between items-center text-[10px] text-slate-400 tabular-nums">
                                  <span>M/V</span>
                                  <span className="font-bold text-white">{perfil.taxa_cliente_master}%</span>
                                </div>
                                <div className="flex justify-between items-center text-[10px] text-slate-400 tabular-nums">
                                  <span>Elo</span>
                                  <span className="font-bold text-white">{perfil.taxa_cliente_elo}%</span>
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
          </div>
        </div>
      )}
      {/* MODAL PREVIEW PNG — FALLBACK GARANTIDO NO IPHONE / PWA */}
      {pngPreview && (
        <div
          className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-slate-950/85 backdrop-blur-md p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) fecharPngPreview();
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-slate-900 border border-white/15 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/10 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-white truncate">
                  Tabela em PNG pronta
                </h3>
                <p className="text-[11px] text-slate-400">
                  No iPhone, toque em Salvar / Compartilhar ou segure o dedo na imagem → Salvar em Fotos.
                </p>
              </div>
              <button
                type="button"
                onClick={fecharPngPreview}
                aria-label="Fechar prévia do PNG"
                className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-950/60 flex justify-center">
              <img
                src={pngPreview.dataUrl}
                alt="Tabela de parcelamento em PNG"
                className="w-full max-w-md h-auto rounded-2xl border border-white/10 shadow-xl"
                style={{ WebkitTouchCallout: 'default', WebkitUserSelect: 'auto' }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 p-4 border-t border-white/10 bg-slate-900/95 shrink-0 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
              {podeCompartilharArquivoPng(pngPreview.file) && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await compartilharPngNativo(
                      pngPreview,
                      `Tabela de Parcelamento — ${config?.nomeLoja || 'Phone Center'}`,
                    );
                    if (res === 'shared') {
                      toast.success('📷 Imagem salva/compartilhada!');
                      fecharPngPreview();
                    } else if (res === 'unavailable') {
                      toast.error('Segure o dedo na imagem acima e toque em "Salvar em Fotos".');
                    }
                  }}
                  className="flex-1 h-11 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.99]"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Salvar / Compartilhar</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  dispararDownloadAnchor(pngPreview.blobUrl, pngPreview.fileName);
                  toast.success('📷 Download iniciado! Se o iPhone não salvar, segure o dedo na imagem.');
                }}
                className="flex-1 h-11 px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
              >
                <Download className="w-4 h-4" />
                <span>Baixar PNG</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
